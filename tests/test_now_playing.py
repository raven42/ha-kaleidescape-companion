"""Now Playing reuses selected HA sources without opening device connections."""

import unittest
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, call, patch

import test_backend as backend_tests
from homeassistant.auth.permissions.const import POLICY_READ


class NowPlayingAPITest(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = backend_tests.BackendTest.asyncSetUp
    call = backend_tests.BackendTest.call

    async def test_manual_only_and_admin_source_permissions(self):
        result = await self.call("now_playing", **self.scope)
        self.assertEqual(result["result"], {"players": []})
        sources = {
            "media_player": "media_player.example",
            "play_status": "sensor.example_status",
            "media_location": "sensor.example_location",
        }
        observer = SimpleNamespace(
            entities=sources, live_state=Mock(return_value={"title": "Fictional movie"})
        )
        with patch.object(self.entry.runtime_data, "observer", observer):
            result = await self.call("now_playing", **self.scope)
            self.assertEqual(result["result"]["players"][0]["title"], "Fictional movie")
            self.assertEqual(
                self.admin.permissions.check_entity.call_args_list,
                [call(entity, POLICY_READ) for entity in sources.values()],
            )
            for denied in sources.values():
                observer.live_state.reset_mock()
                self.admin.permissions.check_entity.side_effect = (
                    lambda entity, permission: entity != denied
                )
                result = await self.call("now_playing", **self.scope)
                self.assertEqual(result["code"], "unauthorized")
                observer.live_state.assert_not_called()

    async def test_inactive_users_cannot_obtain_live_sources_or_cross_dataset(self):
        for user in (
            None,
            SimpleNamespace(is_active=False, is_admin=True),
        ):
            with patch(
                "custom_components.kaleidescape_companion.ui.websocket.get_runtime",
                side_effect=AssertionError("Unauthorized source lookup"),
            ):
                result = await self.call("now_playing", user=user, **self.scope)
            self.assertEqual(result["code"], "unauthorized")
        result = await self.call(
            "now_playing", **{**self.scope, "dataset_id": "another-dataset"}
        )
        self.assertEqual(result["code"], "not_found")

    async def test_regular_users_get_artwork_context_without_recording_internals(self):
        from custom_components.kaleidescape_companion.playback.now_playing import (
            PUBLIC_FIELDS,
        )

        self.hass.states.async_set("media_player.example", "playing")
        user = SimpleNamespace(
            id="reader",
            is_active=True,
            is_admin=False,
            permissions=SimpleNamespace(check_entity=Mock(return_value=True)),
        )
        observer = SimpleNamespace(
            entities={"media_player": "media_player.example"},
            live_state=lambda: {
                "entity_id": "media_player.example",
                "title": "Fictional film",
                "raw_content_id": "private-handle",
                "artwork_key": "cover",
                "session": {"gap_count": 1},
                "recording_error": "private",
                "available": True,
            },
        )
        observer.async_stop = AsyncMock()
        self.entry.runtime_data.observer = observer
        response = await self.call("now_playing", user=user, **self.scope)
        result = response["result"]["players"][0]
        self.assertEqual(set(result), set(PUBLIC_FIELDS))
        self.assertEqual(result["artwork_key"], "cover")
        self.assertTrue(result["content_key"])
        self.assertNotIn("private", str(result))
        user.permissions.check_entity.return_value = False
        self.assertEqual(
            (await self.call("now_playing", user=user, **self.scope))["code"],
            "unauthorized",
        )

    async def test_library_metadata_uses_exact_permitted_playback_identity(self):
        await backend_tests.BackendTest.create(self)
        repository = self.entry.runtime_data.repository
        original, poster, backdrop = "0" * 64, "a" * 64, "b" * 64

        def artwork():
            with repository._db() as db:
                db.execute(
                    "UPDATE library SET artwork_key=?, enrichment=json_set("
                    "enrichment,'$.reviewed.poster_key',?,'$.reviewed.backdrop_key',?) "
                    "WHERE source_handle=?",
                    (original, poster, backdrop, "fictional"),
                )

        await repository._call(artwork)
        self.hass.states.async_set(
            "media_player.example",
            "playing",
            {
                "media_title": "Fictional Film",
                "media_content_id": "fictional",
            },
        )
        observer = SimpleNamespace(
            entities={"media_player": "media_player.example"},
            live_state=lambda: {
                "entity_id": "media_player.example",
                "title": "Fictional Film",
                "raw_content_id": "fictional",
                "available": True,
            },
            async_stop=AsyncMock(),
        )
        self.entry.runtime_data.observer = observer
        user = SimpleNamespace(
            id="reader",
            is_active=True,
            is_admin=False,
            permissions=SimpleNamespace(check_entity=Mock(return_value=True)),
        )
        result = (await self.call("now_playing", user=user, **self.scope))["result"][
            "players"
        ][0]
        self.assertEqual(result["movie"]["duration_seconds"], 7200)
        self.assertEqual(result["movie"]["artwork_key"], poster)
        self.assertEqual(result["movie"]["backdrop_key"], backdrop)
        self.assertNotIn("purchase_date", result["movie"])
        self.assertNotIn("raw_content_id", result)

        async def change_during_read(source, content):
            self.hass.states.async_set(
                "media_player.example", "playing", {"media_content_id": "next"}
            )
            return {"synopsis": "obsolete", "backdrop_key": backdrop}

        with patch.object(repository, "async_now_playing_metadata", change_during_read):
            fresh = (await self.call("now_playing", user=user, **self.scope))["result"]
        self.assertNotIn("movie", fresh["players"][0])
        self.hass.states.async_set(
            "media_player.example", "playing", {"media_content_id": "unmatched"}
        )
        stale = (await self.call("now_playing", user=user, **self.scope))["result"][
            "players"
        ][0]
        self.assertNotIn("movie", stale)
        observer.live_state = lambda: {
            "entity_id": "media_player.example",
            "raw_content_id": "unmatched",
            "available": True,
        }
        result = (await self.call("now_playing", user=user, **self.scope))["result"][
            "players"
        ][0]
        self.assertIsNone(result["movie"])

    async def test_selected_player_uses_registry_and_never_other_player_artwork(
        self,
    ):
        from homeassistant import bootstrap, loader
        from homeassistant.helpers import entity_registry as er

        self.hass.config_entries.async_initialize = AsyncMock()
        self.hass.config_entries.async_wait_initialized = AsyncMock()
        loader.async_setup(self.hass)
        await bootstrap.async_load_base_functionality(self.hass)
        from test_controls import CONFIG, SERIAL

        from custom_components.kaleidescape_companion.playback.controls import (
            PlaybackControls,
        )

        controls = self.entry.runtime_data.controls = PlaybackControls(
            self.hass, self.entry.runtime_data.repository, CONFIG
        )
        player_id = controls.player_id(SERIAL)
        user = SimpleNamespace(
            id="reader",
            is_active=True,
            is_admin=False,
            permissions=SimpleNamespace(check_entity=Mock(return_value=True)),
        )
        response = await self.call(
            "now_playing", user=user, **self.scope, player_id=player_id
        )
        self.assertEqual(response["result"], {"players": []})
        registered = er.async_get(self.hass).async_get_or_create(
            "media_player", "kaleidescape", SERIAL
        )
        self.hass.states.async_set(
            registered.entity_id,
            "playing",
            {
                "media_title": "Fictional Film",
                "media_duration": 7200,
                "media_position": 1234,
                "media_position_updated_at": datetime(2026, 1, 2, tzinfo=UTC),
                "entity_picture": f"/api/media_player_proxy/{registered.entity_id}"
                "?token=never-return",
            },
        )
        response = await self.call(
            "now_playing", user=user, **self.scope, player_id=player_id
        )
        result = response["result"]["players"][0]
        self.assertEqual(result["title"], "Fictional Film")
        self.assertEqual(result["position_seconds"], 1234)
        self.assertEqual(result["position_updated_at"], "2026-01-02T00:00:00+00:00")
        self.assertEqual(result["control_player_id"], player_id)
        self.assertTrue(result["artwork_key"])
        self.assertNotIn("never-return", str(result))
        self.assertNotIn(SERIAL, str(result))
        attrs = dict(self.hass.states.get(registered.entity_id).attributes)
        for stored, expected in (
            ("2026-01-02T00:00:00Z", "2026-01-02T00:00:00+00:00"),
            ("not a timestamp", None),
        ):
            self.hass.states.async_set(
                registered.entity_id,
                "playing",
                {**attrs, "media_position_updated_at": stored},
            )
            result = await self.call(
                "now_playing", user=user, **self.scope, player_id=player_id
            )
            self.assertEqual(
                result["result"]["players"][0]["position_updated_at"], expected
            )
        location = er.async_get(self.hass).async_get_or_create(
            "sensor", "kaleidescape", f"{SERIAL}-media_location"
        )
        self.hass.states.async_set(location.entity_id, "intermission")
        result = await self.call(
            "now_playing", user=user, **self.scope, player_id=player_id
        )
        self.assertEqual(result["result"]["players"][0]["location"], "intermission")
        user.permissions.check_entity.side_effect = lambda entity, _policy: (
            entity != location.entity_id
        )
        result = await self.call(
            "now_playing", user=user, **self.scope, player_id=player_id
        )
        self.assertEqual(result["result"]["players"][0]["location"], "unknown")
        for state, power in (
            ("off", "standby"),
            ("standby", "standby"),
            ("idle", "on"),
            ("unavailable", "unknown"),
            ("unknown", "unknown"),
        ):
            self.hass.states.async_set(registered.entity_id, state)
            result = await self.call(
                "now_playing", user=user, **self.scope, player_id=player_id
            )
            self.assertEqual(result["result"]["players"][0]["power_state"], power)
        denied = await self.call(
            "now_playing", user=user, **self.scope, player_id="unknown-player"
        )
        self.assertFalse(denied["success"])
