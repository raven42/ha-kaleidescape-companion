"""Fictional grouped browsing and display preferences; never contact devices."""

import json
import sqlite3
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import test_backend as backend_tests
import test_library as library_tests
import test_repository as repository_tests
from test_library import (
    ORIGIN,
    ROWS,
    SOURCE,
    catalog,
    listing,
    title_id,
)

from custom_components.kaleidescape_companion.core.models import JournalError


class GroupedLibraryTest(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = library_tests.LibraryStorageTest.asyncSetUp
    seed = library_tests.LibraryStorageTest.seed
    page = library_tests.LibraryStorageTest.page
    assert_error = library_tests.LibraryStorageTest.assert_error

    def test_cache_context_changes_for_date_window_and_timezone(self):
        from custom_components.kaleidescape_companion.ui.websocket import (
            _library_cache_context,
        )

        base = _library_cache_context("2026-11-23", 2, "UTC", SOURCE)
        self.assertEqual(len(base), 64)
        self.assertNotEqual(
            base, _library_cache_context("2026-11-24", 2, "UTC", SOURCE)
        )
        self.assertNotEqual(
            base, _library_cache_context("2026-11-23", 4, "UTC", SOURCE)
        )
        self.assertNotEqual(
            base, _library_cache_context("2026-11-23", 2, "America/Chicago", SOURCE)
        )
        self.assertNotEqual(
            base, _library_cache_context("2026-11-23", 2, "UTC", "other-source")
        )

    async def test_cache_revision_tracks_journal_changes_without_catalog_changes(self):
        await self.repository.async_library_catalog(ORIGIN, ROWS, {})
        before = await self.repository.async_library_info(SOURCE)
        for grouped in (True, False):
            page = await self.repository.async_library_list(
                SOURCE, {"grouped": grouped}
            )
            self.assertEqual(page["cache_revision"], before["cache_revision"])
        await self.repository.async_create(str(uuid4()), repository_tests.viewing())
        after = await self.repository.async_library_info(SOURCE)
        self.assertEqual(after["revision"], before["revision"])
        self.assertGreater(after["cache_revision"], before["cache_revision"])
        page = await self.repository.async_library_list(SOURCE, {"grouped": True})
        self.assertEqual(page["cache_revision"], after["cache_revision"])

    async def test_system_filters_are_grouped_validated_and_combine_with_facets(self):
        await self.repository.async_metadata_sources({"metadata_tmdb_enabled": True})
        await self.repository.async_library_catalog(ORIGIN, ROWS, {})
        page = await self.repository.async_library_list(
            SOURCE, {"grouped": True, "system_filters": ["missing_metadata"]}
        )
        self.assertEqual(page["total"], 2)
        page = await self.repository.async_library_list(
            SOURCE,
            {
                "grouped": True,
                "system_filters": ["missing_metadata", "missing_artwork"],
                "genre": ["Drama"],
            },
        )
        self.assertEqual([item["title"] for item in page["items"]], [ROWS[1]["title"]])
        for invalid in (["not_a_filter"], ["edited", "edited"], "edited"):
            with self.assertRaises(JournalError):
                await self.repository.async_library_list(
                    SOURCE, {"system_filters": invalid}
                )

    async def test_sql_syntax_in_facets_and_sort_cannot_change_queries(self):
        await self.repository.async_library_catalog(ORIGIN, ROWS, {})
        payload = "' OR 1=1 --"
        for grouped in (False, True):
            for key in ("collection", "actor", "director", "rating", "genre", "format"):
                with self.subTest(grouped=grouped, facet=key):
                    page = await self.repository.async_library_list(
                        SOURCE, {"grouped": grouped, key: [payload]}
                    )
                    self.assertEqual(page["total"], 0)
            with self.assert_error("invalid_request"):
                await self.repository.async_library_list(
                    SOURCE, {"grouped": grouped, "sort": "name; DROP TABLE library"}
                )
        self.assertEqual(
            (await self.repository.async_library_list(SOURCE, {"grouped": True}))[
                "total"
            ],
            2,
        )

    async def test_upgraded_filter_finds_newer_higher_quality_versions(self):
        await self.repository.async_library_catalog(ORIGIN, ROWS, {})

        def detected():
            db = self.repository._db()
            db.execute(
                "UPDATE library SET first_seen=? WHERE id=?",
                ("2026-11-01T00:00:00+00:00", title_id(SOURCE, "fixture-a2")),
            )
            db.execute(
                "UPDATE library SET first_seen=? WHERE id=?",
                ("2026-11-04T00:00:00+00:00", title_id(SOURCE, "fixture-a")),
            )
            db.commit()

        await self.repository._call(detected)
        page = await self.repository.async_library_list(
            SOURCE, {"grouped": True, "system_filters": ["upgraded"]}
        )
        self.assertEqual([item["title"] for item in page["items"]], [ROWS[0]["title"]])

    async def test_statuses_and_group_filters_follow_source_collections(self):
        rows = [
            {**ROWS[0], "source_group": group, "source_handle": handle, "title": group}
            for group, handle in (
                ("new-only", "new-only"),
                ("no-status", "no-status"),
                ("played", "played-new"),
                ("played", "played-played"),
                ("paused", "paused-played"),
                ("paused", "paused-paused"),
            )
        ]
        await self.repository.async_library_catalog(
            ORIGIN,
            rows,
            {
                "New": ["new-only", "played-new"],
                "Played": ["played-played", "paused-played"],
                "Paused": ["paused-paused"],
            },
        )
        all_movies = await self.repository.async_library_list(SOURCE, {"grouped": True})
        self.assertEqual(
            {r["title"]: r["watched_status"] for r in all_movies["items"]},
            {
                "new-only": "unwatched",
                "no-status": "none",
                "played": "watched",
                "paused": "in_progress",
            },
        )
        self.assertEqual(
            next(row for row in all_movies["items"] if row["title"] == "played")[
                "movie_statuses"
            ],
            ["unwatched", "watched"],
        )
        for status, titles in (
            ("unwatched", {"new-only", "played"}),
            ("none", {"no-status"}),
            ("watched", {"played", "paused"}),
            ("in_progress", {"paused"}),
        ):
            page = await self.repository.async_library_list(
                SOURCE, {"grouped": True, "status": [status]}
            )
            self.assertEqual({row["title"] for row in page["items"]}, titles)

    async def test_watch_soon_follows_group_even_when_collection_is_hidden(self):
        await self.repository.async_library_catalog(
            ORIGIN, ROWS, {"WatchSoon": ["fixture-a2"]}
        )
        grouped = await self.repository.async_library_list(
            SOURCE, {"grouped": True}, "WatchSoon"
        )
        movie = next(row for row in grouped["items"] if row["version_count"] == 2)
        self.assertTrue(movie["is_watch_soon"])
        self.assertNotIn("WatchSoon", movie["collections"])
        self.assertFalse(
            next(row for row in grouped["items"] if row["version_count"] == 1)[
                "is_watch_soon"
            ]
        )
        versions = await self.repository.async_library_versions(SOURCE, movie["id"])
        self.assertTrue(all(row["is_watch_soon"] for row in versions["items"]))
        search = await self.repository.async_library_search(SOURCE, "Voyage", "")
        self.assertTrue(all(row["is_watch_soon"] for row in search["items"]))

    async def test_favorites_badge_and_filter_use_available_group_membership(self):
        await self.repository.async_library_catalog(
            ORIGIN, ROWS, {"Favorites": ["fixture-a2"]}
        )
        grouped = await self.repository.async_library_list(
            SOURCE, {"grouped": True}, "Favorites"
        )
        movie = next(row for row in grouped["items"] if row["version_count"] == 2)
        self.assertTrue(movie["is_favorite"])
        self.assertNotIn("Favorites", movie["collections"])
        filtered = await self.repository.async_library_list(
            SOURCE, {"grouped": True, "status": ["favorite"]}, "Favorites"
        )
        self.assertEqual([row["id"] for row in filtered["items"]], [movie["id"]])
        versions = await self.repository.async_library_versions(SOURCE, movie["id"])
        self.assertTrue(all(row["is_favorite"] for row in versions["items"]))

    async def test_movie_badge_filters_match_any_and_follow_group_memberships(self):
        names = ("played", "new", "paused", "favorite", "soon", "ordinary")
        rows = [
            {
                **ROWS[0],
                "source_group": name,
                "source_handle": name,
                "title": name,
                "genres": ["Drama" if name in ("played", "recent") else "Adventure"],
            }
            for name in names
        ]
        collections = {
            "Played": ["played"],
            "New": ["new"],
            "Paused": ["paused"],
            "Favorites": ["favorite"],
            "WatchSoon": ["soon"],
        }
        await self.repository.async_library_catalog(ORIGIN, rows, collections)
        recent = {
            **ROWS[0],
            "source_group": "recent",
            "source_handle": "recent",
            "title": "recent",
            "genres": ["Drama"],
        }
        await self.repository.async_library_catalog(
            ORIGIN, [*rows, recent], collections
        )
        for status, expected in (
            ("watched", "played"),
            ("unwatched", "new"),
            ("in_progress", "paused"),
            ("favorite", "favorite"),
            ("watch_soon", "soon"),
            ("recently_added", "recent"),
        ):
            page = await self.repository.async_library_list(
                SOURCE, {"grouped": True, "status": [status]}, "Favorites\nWatchSoon", 0
            )
            self.assertEqual([row["title"] for row in page["items"]], [expected])
        page = await self.repository.async_library_list(
            SOURCE,
            {"grouped": True, "status": ["watched", "favorite", "recently_added"]},
            "",
            0,
        )
        self.assertEqual(
            {row["title"] for row in page["items"]}, {"played", "favorite", "recent"}
        )
        page = await self.repository.async_library_list(
            SOURCE,
            {
                "grouped": True,
                "status": ["watched", "favorite", "recently_added"],
                "genre": ["Drama"],
            },
            "",
            0,
        )
        self.assertEqual({row["title"] for row in page["items"]}, {"played", "recent"})

    async def test_group_ratings_include_versions_beyond_the_current_detail_page(self):
        await self.repository.async_library_catalog(
            ORIGIN,
            [
                {
                    **ROWS[0],
                    "source_handle": f"version-{index}",
                    "rating": "R" if index == 59 else "PG",
                    "edition": "SD" if index == 59 else "4K",
                    "formats": ["SD" if index == 59 else "4K"],
                }
                for index in range(60)
            ],
        )
        group = (await self.page(grouped=True))["items"][0]
        self.assertEqual(group["content_ratings"], ["PG", "R"])
        details = await self.repository.async_library_versions(SOURCE, group["id"])
        self.assertEqual(len(details["items"]), 50)
        self.assertEqual({row["rating"] for row in details["items"]}, {"PG"})
        self.assertEqual(group["version_count"], 60)

    async def test_group_purchase_details_include_later_versions_and_are_private(self):
        rows = [{**ROWS[0], "source_handle": f"variant-{index}"} for index in range(61)]
        rows.append(
            {**ROWS[1], "source_handle": "other-movie", "source_group": "other"}
        )
        await self.repository.async_library_catalog(ORIGIN, rows, {})
        first_id = title_id(SOURCE, "variant-0")
        page = await self.repository.async_library_versions(SOURCE, first_id)
        later = await self.repository.async_library_versions(SOURCE, first_id, 50)
        late_id = later["items"][0]["id"]

        def add_receipts():
            db = self.repository._db()
            with db:
                for ident, owner, order in (
                    ("a" * 64, late_id, "LATER-VERSION"),
                    ("b" * 64, first_id, "FIRST-VERSION"),
                    ("c" * 64, title_id(SOURCE, "other-movie"), "OTHER-GROUP"),
                ):
                    db.execute(
                        "INSERT INTO purchase_records "
                        "(id,title,purchased_on,purchase_price,order_id,"
                        "imported_at,library_id) "
                        "VALUES (?,?,?,?,?,?,?)",
                        (
                            ident,
                            "Fictional",
                            "2020-01-02",
                            "$9.99",
                            order,
                            "2020-01-02T00:00:00+00:00",
                            owner,
                        ),
                    )

        await self.repository._call(add_receipts)
        filtered = await self.repository.async_library_list(
            SOURCE, {"grouped": True, "system_filters": ["multiple_purchase_records"]}
        )
        self.assertEqual(
            [item["title"] for item in filtered["items"]], [ROWS[0]["title"]]
        )
        reader = await self.repository.async_library_versions(SOURCE, first_id)
        self.assertNotIn("group_purchase_details", reader)
        self.assertNotIn("LATER-VERSION", str(reader))
        admin_first = await self.repository.async_library_versions(
            SOURCE, first_id, admin=True
        )
        admin_later = await self.repository.async_library_versions(
            SOURCE, first_id, 50, admin=True
        )
        details = admin_first["group_purchase_details"]
        self.assertEqual(details, admin_later["group_purchase_details"])
        self.assertEqual(
            {r["order_id"] for r in details["records"]},
            {"LATER-VERSION", "FIRST-VERSION"},
        )
        self.assertFalse(details["truncated"])
        record = next(r for r in details["records"] if r["library_id"] == late_id)
        plan = await self.repository.async_purchase_repair_preview(
            "correct",
            record["id"],
            record["token"],
            {"purchase_price": "$8.99"},
            "admin",
        )
        self.assertEqual(plan["before"]["id"], record["id"])
        self.assertEqual(page["total"], 61)

    async def test_versions_sort_quality_then_runtime_with_stable_pagination(self):
        variants = [
            ("sd", "SD", 10000),
            ("hd", "HD", 9000),
            ("4k-short", "4K Dolby Vision", 6000),
            ("4k-long", "4K HDR10", 7000),
            ("cinema", "4K Cinematic Dolby Vision", 5000),
            ("unknown", "Unknown", None),
        ]
        await self.repository.async_library_catalog(
            ORIGIN,
            [
                {
                    **ROWS[0],
                    "source_handle": handle,
                    "source_group": "one-movie",
                    "edition": edition,
                    "formats": [edition],
                    "duration_seconds": duration,
                }
                for handle, edition, duration in variants
            ],
        )
        page = await self.repository.async_library_versions(
            SOURCE, title_id(SOURCE, "sd")
        )
        self.assertEqual(
            [row["id"] for row in page["items"]],
            [
                title_id(SOURCE, handle)
                for handle in ("cinema", "4k-long", "4k-short", "hd", "sd", "unknown")
            ],
        )
        self.assertEqual(
            (
                await self.repository.async_library_versions(
                    SOURCE, title_id(SOURCE, "4k-short"), 0, page["revision"]
                )
            )["items"],
            page["items"],
        )

    async def test_seeded_random_sort_is_stable_across_pages_and_reshuffles(self):
        rows = [
            {
                **ROWS[0],
                "source_handle": f"movie-{i}-version-{j}",
                "source_group": f"group-{i}",
                "title": f"Fictional movie {i}",
            }
            for i in range(30)
            for j in range(2)
        ]
        await self.repository.async_library_catalog(ORIGIN, rows, {})
        filters = {"grouped": True, "sort": "random", "random_seed": "a" * 32}
        whole = await self.page(**filters, limit=100)
        expected = [row["id"] for row in whole["items"]]
        paged = []
        for offset in range(0, 30, 7):
            page = await self.page(
                **filters, limit=7, offset=offset, revision=whole["revision"]
            )
            paged.extend(row["id"] for row in page["items"])
        self.assertEqual(paged, expected)
        self.assertEqual(len(set(paged)), 30)
        self.assertTrue(all(row["version_count"] == 2 for row in whole["items"]))
        self.assertEqual(
            [
                row["id"]
                for row in (await self.page(**filters, descending=True, limit=100))[
                    "items"
                ]
            ],
            expected,
        )
        reshuffled = await self.page(**{**filters, "random_seed": "b" * 32}, limit=100)
        self.assertNotEqual([row["id"] for row in reshuffled["items"]], expected)
        self.assertEqual({row["id"] for row in reshuffled["items"]}, set(expected))
        for seed in (None, 1, True, "bad", "a" * 33, "' OR 1=1 --"):
            with self.subTest(seed=seed), self.assert_error("invalid_request"):
                await self.page(sort="random", random_seed=seed)
        versions = await self.page(sort="random", random_seed="a" * 32, limit=100)
        self.assertEqual(versions["total"], 60)
        self.assertEqual(len({row["id"] for row in versions["items"]}), 60)

    async def test_year_genre_formats_and_unrated_filters_use_exact_positive_metadata(
        self,
    ):
        rows = [
            {
                **ROWS[0],
                "edition": "4K HDR10 Dolby Atmos",
                "formats": ["4K HDR10 Dolby Atmos"],
            },
            {**ROWS[1], "rating": "", "edition": "SD", "formats": ["SD"]},
            {
                **ROWS[2],
                "edition": "4K Cinematic Dolby Vision",
                "formats": ["4K Cinematic Dolby Vision"],
            },
        ]
        await self.repository.async_library_catalog(ORIGIN, rows, {})
        for filters, versions, groups in [
            ({"year": ["2025"]}, 2, 1),
            ({"genre": ["Adventure", "Missing"]}, 2, 1),
            ({"format": ["4K"]}, 1, 1),
            ({"format": ["4K Cinematic"]}, 1, 1),
            ({"format": ["HDR10"]}, 1, 1),
            ({"format": ["Dolby Vision"]}, 1, 1),
            ({"format": ["Dolby Atmos"]}, 1, 1),
            ({"format": ["SD"]}, 1, 1),
            ({"format": ["SD", "4K Cinematic"]}, 2, 2),
            ({"format": ["4K HDR10 Dolby Atmos"]}, 1, 1),
            ({"format": ["4K"], "genre": ["Drama"]}, 0, 0),
            (
                {"genre": ["Adventure"], "year": ["2025"], "format": ["Dolby Vision"]},
                1,
                1,
            ),
            ({"rating": ["Unrated"]}, 1, 1),
            ({"format": ["' OR 1=1 --"]}, 0, 0),
            ({"genre": ["' OR 1=1 --"]}, 0, 0),
        ]:
            with self.subTest(filters=filters):
                self.assertEqual((await self.page(**filters))["total"], versions)
                page = await self.page(grouped=True, **filters)
                self.assertEqual(page["total"], groups)
                if page["items"] and "2025" in filters.get("year", []):
                    self.assertEqual(page["items"][0]["version_count"], 2)
        facets = (await self.page())["facets"]
        self.assertEqual(facets["year"], ["2025", "2024"])
        self.assertEqual(facets["genres"], ["Adventure", "Drama"])
        self.assertIn("HDR10", facets["format"])
        self.assertIn("4K Cinematic", facets["format"])
        self.assertNotIn("4K HDR10 Dolby Atmos", facets["format"])
        self.assertNotIn("4K Cinematic Dolby Vision", facets["format"])
        self.assertIn("Unrated", facets["rating"])
        for filters in [
            {"year": ["2025 OR 1=1"]},
            {"year": [2025]},
            {"format": [True]},
            {"genre": ["x"] * 101},
        ]:
            with self.assert_error("invalid_request"):
                await self.page(**filters)

    async def test_unrated_ignores_missing_ratings_in_partly_rated_groups(self):
        rows = [ROWS[0], {**ROWS[2], "rating": ""}, {**ROWS[1], "rating": ""}]
        await self.repository.async_library_catalog(ORIGIN, rows, {})
        for grouped in (False, True):
            result = await self.page(grouped=grouped, rating=["Unrated"])
            self.assertEqual(result["total"], 1)
            self.assertEqual(result["items"][0]["title"], ROWS[1]["title"])
            self.assertIn("Unrated", result["facets"]["rating"])

        await self.repository.async_library_catalog(
            ORIGIN, [rows[0], rows[1], {**rows[2], "rating": "R"}], {}
        )
        result = await self.page(grouped=True, rating=["Unrated"])
        self.assertEqual(result["total"], 0)
        self.assertNotIn("Unrated", result["facets"]["rating"])
        self.assertEqual(
            (await self.page(grouped=True, rating=["Unrated", "PG"]))["total"], 1
        )

    async def test_science_fiction_variants_share_one_genre_facet(self):
        rows = [
            {**ROWS[0], "genres": ["Sci-Fi", "Science Fiction"]},
            {**ROWS[1], "genres": ["Science Fiction"]},
        ]
        await self.repository.async_library_catalog(ORIGIN, rows, {})
        page = await self.page(genre=["Science Fiction"])
        self.assertEqual(page["total"], 2)
        self.assertEqual((await self.page(genre=["Sci-Fi"]))["total"], 2)
        self.assertIn("Science Fiction", page["facets"]["genres"])
        self.assertNotIn("Sci-Fi", page["facets"]["genres"])

    async def test_expanded_filters_stay_below_legacy_sqlite_parameter_limit(self):
        await self.seed()

        # Exercise the actual 999-variable ceiling rather than relying on the
        # development interpreter's much larger default limit.
        def constrain():
            return self.repository._db().setlimit(
                sqlite3.SQLITE_LIMIT_VARIABLE_NUMBER, 999
            )

        previous = await self.repository._call(constrain)
        self.addAsyncCleanup(
            self.repository._call,
            lambda: self.repository._db().setlimit(
                sqlite3.SQLITE_LIMIT_VARIABLE_NUMBER, previous
            ),
        )
        filters = {
            key: [str(index) for index in range(100)]
            for key in [
                "collection",
                "actor",
                "director",
                "rating",
                "genre",
                "year",
                "format",
            ]
        }
        filters["status"] = ["watched", "unwatched", "unknown", "in_progress"]
        # Hidden names are loaded from real cached collections, not user SQL.
        hidden = [f"Hidden {index}" for index in range(200)]
        await self.repository.async_library_catalog(
            ORIGIN, ROWS, {name: [] for name in hidden}
        )
        page = await self.repository.async_library_list(
            SOURCE, {**filters, "grouped": True, "sort": "collection"}, hidden
        )
        self.assertEqual(page["total"], 0)
        self.assertEqual((await self.page())["total"], 3)

    async def test_grouping_preserves_versions_and_expands_all_formats(self):
        await self.seed()
        page = await self.page(grouped=True)
        self.assertEqual(page["total"], 2)
        group = next(row for row in page["items"] if row["version_count"] == 2)
        self.assertEqual(group["formats"], ["4K", "HD"])
        self.assertEqual(group["watched_status"], "watched")
        self.assertEqual(group["years"], [2025])
        versions = await self.repository.async_library_versions(SOURCE, group["id"])
        self.assertEqual(versions["total"], 2)
        self.assertEqual(
            {row["id"] for row in versions["items"]},
            {title_id(SOURCE, "fixture-a"), title_id(SOURCE, "fixture-a2")},
        )
        self.assertEqual(
            len((await self.repository.async_inspect("library"))["items"]), 3
        )
        self.assertEqual((await self.repository.async_info())["viewing_count"], 0)

    async def test_source_groups_separate_same_named_remakes(
        self,
    ):
        rows = [
            *ROWS,
            {
                **ROWS[1],
                "source_handle": "remake",
                "source_group": "other-work",
                "title": ROWS[0]["title"].upper(),
                "year": 1990,
            },
        ]
        await self.repository.async_library_catalog(ORIGIN, rows, {})
        page = await self.page(grouped=True)
        self.assertEqual(page["total"], 3)
        group = next(row for row in page["items"] if row["version_count"] == 2)
        self.assertEqual(group["years"], [2025])
        versions = await self.repository.async_library_versions(SOURCE, group["id"])
        self.assertEqual(versions["total"], 2)
        self.assertEqual({row["year"] for row in versions["items"]}, {2025})
        remake = next(row for row in page["items"] if row["year"] == 1990)
        self.assertEqual(remake["version_count"], 1)
        self.assertEqual(
            (await self.repository.async_library_versions(SOURCE, remake["id"]))[
                "total"
            ],
            1,
        )

    async def test_missing_descriptions_inherit_within_source_group_only(self):
        rows = [
            {**ROWS[0], "synopsis": "Main version description"},
            {
                **ROWS[2],
                "title": "An alternate display name",
                "year": None,
                "directors": [],
                "rating": "",
                "genres": [],
                "duration_seconds": None,
            },
            {
                **ROWS[1],
                "title": ROWS[0]["title"],
                "year": 1990,
                "directors": ["Remake Director"],
            },
        ]
        await self.repository.async_library_catalog(ORIGIN, rows, {})
        group = next(
            row
            for row in (await self.page(grouped=True))["items"]
            if row["version_count"] == 2
        )
        self.assertEqual(group["year"], 2025)
        versions = await self.repository.async_library_versions(SOURCE, group["id"])
        sparse = next(
            row
            for row in versions["items"]
            if row["id"] == title_id(SOURCE, "fixture-a2")
        )
        self.assertEqual(sparse["year"], 2025)
        self.assertEqual(sparse["directors"], ["A. Director"])
        self.assertEqual(sparse["synopsis"], "Main version description")
        self.assertEqual(sparse["edition"], "HD")
        self.assertIsNone(sparse["duration_seconds"])
        self.assertNotIn("source_group", sparse)
        ungrouped = (await self.page())["items"]
        self.assertEqual(
            next(row for row in ungrouped if row["id"] == sparse["id"]), sparse
        )
        remake = next(
            row for row in ungrouped if row["id"] == title_id(SOURCE, "fixture-b")
        )
        self.assertEqual(remake["year"], 1990)
        self.assertEqual(remake["directors"], ["Remake Director"])
        # Inheritance follows fresh source data, preserving populated conflicts.
        await self.repository.async_library_catalog(
            ORIGIN, [{**rows[0], "year": 2024}, {**rows[1], "rating": "R"}, rows[2]], {}
        )
        updated = (await self.repository.async_library_versions(SOURCE, sparse["id"]))[
            "items"
        ]
        sparse = next(row for row in updated if row["id"] == sparse["id"])
        self.assertEqual(sparse["year"], 2024)
        self.assertEqual(sparse["rating"], "R")
        raw = next(
            row
            for row in (await self.repository.async_inspect("library"))["items"]
            if row["id"] == sparse["id"]
        )
        self.assertIsNone(json.loads(raw["data"])["year"])
        await self.repository.async_library_catalog(ORIGIN, [rows[1], rows[2]], {})
        remaining = (
            await self.repository.async_library_versions(SOURCE, sparse["id"])
        )["items"][0]
        self.assertIsNone(remaining["year"])
        self.assertEqual(remaining["directors"], [])

    async def test_same_group_token_in_another_source_cannot_supply_metadata(self):
        await self.repository.async_library_catalog(
            ORIGIN, [{**ROWS[0], "year": None, "directors": []}], {}
        )
        await self.repository.async_library_catalog(
            "http://another-fictional.local",
            [{**ROWS[0], "year": 1990, "directors": ["Other Source Director"]}],
            {},
        )
        row = (await self.page())["items"][0]
        self.assertIsNone(row["year"])
        self.assertEqual(row["directors"], [])

    async def test_filters_match_one_version_but_details_include_all(
        self,
    ):
        await self.seed()
        result = await self.page(
            grouped=True, actor=["Zoë Example"], collection=["Favorites"]
        )
        self.assertEqual(result["total"], 1)
        self.assertEqual(result["items"][0]["version_count"], 2)
        self.assertEqual(
            (
                await self.page(
                    grouped=True, collection=["Paused"], actor=["Zoë Example"]
                )
            )["total"],
            0,
        )

    async def test_grouping_precedes_pagination_and_all_heading_sorts_work(self):
        rows = [
            {
                **ROWS[0],
                "source_handle": f"version-{index}",
                "source_group": f"group-{index // 2}",
                "title": f"Title {index // 2:03}",
            }
            for index in range(124)
        ]
        await self.repository.async_library_catalog(ORIGIN, rows, {})
        first = await self.page(grouped=True)
        second = await self.page(grouped=True, offset=50, revision=first["revision"])
        self.assertEqual(first["total"], 62)
        self.assertEqual(len(first["items"]), 50)
        self.assertEqual(len(second["items"]), 12)
        self.assertFalse(
            {row["title"] for row in first["items"]}
            & {row["title"] for row in second["items"]}
        )
        self.assertTrue(
            all(row["version_count"] == 2 for row in first["items"] + second["items"])
        )
        for sort in ("name", "year", "collection", "length", "watched", "added"):
            self.assertEqual(
                (await self.page(grouped=True, sort=sort, descending=True))["total"], 62
            )

    async def test_list_limit_up_to_1000_and_sqlite_parameter_bounds(self):
        rows = [
            {
                **ROWS[0],
                "source_handle": f"v-{index}",
                "source_group": f"g-{index}",
                "title": f"Title {index:04}",
            }
            for index in range(1051)
        ]
        await self.repository.async_library_catalog(
            ORIGIN, rows, {"Played": [row["source_handle"] for row in rows]}
        )
        await self.repository._call(
            lambda: self.repository._db().setlimit(
                sqlite3.SQLITE_LIMIT_VARIABLE_NUMBER, 999
            )
        )
        for grouped in (False, True):
            first = await self.page(grouped=grouped, limit=1000)
            self.assertEqual(first["limit"], 1000)
            self.assertEqual(len(first["items"]), 1000)
            self.assertTrue(first["has_more"])
            final = await self.page(
                grouped=grouped, limit=1000, offset=1000, revision=first["revision"]
            )
            self.assertEqual(len(final["items"]), 51)
            self.assertFalse(final["has_more"])
            self.assertEqual(
                len({row["id"] for row in first["items"] + final["items"]}), 1051
            )
            self.assertTrue(
                all(row["collections"] == ["Played"] for row in first["items"])
            )
            self.assertEqual(
                len((await self.page(grouped=grouped, limit=1))["items"]), 1
            )
        for value in (True, False, 0, -1, 1001, 1.5, "1000", None):
            with self.assert_error("invalid_request"):
                await self.page(limit=value)

    async def test_group_pages_are_compact_and_oversized_responses_are_rejected(self):
        await self.seed()
        one = await self.page(grouped=True, limit=1)
        self.assertNotIn("synopsis", one["items"][0])
        self.assertNotIn("actors", one["items"][0])
        details = await self.repository.async_library_versions(
            SOURCE, one["items"][0]["id"]
        )
        self.assertIn("actors", details["items"][0])
        self.assertIn("synopsis", details["items"][0])
        budget = len(json.dumps(one, ensure_ascii=False).encode()) + 16
        with patch(
            "custom_components.kaleidescape_companion.library.browse.MAX_PAGE_BYTES",
            budget,
        ):
            with self.assert_error("library_page_too_large"):
                await self.page(grouped=True, limit=2)
            self.assertEqual(
                (await self.page(grouped=True, limit=1))["items"], one["items"]
            )
            with self.assert_error("library_page_too_large"):
                await self.repository.async_library_versions(
                    SOURCE, one["items"][0]["id"]
                )
        self.assertEqual((await self.page())["total"], 3)

    async def test_exclusions_hide_names_without_hiding_movies_or_changing_status(self):
        await self.seed()
        excluded = "favorites\npLaYeD"
        for grouped in (False, True):
            page = await self.repository.async_library_list(
                SOURCE, {"grouped": grouped, "sort": "collection"}, excluded
            )
            self.assertEqual(page["total"], 2 if grouped else 3)
            self.assertEqual(page["facets"]["collections"], ["Paused"])
            self.assertFalse(
                any(
                    set(row["collections"]) & {"Played", "Favorites"}
                    for row in page["items"]
                )
            )
        info = await self.repository.async_library_info(SOURCE, excluded)
        self.assertEqual(info["collection_count"], 1)
        page = await self.repository.async_library_list(
            SOURCE, {"grouped": True, "status": ["watched"]}, excluded
        )
        self.assertEqual(page["total"], 2)
        self.assertTrue(
            all("watched" in row["movie_statuses"] for row in page["items"])
        )
        watched = next(
            row for row in page["items"] if row["watched_status"] == "watched"
        )
        versions = await self.repository.async_library_versions(
            SOURCE, watched["id"], excluded=excluded
        )
        self.assertTrue(all(not row["collections"] for row in versions["items"]))
        self.assertEqual(
            (
                await self.repository.async_library_list(
                    SOURCE, {"collection": ["Favorites"]}, excluded
                )
            )["total"],
            0,
        )
        self.assertEqual((await self.page(collection=["Favorites"]))["total"], 1)

    async def test_collection_preferences_invalidate_pagination_without_source_mutation(
        self,
    ):
        await self.seed()
        before = await self.repository.async_library_list(SOURCE, {"grouped": True})
        info = await self.repository.async_library_info(SOURCE, "Favorites")
        self.assertEqual(info["revision"], before["revision"])
        self.assertNotEqual(info["preferences_key"], before["preferences_key"])
        with self.assert_error("refresh_required"):
            await self.repository.async_library_list(
                SOURCE,
                {
                    "grouped": True,
                    "offset": 50,
                    "preferences_key": before["preferences_key"],
                },
                "Favorites",
            )

    async def test_version_pages_are_bounded_scoped_and_revision_checked(self):
        rows = [{**ROWS[0], "source_handle": f"variant-{index}"} for index in range(61)]
        await self.repository.async_library_catalog(ORIGIN, rows, {})
        group = (await self.page(grouped=True))["items"][0]
        first = await self.repository.async_library_versions(SOURCE, group["id"])
        second = await self.repository.async_library_versions(
            SOURCE, group["id"], 50, first["revision"]
        )
        self.assertEqual(len(first["items"]), 50)
        self.assertTrue(first["has_more"])
        self.assertEqual(len(second["items"]), 11)
        self.assertFalse(second["has_more"])
        with self.assert_error("not_found"):
            await self.repository.async_library_versions("f" * 64, group["id"])
        with self.assert_error("refresh_required"):
            await self.repository.async_library_versions(
                SOURCE, group["id"], revision=0
            )
        for key, offset in (
            ("../../file", 0),
            (group["id"], True),
            (group["id"], -1),
            (group["id"], 10001),
        ):
            with self.assert_error("invalid_request"):
                await self.repository.async_library_versions(SOURCE, key, offset)
        for item in first["items"]:
            self.assertFalse(
                set(item)
                & {
                    "source_handle",
                    "source_group",
                    "source_id",
                    "origin",
                    "data",
                    "artwork_path",
                }
            )

    def test_multiple_summary_does_not_hide_exact_handle_format_rows(self):
        rows = [
            {**ROWS[0], "edition": "Multiple"},
            {**ROWS[0], "edition": "4K Dolby Vision"},
            {**ROWS[2], "edition": "HD"},
        ]
        parsed, _ = catalog(listing(rows))
        self.assertEqual(len(parsed), 2)
        self.assertEqual(parsed[0]["source_handle"], ROWS[0]["source_handle"])
        self.assertEqual(parsed[0]["formats"], ["4K Dolby Vision"])
        self.assertEqual(parsed[0]["edition"], "4K Dolby Vision")
        self.assertEqual(parsed[1]["formats"], ["HD"])

    def test_exclusion_setting_is_bounded_and_defaults_empty(self):
        from custom_components.kaleidescape_companion.ui.preferences import (
            validate_shared,
        )

        self.assertEqual(validate_shared({})["hidden_collections"], [])
        for value in ([123], "a" * 257, "\n".join(["a"] * 201), "bad\x00value"):
            with self.assertRaises(JournalError):
                validate_shared({"hidden_collections": value})


class GroupedLibraryApiTest(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = backend_tests.BackendTest.asyncSetUp
    call = backend_tests.BackendTest.call

    async def test_reader_viewings_include_completion_time_without_private_fields(self):
        object.__setattr__(self.entry, "data", {"library_enabled": True})
        runtime = self.entry.runtime_data
        runtime.library = SimpleNamespace(source=SOURCE, async_stop=AsyncMock())
        reader = SimpleNamespace(id="reader", is_active=True, is_admin=False)
        viewing = {
            "id": str(uuid4()),
            "title": "Fictional movie",
            "started_at": "2026-10-24T23:00:00+00:00",
            "ended_at": None,
            "completed_at": "2026-10-25T01:00:00+00:00",
            "status": "completed",
            "notes": "private",
            "source_id": "private-source",
        }
        with patch.object(
            runtime.repository,
            "async_list",
            new_callable=AsyncMock,
            return_value={"items": [viewing], "next_cursor": None, "revision": 1},
        ):
            result = await self.call(
                "library/viewings",
                user=reader,
                **self.scope,
                title_id=title_id(SOURCE, "fixture-a"),
            )
        item = result["result"]["items"][0]
        self.assertEqual(item["completed_at"], viewing["completed_at"])
        self.assertNotIn("notes", item)
        self.assertNotIn("source_id", item)

    async def test_group_purchase_editor_requires_and_rechecks_administrator(self):
        object.__setattr__(self.entry, "data", {"library_enabled": True})
        runtime = self.entry.runtime_data
        runtime.library = SimpleNamespace(source=SOURCE, async_stop=AsyncMock())
        reader = SimpleNamespace(id="reader", is_active=True, is_admin=False)
        message = {**self.scope, "title_id": title_id(SOURCE, "fixture-a")}
        with patch.object(
            runtime.repository, "async_group_purchase_edit", new_callable=AsyncMock
        ) as edit:
            denied = await self.call(
                "library/purchases/edit/get", user=reader, **message
            )
            self.assertEqual(denied["code"], "unauthorized")
            denied = await self.call(
                "library/purchases/edit/save",
                user=reader,
                **message,
                request_id=str(uuid4()),
                snapshot="a" * 64,
                data={},
            )
            self.assertEqual(denied["code"], "unauthorized")
            edit.assert_not_awaited()

        async def revoked(*_args):
            self.admin.is_admin = False
            return {"records": [{"order_id": "PRIVATE-FICTIONAL"}]}

        with patch.object(
            runtime.repository, "async_group_purchase_edit", side_effect=revoked
        ):
            result = await self.call("library/purchases/edit/get", **message)
        self.assertEqual(result["code"], "unauthorized")
        self.assertNotIn("PRIVATE-FICTIONAL", str(result))

    async def test_version_reads_share_access_and_hide_excluded_names(self):
        object.__setattr__(
            self.entry,
            "data",
            {"library_enabled": True, "library_excluded_collections": "Favorites"},
        )
        runtime = self.entry.runtime_data
        runtime.library = SimpleNamespace(source=SOURCE, async_stop=AsyncMock())
        await runtime.repository.async_ui_preferences_update(
            self.admin.id, True, str(uuid4()), 0, {"hidden_collections": ["Favorites"]}
        )
        await runtime.repository.async_library_catalog(
            ORIGIN,
            ROWS,
            {"Favorites": ["fixture-a"], "Played": ["fixture-a"], "Paused": []},
        )
        reader = SimpleNamespace(id="fictional-reader", is_active=True, is_admin=False)
        message = {**self.scope, "title_id": title_id(SOURCE, "fixture-a")}
        result = await self.call("library/versions", user=reader, **message)
        self.assertEqual(result["result"]["total"], 2)
        self.assertNotIn("group_purchase_details", result["result"])
        reader_list = await self.call(
            "library/list", user=reader, **self.scope, filters={"grouped": True}
        )
        self.assertTrue(reader_list["result"]["items"])
        self.assertTrue(
            all(
                isinstance(row["missing_metadata_artwork"], bool)
                for row in reader_list["result"]["items"]
            )
        )
        admin_result = await self.call("library/versions", user=self.admin, **message)
        self.assertIn("group_purchase_details", admin_result["result"])
        denied = await self.call(
            "library/list",
            user=reader,
            **self.scope,
            filters={"missing_purchase_information": True},
        )
        self.assertEqual(denied["code"], "unauthorized")
        denied = await self.call(
            "library/list",
            user=reader,
            **self.scope,
            filters={"system_filters": ["manual_viewing"]},
        )
        self.assertEqual(denied["code"], "unauthorized")
        self.assertNotIn("Favorites", str(result))
        reader.is_active = False
        with patch.object(
            runtime.repository, "async_library_versions", AsyncMock()
        ) as read:
            self.assertEqual(
                (await self.call("library/versions", user=reader, **message))["code"],
                "unauthorized",
            )
            read.assert_not_awaited()
        reader.is_active = True
        original = runtime.repository.async_library_versions

        async def opt_out(*args, **kwargs):
            result = await original(*args, **kwargs)
            object.__setattr__(self.entry, "data", {"library_enabled": False})
            return result

        with patch.object(runtime.repository, "async_library_versions", opt_out):
            result = await self.call("library/versions", user=reader, **message)
            self.assertEqual(result["code"], "library_disabled")
            self.assertNotIn("Voyage", str(result))
