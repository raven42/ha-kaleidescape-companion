"""Permission-checked HA snapshots and token-free artwork references; no device IO."""

import hashlib
from datetime import datetime
from urllib.parse import urlsplit

from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.helpers import entity_registry as er

from ..core.models import JournalError, seconds, text
from ..core.security import is_active_admin
from .identity import normalize_serial

PUBLIC_FIELDS = (
    "entity_id",
    "name",
    "title",
    "duration_seconds",
    "position_seconds",
    "position_updated_at",
    "control_player_id",
    "play_status",
    "location",
    "available",
    "observed_at",
    "artwork_key",
    "content_key",
    "power_state",
)


def picture_key(entity_id, picture, active):
    """Accept only the selected HA player's image path; never disclose query tokens."""
    if not active or not entity_id:
        return None
    try:
        picture = text(picture, 4096)
        parsed = urlsplit(picture)
        if (
            not parsed.scheme
            and not parsed.netloc
            and parsed.path == (f"/api/media_player_proxy/{entity_id}")
        ):
            return hashlib.sha256(picture.encode()).hexdigest()[:16]
    except JournalError, ValueError:
        pass
    return None


def source_entity(hass, serial):
    """Use the built-in integration's public registry identity, not its runtime."""
    for entry in er.async_get(hass).entities.values():
        if entry.domain != "media_player" or entry.platform != "kaleidescape":
            continue
        try:
            if normalize_serial(entry.unique_id) == serial and not entry.disabled:
                return entry.entity_id
        except ValueError:
            continue
    return None


def _text(attributes, key, maximum=255):
    try:
        return text(attributes.get(key), maximum)
    except JournalError:
        return None


def _player_sensor(hass, user, player, key):
    """Read an optional sensor belonging to this exact built-in player."""
    registry = er.async_get(hass)
    entry = registry.async_get(player)
    if entry is None or entry.platform != "kaleidescape":
        return None
    sensor = registry.async_get_entity_id(
        "sensor", "kaleidescape", f"{entry.unique_id}-{key}"
    )
    if sensor and user.permissions.check_entity(sensor, POLICY_READ):
        state = hass.states.get(sensor)
        if state and state.state not in {"unavailable", "unknown"}:
            return state.state
    return None


def _apply_control_position(player, state, updated, sample):
    """Prefer a newer verified playhead for the same active HA source and movie."""
    if not sample or state is None or not player.get("available"):
        return
    playback = sample.playback
    if (
        state.state != player.get("play_status")
        or {"playing": 2, "paused": 1}.get(state.state) != playback.mode
        or player.get("location") == "intermission"
        or player.get("title") != playback.title
        or player.get("duration_seconds") != playback.duration_seconds
        or (updated is not None and updated >= sample.observed_at)
    ):
        return
    # Artwork and other unrelated attributes can update while HA repeats the
    # pre-seek position. Bind to that specific source, session and timing report.
    ha_sample = (
        state.entity_id,
        state.last_changed,
        player.get("raw_content_id"),
        player["position_seconds"],
        updated,
    )
    if sample.ha_sample != ha_sample:
        if state.last_updated > sample.observed_at:
            sample.ha_sample = None
            return
        sample.ha_sample = ha_sample
    player["position_seconds"] = playback.position_seconds
    player["position_updated_at"] = sample.observed_at.isoformat()


def snapshot(hass, user, runtime, player_id=None):
    """Share display fields, retaining recording evidence only for administrators."""
    observer = runtime.observer
    entity_id = observer.entities.get("media_player") if observer else None
    controls = runtime.controls
    if player_id or (
        not entity_id
        and controls
        and controls.config.get("control_enabled")
        and controls.config.get("control_player")
    ):
        if controls is None or not controls.config.get("control_enabled", False):
            raise JournalError("control_disabled", "Playback controls are disabled")
        serial = controls._selected_serial(player_id)
        entity_id = source_entity(hass, serial)
        # Never show another player's artwork when this target lacks an HA entity.
        if entity_id is None:
            return {"players": []}
    if not entity_id:
        return {"players": []}
    entities = (
        observer.entities.values()
        if observer and observer.entities.get("media_player") == entity_id
        else (entity_id,)
    )
    if any(
        not user.permissions.check_entity(value, POLICY_READ)
        for value in entities
        if value
    ):
        raise JournalError("unauthorized", "Source entity access denied")
    state = hass.states.get(entity_id)
    if observer and observer.entities.get("media_player") == entity_id:
        value = observer.live_state()
    else:
        attrs = state.attributes if state else {}
        playback = state.state if state else "unknown"
        location = _player_sensor(hass, user, entity_id, "media_location")
        if playback in {"playing", "paused", "idle", "on"}:
            playback = _player_sensor(hass, user, entity_id, "play_status") or playback
        if playback in {"idle", "off", "standby", "on"}:
            playback = "stopped"
        active = playback in {"playing", "paused", "forward", "reverse", "buffering"}
        try:
            duration = seconds(attrs.get("media_duration"))
        except JournalError:
            duration = None
        value = {
            "entity_id": entity_id,
            "name": _text(attrs, "friendly_name"),
            "title": _text(attrs, "media_title", 1000),
            "raw_content_id": _text(attrs, "media_content_id", 2048),
            "duration_seconds": duration,
            "play_status": playback,
            "location": location or "unknown",
            "available": bool(state and state.state not in {"unknown", "unavailable"}),
            "observed_at": state.last_updated.isoformat() if state else None,
            "artwork_key": picture_key(
                entity_id,
                attrs.get("entity_picture"),
                active or location == "intermission",
            ),
        }
    # Start with the playhead of the permission-checked HA entity.
    attrs = state.attributes if state else {}
    try:
        value["position_seconds"] = seconds(attrs.get("media_position"))
    except JournalError:
        value["position_seconds"] = None
    updated = attrs.get("media_position_updated_at")
    if isinstance(updated, str) and len(updated) <= 64:
        try:
            updated = datetime.fromisoformat(updated)
        except ValueError:
            updated = None
    if not isinstance(updated, datetime) or updated.utcoffset() is None:
        updated = None
    value["position_updated_at"] = updated.isoformat() if updated else None
    # Inline transport must target the player whose HA state is displayed.
    value["control_player_id"] = None
    if controls and controls.config.get("control_enabled"):
        serial = controls._selected_serial(player_id)
        if serial and source_entity(hass, serial) == entity_id:
            value["control_player_id"] = controls.player_id(serial)
            _apply_control_position(
                value, state, updated, controls.observed_positions.get(serial)
            )
    content = value.get("raw_content_id")
    value["content_key"] = (
        hashlib.sha256(content.encode()).hexdigest()[:16] if content else None
    )
    value["power_state"] = (
        "standby"
        if state and state.state in {"off", "standby"}
        else "on"
        if state and state.state in {"on", "idle", "playing", "paused", "buffering"}
        else "unknown"
    )
    if not is_active_admin(user):
        value = {key: value.get(key) for key in PUBLIC_FIELDS}
    return {"players": [value]}


def _active_content(hass, player):
    if (
        not player
        or not player.get("available")
        or player.get("power_state") != "on"
        or not player.get("content_key")
        or (
            player.get("play_status") in ("stopped", "none")
            and player.get("location") != "intermission"
        )
    ):
        return None
    state = hass.states.get(player["entity_id"])
    content = state.attributes.get("media_content_id") if state else None
    if (
        isinstance(content, str)
        and len(content) <= 255
        and hashlib.sha256(content.encode()).hexdigest()[:16] == player["content_key"]
    ):
        return content
    return None


async def async_snapshot(hass, user, runtime, entry_id, player_id=None):
    """Attach exact Library display data while the HA observation remains current."""
    from ..core.runtime import get_library

    result = snapshot(hass, user, runtime, player_id)
    entry = hass.config_entries.async_get_entry(entry_id)
    if not entry or not (entry.options or entry.data).get("library_enabled"):
        return result
    player = next(iter(result["players"]), None)
    content = _active_content(hass, player)
    if content is None:
        return result
    library = get_library(hass, entry_id, runtime)
    movie = await runtime.repository.async_now_playing_metadata(library.source, content)
    if get_library(hass, entry_id, runtime) is not library:
        raise JournalError("not_ready", "Library integration reloaded")
    result = snapshot(hass, user, runtime, player_id)
    current = next(iter(result["players"]), None)
    if (
        current
        and current.get("entity_id") == player["entity_id"]
        and _active_content(hass, current) == content
    ):
        current["movie"] = movie
    return result
