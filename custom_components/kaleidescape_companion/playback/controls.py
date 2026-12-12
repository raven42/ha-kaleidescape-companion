"""Authenticated household intents; never a generic wire proxy."""

import asyncio
import hashlib
import ipaddress
import json
import logging
import re
import secrets
import socket
import time
from contextlib import asynccontextmanager
from dataclasses import asdict, dataclass
from datetime import UTC, datetime

from homeassistant.helpers.aiohttp_client import DATA_RESOLVER
from homeassistant.helpers.storage import Store

from ..const import DOMAIN
from ..core.logging import safe_exception
from ..core.models import JournalError, invalid
from ..core.security import async_finish_cleanup
from ..core.tasks import async_wait
from ..library.config import lan_address, origin
from ..library.store import source_id
from ._pyk import KaleidescapeError, MessageError, RequestNotSentError
from ._pyk import const as pyk_const
from .control_config import (
    COLLECTIONS,
    COMMANDS,
    PARAMETER_COMMANDS,
    fingerprint,
    host,
    validate_parameter,
)
from .identity import normalize_serial
from .live_player import LivePlayer

_LOGGER = logging.getLogger(__name__)


async def pyk_call(stage, action):
    """Name a fixed pyk interaction without logging its private arguments."""
    try:
        return await action()
    except Exception as error:
        if _LOGGER.isEnabledFor(logging.DEBUG):
            _LOGGER.debug("Pyk %s failed: %s", stage, safe_exception(error))
        raise


@dataclass(frozen=True)
class PlaybackState:
    """The stable state projection returned to Companion clients."""

    title: str
    mode: int
    duration_seconds: int
    position_seconds: int


@dataclass
class ObservedPosition:
    """A verified playhead and the HA timeline sample it supersedes."""

    playback: PlaybackState
    observed_at: datetime
    ha_sample: tuple | None = None


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def state_key(state):
    # Position advances naturally; title/mode/runtime changes require fresh review.
    return digest([state.title, state.mode, state.duration_seconds])


def playback_handle(value):
    """Admit handle spellings the adapter can resolve on the selected player."""
    if not re.fullmatch(
        r"(?:[0-9]{1,3}-[0-9]{1,3}\.)?[0-9]{1,3}-S_[0-9A-Fa-f]{8}", value
    ):
        raise JournalError(
            "control_handle", "This version has no verified playback-handle mapping"
        )
    return value


def reported_address(value):
    if re.fullmatch(r"[0-9]{1,3}(?:\.[0-9]{1,3}){3}", value):
        value = ".".join(str(int(part)) for part in value.split("."))
    try:
        address = str(ipaddress.ip_address(value))
    except ValueError as error:
        raise ValueError("Invalid device address") from error
    if not lan_address(address):
        raise ValueError("Device address is outside the private LAN")
    return address


class PlaybackControls:
    def __init__(self, hass, repository, config):
        self.hass, self.repository, self.config = hass, repository, dict(config)
        self.fingerprint = fingerprint(config)
        self.devices = []
        self.reviews = {}
        self.observed_positions: dict[str, ObservedPosition] = {}
        self.lock = asyncio.Lock()
        self.task = None
        self.read_tasks = set()
        self.clients = set()
        self._devices_by_ip = {}
        self._reported_read_failure = dict.fromkeys(
            ("status", "discovery", "preflight")
        )
        self.paused = self.stopped = False
        self.device_store = Store(
            hass, 1, f"{DOMAIN}.control_devices", private=True, atomic_writes=True
        )

    def _seed_key(self):
        return digest(host(self.config, self.config.get("library_host", "")))

    async def async_start(self):
        """Restore administrator-discovered choices without opening a socket."""
        if not self.config.get("control_enabled", False):
            return
        cached = await self.device_store.async_load()
        if not isinstance(cached, dict) or cached.get("seed") != self._seed_key():
            return
        rows = cached.get("devices")
        if not isinstance(rows, list) or len(rows) > 64:
            return
        try:
            # Cached identities are hints: every connection still verifies them live.
            devices = []
            for row in rows:
                serial = normalize_serial(row["serial"])
                if type(row["is_player"]) is not bool:
                    return
                devices.append(
                    {
                        "serial": serial,
                        "name": " ".join(row["name"].split())[:160],
                        "model": " ".join(row["model"].split())[:160],
                        "ipaddress": reported_address(row["ipaddress"]),
                        "is_player": row["is_player"],
                    }
                )
            self.devices = devices
        except KeyError, TypeError, AttributeError, ValueError:
            return

    def player_id(self, serial):
        return digest([self._seed_key(), serial]) if serial else ""

    def players(self):
        """Public target choices contain labels and opaque IDs, never addresses."""
        players = {
            row["serial"]: {
                "id": self.player_id(row["serial"]),
                "name": row["name"] or row["model"] or "Movie player",
                "model": row["model"],
            }
            for row in self.devices
            if row["is_player"]
        }
        selected = self.config.get("control_player", "")
        if selected:
            players.setdefault(
                selected,
                {"id": self.player_id(selected), "name": "Default player", "model": ""},
            )
        return list(players.values())

    def _selected_serial(self, player_id):
        selected = self.config.get("control_player", "")
        if player_id is None:
            return selected
        candidates = [row["serial"] for row in self.devices if row["is_player"]]
        if selected:
            candidates.append(selected)
        for serial in candidates:
            if self.player_id(serial) == player_id:
                return serial
        raise invalid("Choose a known movie player")

    def _ready(self, authorize):
        authorize()
        if self.paused or self.stopped:
            raise JournalError("not_ready", "Device controls are paused")
        if not self.config.get("control_enabled", False):
            raise JournalError(
                "control_disabled", "Enable playback controls in Settings"
            )

    async def async_pause(self):
        self.paused = True
        self.reviews.clear()
        self.observed_positions.clear()
        await async_finish_cleanup(self._pause())

    async def _pause(self):
        failure = None
        try:
            reads = tuple(self.read_tasks)
            for task in reads:
                if not task.cancelling():
                    task.cancel()
            if reads:
                await asyncio.gather(*reads, return_exceptions=True)
            if self.task and not self.task.done():
                try:
                    await async_wait(self.task)
                except JournalError:
                    # A pause can invalidate a preflight before a write is reserved.
                    pass
        except BaseException as error:
            failure = error
        for client in tuple(self.clients):
            try:
                await client.disconnect()
            except BaseException as error:
                _LOGGER.error("Control client close failed: %s", safe_exception(error))
                if failure is None or isinstance(error, asyncio.CancelledError):
                    failure = error
            else:
                self.clients.discard(client)
                self._devices_by_ip = {
                    ip: existing
                    for ip, existing in self._devices_by_ip.items()
                    if existing is not client
                }
        if failure is not None:
            raise failure

    async def async_stop(self):
        self.stopped = True
        await self.async_pause()

    async def async_resume(self):
        self.paused = False

    @asynccontextmanager
    async def _client(self, ip):
        if self.paused or self.stopped:
            raise JournalError("not_ready", "Device controls are paused")
        client = self._devices_by_ip.get(ip)
        if client is None:
            client = LivePlayer(ip, timeout=3, reconnect=False)
            self._devices_by_ip[ip] = client
            self.clients.add(client)
        initialized = False
        try:
            if not client.is_connected:
                try:
                    await pyk_call("connect", client.connect)
                except (AttributeError, IndexError, KeyError, ValueError) as error:
                    raise KaleidescapeError(
                        "Invalid device initialization response"
                    ) from error
                _LOGGER.debug("Pyk Device connection established")
            initialized = True
            yield client
        except BaseException:
            if not initialized or not client.is_connected:
                try:
                    await pyk_call("close after failed connection", client.disconnect)
                except Exception:
                    # Retain the client so pause/stop can retry its close.
                    pass
                else:
                    self._devices_by_ip.pop(ip, None)
                    self.clients.discard(client)
            raise

    async def _resolve(self, hostname):
        try:
            return reported_address(hostname)
        except ValueError:
            pass
        try:
            async with asyncio.timeout(4):
                resolver = self.hass.data.get(DATA_RESOLVER)
                if resolver:
                    rows = await resolver.resolve(
                        hostname, 10000, family=socket.AF_UNSPEC
                    )
                    addresses = [row["host"] for row in rows]
                else:
                    rows = await asyncio.get_running_loop().getaddrinfo(
                        hostname, 10000, type=socket.SOCK_STREAM
                    )
                    addresses = [row[4][0] for row in rows]
            # Reject mixed LAN/WAN answers, then connect to one literal address.
            addresses = list(dict.fromkeys(reported_address(ip) for ip in addresses))
        except (OSError, TimeoutError, ValueError, KeyError) as error:
            if _LOGGER.isEnabledFor(logging.DEBUG):
                _LOGGER.debug(
                    "Control host resolution failed: %s", safe_exception(error)
                )
            raise
        if not addresses:
            raise JournalError(
                "control_destination", "Control hostname has no private LAN address"
            )
        return min(addresses, key=lambda ip: ":" in ip)

    async def _seed(self):
        return await self._resolve(
            host(self.config, self.config.get("library_host", ""))
        )

    async def _state(self, client, serial, operation):
        """Project a live observation only after verifying the selected player."""
        snapshot = await pyk_call("read control state", client.read_playback_state)
        if (
            normalize_serial(snapshot.identity.serial_number) != serial
            or snapshot.identity.movie_zones < 1
        ):
            raise JournalError(
                "control_identity",
                "Direct connection does not identify the selected movie player",
            )
        readiness = snapshot.readiness
        if readiness == pyk_const.SYSTEM_READINESS_STATE_BECOMING_READY:
            readiness = "starting"
        if snapshot.power == pyk_const.DEVICE_POWER_STATE_STANDBY:
            readiness = "idle"
        power = {
            "power_state": snapshot.power,
            "readiness": "starting"
            if readiness == "ready" and not snapshot.zone_available
            else readiness,
            "ready": snapshot.power == pyk_const.DEVICE_POWER_STATE_ON
            and readiness == "ready"
            and snapshot.zone_available,
        }
        if not power["ready"]:
            if operation not in {"power_on", "power_off", "status"}:
                raise JournalError(
                    "control_not_ready", "Power on and wait for readiness"
                )
            return power, PlaybackState("", -1, 0, 0)
        mode = {
            pyk_const.PLAY_STATUS_NONE: 0,
            pyk_const.PLAY_STATUS_PAUSED: 1,
            pyk_const.PLAY_STATUS_PLAYING: 2,
            pyk_const.PLAY_STATUS_FORWARD: 4,
            pyk_const.PLAY_STATUS_REVERSE: 6,
        }.get(snapshot.play_status)
        if mode is None:
            raise KaleidescapeError("Unknown playback status")
        return power, PlaybackState(
            snapshot.playing_title or "",
            mode,
            snapshot.duration_seconds,
            snapshot.position_seconds,
        )

    @asynccontextmanager
    async def _player(self, authorize, operation, *, ip=None, serial=None):
        self._ready(authorize)
        serial = serial or self.config.get("control_player")
        if not serial:
            raise JournalError(
                "control_player", "Discover and select a default player in Settings"
            )
        if ip is None:
            async with self._client(await self._seed()) as seed:
                self._ready(authorize)
                identity = await pyk_call(
                    "read routed player identity", lambda: seed.read_identity(serial)
                )
                if normalize_serial(identity.serial_number) != serial:
                    raise JournalError(
                        "control_identity", "Discovered player identity changed"
                    )
                ip = reported_address(identity.ip_address)
        self._ready(authorize)
        async with self._client(ip) as client:
            self._ready(authorize)
            power, state = await self._state(client, serial, operation)
            self._ready(authorize)
            yield client, serial, ip, power, state

    async def async_info(self):
        return {
            "enabled": bool(self.config.get("control_enabled", False)),
            "allow_launch": bool(self.config.get("control_allow_launch", False)),
            "default_player": self.config.get("control_player", ""),
            "devices": self.devices,
            "pending": await self.repository.async_control("pending"),
        }

    async def _read(self, label, operation, authorize, seconds=12):
        self._ready(authorize)
        if self.lock.locked():
            raise JournalError("busy", "Wait for the active device operation")
        task = asyncio.create_task(
            self._execute_read(label, operation, authorize, seconds)
        )
        self.read_tasks.add(task)
        try:
            return await asyncio.shield(task)
        except asyncio.CancelledError:
            caller = asyncio.current_task()
            if caller and caller.cancelling():
                if not task.done() and not task.cancelling():
                    task.cancel()

                async def drain_read():
                    await asyncio.gather(task, return_exceptions=True)

                await async_finish_cleanup(drain_read())
                raise
            if self.paused or self.stopped:
                raise JournalError("not_ready", "Device controls are paused") from None
            raise
        finally:
            self.read_tasks.discard(task)

    async def _execute_read(self, label, operation, authorize, seconds):
        try:
            async with self.lock, asyncio.timeout(seconds):
                self._ready(authorize)
                result = await operation()
                self._ready(authorize)
        except (
            KaleidescapeError,
            OSError,
            TimeoutError,
            ValueError,
            AttributeError,
        ) as error:
            category = type(error).__name__
            if self._reported_read_failure[label] != category:
                _LOGGER.warning(
                    "Device %s read failed: %s", label, safe_exception(error)
                )
            elif _LOGGER.isEnabledFor(logging.DEBUG):
                _LOGGER.debug(
                    "Device %s read remains unavailable: %s",
                    label,
                    safe_exception(error),
                )
            self._reported_read_failure[label] = category
            raise JournalError(
                "control_unreachable", "Device query failed; no control was sent"
            ) from None
        if self._reported_read_failure[label] is not None:
            _LOGGER.info("Device %s read recovered", label)
            self._reported_read_failure[label] = None
        return result

    async def async_discover(self, authorize):
        async def discover():
            async with self._client(await self._seed()) as client:
                identities = await pyk_call("discover devices", client.discover_devices)
                devices = []
                for identity in identities:
                    serial = normalize_serial(identity.serial_number)
                    devices.append(
                        {
                            "serial": serial,
                            "name": " ".join(
                                (identity.friendly_name or identity.model).split()
                            )[:160],
                            "model": " ".join(identity.model.split())[:160],
                            "ipaddress": reported_address(identity.ip_address),
                            "is_player": identity.movie_zones > 0,
                        }
                    )
            self._ready(authorize)
            self.devices = devices
            await self.device_store.async_save(
                {"seed": self._seed_key(), "devices": self.devices}
            )
            self._ready(authorize)
            _LOGGER.info(
                "Device discovery completed: %s devices found", len(self.devices)
            )
            return await self.async_info()

        return await self._read("discovery", discover, authorize, 65)

    def _remember_position(self, serial, state):
        """Keep the verified playhead from an existing device read for Now Playing."""
        if (
            not self.paused
            and not self.stopped
            and state.mode in (1, 2)
            and state.title
            and 0 <= state.position_seconds <= state.duration_seconds
            and state.duration_seconds > 0
        ):
            self.observed_positions[serial] = ObservedPosition(state, datetime.now(UTC))
        else:
            self.observed_positions.pop(serial, None)

    async def async_status(self, authorize, player_id=None):
        async def status():
            async with self._player(
                authorize, "status", serial=self._selected_serial(player_id)
            ) as (_client, serial, _ip, power, state):
                self._remember_position(serial, state)
                return {
                    "player_id": self.player_id(serial),
                    **power,
                    "state": asdict(state),
                }

        return await self._read("status", status, authorize)

    async def _search_prompt(self, client):
        """Read search input only while the player's screensaver is inactive."""
        ui = await pyk_call("read UI state", client._get_ui_state)
        if ui.field_screensaver == pyk_const.UI_STATE_SAVER_ACTIVE:
            return None
        prompt = await pyk_call("read user input", client.get_user_input)
        if prompt.field_type != 1 or "search" not in prompt.field_prompt.casefold():
            return None
        return prompt

    async def async_input_status(self, authorize, player_id=None):
        """Read the selected player's current search prompt, if any."""

        async def status():
            async with self._player(
                authorize, "status", serial=self._selected_serial(player_id)
            ) as (client, _serial, _ip, power, state):
                if not power["ready"]:
                    return {"active": False, "playback_mode": state.mode}
                response = await self._search_prompt(client)
                if response is None:
                    return {"active": False, "playback_mode": state.mode}
                return {
                    "active": True,
                    "playback_mode": state.mode,
                    "prompt": response.field_prompt,
                    "entry": response.field_entry,
                }

        return await self._read("status", status, authorize)

    async def _movie(self, client, serial, title_id, authorize):
        if not self.config.get("control_allow_launch", False) or not self.config.get(
            "library_enabled", False
        ):
            raise JournalError(
                "control_launch_disabled",
                "Enable Library and experimental title playback first",
            )
        # Titles belong to the configured catalog seed, not an arbitrary system.
        if await self._seed() != await self._resolve(
            host({"control_host": self.config.get("library_host", "")})
        ):
            raise JournalError(
                "control_source",
                "Title playback requires the control seed to match the Library host",
            )
        source = source_id(origin(self.config.get("library_host", "")))
        row = await self.repository.async_control("library_version", source, title_id)
        self._ready(authorize)
        prepared = await pyk_call(
            "prepare movie launch",
            lambda: client.prepare_movie_launch(
                playback_handle(row["source_handle"]), serial=serial
            ),
        )
        data = json.loads(row["data"])
        if " ".join(prepared.title.split()).casefold() != " ".join(
            row["title"].split()
        ).casefold() or (data.get("year") and str(data["year"]) != prepared.year):
            raise JournalError(
                "control_identity",
                "Live movie details do not match the selected Library entry",
            )
        return prepared, digest(row), prepared.year

    async def async_prepare(
        self,
        actor,
        operation,
        title_id,
        authorize,
        player_id=None,
        input_text=None,
        *,
        parameter=None,
    ):
        if (
            operation not in COMMANDS
            and operation not in PARAMETER_COMMANDS
            and operation not in {"launch", "search_text"}
        ):
            raise invalid("Unsupported device control")
        if (operation == "launch") != bool(title_id):
            raise invalid("Only title playback takes a Library version")

        if operation in PARAMETER_COMMANDS:
            try:
                parameter = validate_parameter(operation, parameter)
            except ValueError as error:
                raise invalid(str(error)) from None
        elif parameter is not None:
            raise invalid("This command does not accept a parameter")

        if operation == "search_text":
            if (
                not isinstance(input_text, str)
                or len(input_text) > 120
                or any(not 32 <= ord(char) <= 126 for char in input_text)
            ):
                raise invalid(
                    "Search text must contain at most 120 printable ASCII characters"
                )
        elif input_text is not None:
            raise invalid("Only search text accepts input")

        async def prepare():
            async with self._player(
                authorize, operation, serial=self._selected_serial(player_id)
            ) as (client, serial, ip, power, before):
                if operation in COLLECTIONS and before.mode != 0:
                    raise JournalError(
                        "refresh_required",
                        "Collection shortcuts are unavailable during playback",
                    )
                if operation == "search_text":
                    prompt = await self._search_prompt(client)
                    if prompt is None:
                        raise JournalError(
                            "refresh_required",
                            "The player is no longer requesting search text",
                        )
                movie, library_key, year = (
                    await self._movie(client, serial, title_id, authorize)
                    if title_id
                    else (None, None, None)
                )
                self.reviews = {
                    key: value
                    for key, value in self.reviews.items()
                    if value["expires"] > time.monotonic()
                }
                if len(self.reviews) >= 64:
                    raise JournalError("busy", "Too many outstanding control reviews")
                token = secrets.token_hex(32)
                self.reviews[token] = {
                    "actor": actor,
                    "operation": operation,
                    "serial": serial,
                    "ip": ip,
                    "state": digest([state_key(before), power]),
                    "title_id": title_id,
                    "input_text": input_text,
                    "parameter": parameter,
                    "input_before": (
                        prompt.field_entry if operation == "search_text" else None
                    ),
                    "library_key": library_key,
                    "expires": time.monotonic() + 60,
                }
                return {
                    "token": token,
                    "operation": operation,
                    "player_id": self.player_id(serial),
                    "before": asdict(before),
                    "title": movie.title if movie else None,
                    "year": year,
                    "exact_version_confirmed": False,
                }

        return await self._read("preflight", prepare, authorize)

    async def async_execute(self, actor, request, token, authorize):
        cached = await self.repository.async_control("lookup", request, actor, token)
        if cached is not None:
            return cached
        self._ready(authorize)
        review = self.reviews.get(token)
        if (
            not review
            or review["actor"] != actor
            or review["expires"] <= time.monotonic()
        ):
            raise JournalError(
                "refresh_required", "Control review expired; inspect the player again"
            )
        if self.lock.locked() or (self.task and not self.task.done()):
            raise JournalError("busy", "Wait for the active device operation")

        async def execute():
            async with self.lock:
                return await self._execute(actor, request, token, review, authorize)

        self.task = self.hass.async_create_background_task(
            execute(), "Kaleidescape device control"
        )
        self.task.add_done_callback(
            lambda task: task.exception() if not task.cancelled() else None
        )
        return await async_wait(self.task)

    async def _execute(self, actor, request, token, review, authorize):
        reserved = sent = False
        result = {
            "request_id": request,
            "outcome": "unconfirmed",
            "acknowledged": False,
            "exact_version_confirmed": False,
        }
        try:
            async with asyncio.timeout(12):
                async with self._player(
                    authorize,
                    review["operation"],
                    ip=review["ip"],
                    serial=review["serial"],
                ) as (client, serial, _ip, power, before):
                    if digest([state_key(before), power]) != review["state"]:
                        raise JournalError(
                            "refresh_required", "Player changed since review"
                        )
                    if review["operation"] in COLLECTIONS and before.mode != 0:
                        raise JournalError(
                            "refresh_required",
                            "Collection shortcuts are unavailable during playback",
                        )
                    if review["operation"] == "search_text":
                        prompt = await self._search_prompt(client)
                        if (
                            prompt is None
                            or prompt.field_entry != review["input_before"]
                        ):
                            raise JournalError(
                                "refresh_required",
                                "The player is no longer requesting search text",
                            )
                    movie = None
                    if review["title_id"]:
                        movie, key, _year = await self._movie(
                            client, serial, review["title_id"], authorize
                        )
                        if key != review["library_key"]:
                            raise JournalError(
                                "refresh_required",
                                "Library version changed since review",
                            )
                    self._ready(authorize)
                    cached = await self.repository.async_control(
                        "begin",
                        request,
                        actor,
                        token,
                        review["serial"],
                        review["operation"],
                    )
                    if cached is not None:
                        return cached
                    reserved = True
                    self._ready(authorize)
                    sent = True
                    if movie:
                        await pyk_call(
                            "send movie launch",
                            lambda: client.send_movie_launch(movie),
                        )
                    elif review["operation"] in PARAMETER_COMMANDS:
                        await pyk_call(
                            "send parameterized control",
                            lambda: getattr(
                                client, PARAMETER_COMMANDS[review["operation"]]
                            )(review["parameter"]),
                        )
                    elif review["operation"] in COLLECTIONS:
                        await pyk_call(
                            "open movie collection",
                            lambda: client.go_movie_collection(
                                COLLECTIONS[review["operation"]]
                            ),
                        )
                    elif review["operation"] == "search_text":
                        await pyk_call(
                            "send search text",
                            lambda: client.set_user_input_entry(review["input_text"]),
                        )
                    else:
                        await pyk_call(
                            "send control command",
                            lambda: getattr(client, COMMANDS[review["operation"]])(),
                        )
                    result.update(outcome="acknowledged", acknowledged=True)
                    # One bounded observation; acceptance cannot prove exact edition.
                    after_power, after = await self._state(client, serial, "status")
                    self._remember_position(serial, after)
                    if review["operation"] in {"power_on", "power_off"}:
                        if (
                            review["operation"] == "power_on" and after_power["ready"]
                        ) or (
                            review["operation"] == "power_off"
                            and after_power["power_state"] == "standby"
                        ):
                            result["outcome"] = "state_observed"
                    desired = {
                        "stop": 0,
                        "pause": 1,
                        "resume": 2,
                        "play": 2,
                        "launch": 2,
                    }.get(review["operation"])
                    if review["operation"] == "play_pause":
                        desired = {1: 2, 2: 1}.get(before.mode)
                    if desired is not None and after.mode == desired:
                        if not movie or (
                            after.title == movie.title
                            and (
                                before.title != after.title
                                or before.mode != after.mode
                                or after.position_seconds + 2 < before.position_seconds
                            )
                        ):
                            result["outcome"] = "state_observed"
        except MessageError as error:
            if not reserved:
                _LOGGER.error(
                    "Device control preflight was rejected; no control was sent"
                )
                raise JournalError(
                    "control_unreachable", "Player query was rejected"
                ) from None
            if not result["acknowledged"]:
                result.update(outcome="rejected", status=error.code)
        except RequestNotSentError:
            if not reserved:
                raise JournalError(
                    "control_unreachable",
                    "Device preflight failed; no control was sent",
                ) from None
            if not result["acknowledged"]:
                result["outcome"] = "not_sent"
        except JournalError:
            if not reserved:
                raise
            if not sent:
                result["outcome"] = "not_sent"
        except KaleidescapeError, OSError, TimeoutError, ValueError:
            if not reserved:
                _LOGGER.error("Device control preflight failed; no control was sent")
                raise JournalError(
                    "control_unreachable",
                    "Device preflight failed; no control was sent",
                ) from None
        except asyncio.CancelledError:
            if sent:
                _LOGGER.warning(
                    "Device control outcome is uncertain after cancellation"
                )
            else:
                _LOGGER.debug("Device control cancelled before sending")
            raise
        finally:
            if reserved:
                self.reviews.pop(token, None)
        if reserved:
            state = "uncertain" if result["outcome"] == "unconfirmed" else "finished"
            try:
                receipt = await self.repository.async_control(
                    "finish", request, result, state
                )
            except JournalError:
                _LOGGER.error(
                    "Device control receipt could not be recorded; review is required"
                )
                raise
            if state == "uncertain":
                _LOGGER.warning(
                    "Device control outcome is uncertain; automatic replay is "
                    "blocked pending review"
                )
            elif result["outcome"] in {"rejected", "not_sent"}:
                _LOGGER.error(
                    "Device control was %s; the outcome was recorded", result["outcome"]
                )
            else:
                _LOGGER.info(
                    "Device control completed with outcome %s; "
                    "the receipt was recorded",
                    result["outcome"],
                )
            return receipt
        return result
