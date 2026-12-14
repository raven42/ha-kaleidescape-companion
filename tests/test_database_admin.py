"""Validated query and administrator mutation boundaries on real temporary SQLite."""

import json
import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import test_backend as backend
import test_library as library
from test_repository import viewing

from custom_components.kaleidescape_companion.core.database_schema import (
    TABLE_KEYS,
    references,
)


class TableDescriptionsTest(unittest.TestCase):
    def test_all_inspectable_tables_have_a_description(self):
        path = (
            Path(__file__).resolve().parents[1]
            / "frontend/src/ui/database-table-descriptions.json"
        )
        descriptions = json.loads(path.read_text())
        self.assertEqual(set(descriptions), set(TABLE_KEYS))
        self.assertTrue(
            all(
                isinstance(value, str) and value.strip()
                for value in descriptions.values()
            )
        )


class DatabaseStorageTest(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = library.LibraryStorageTest.asyncSetUp
    assert_error = library.LibraryStorageTest.assert_error

    async def seed(self):
        await self.repository.async_library_catalog(library.ORIGIN, library.ROWS, {})
        await self.repository.async_library_details(
            library.SOURCE,
            library.title_id(library.SOURCE, "fixture-a"),
            library.details(library.DETAIL),
        )

    async def page(self, table="viewings", **kwargs):
        return await self.repository.async_inspect(table, **kwargs)

    async def mutate(
        self,
        page,
        operation="edit",
        patch_data=None,
        index=0,
        request=None,
        actor="admin",
    ):
        row = page["items"][index]
        keys = {
            field["name"]: row[field["name"]]
            for field in page["schema"]
            if field["primary"]
        }
        data = {
            "table": page["table"],
            "operation": operation,
            "rows": [{"key": keys, "token": page["row_tokens"][index]}],
            "patch": patch_data or {},
            "expected_revision": page["dataset_revision"],
            "confirmation": "SAVE" if operation == "edit" else "DELETE",
        }
        return await self.repository.async_database_mutate(
            request or str(uuid4()), data, actor
        )

    async def test_queries_bind_values_cover_null_arrays_patterns_and_guide_errors(
        self,
    ):
        await self.seed()
        page = await self.page(
            "library", query="purchased_on IS NULL AND actors CONTAINS 'zoË'"
        )
        self.assertGreater(page["total"], 0)
        self.assertEqual(
            (await self.page("library", query="title LIKE '%100%'"))["total"], 1
        )
        self.assertGreater(
            (
                await self.page(
                    "library", query="NOT (year < 2000) AND artwork_key IS NULL"
                )
            )["total"],
            0,
        )
        self.assertEqual(
            (
                await self.page(
                    "library",
                    query="source_id = 'bad' OR title = ''' OR 1=1 --'",
                )
            )["total"],
            0,
        )
        for query in (
            "WHERE missing IS NULL",
            "title = NULL",
            "title = 'x'; DELETE FROM viewings",
            "title =",
            "actors CONTAINS 4",
            "year > 1e300",
            "WHERE lower(title) = 'x'",
            "data.secret IS NULL",
            "stored_secret IS NULL",
            "(" * 10 + "title = 'x'" + ")" * 10,
        ):
            with self.assert_error("query_syntax"):
                await self.page("library", query=query)
            with self.assert_error("query_syntax"):
                await self.repository.async_database_validate_query("library", query)
        self.assertIn("actors", {field["name"] for field in page["query_fields"]})
        self.assertNotIn("expression", json.dumps(page["query_fields"]))
        self.assertEqual((await self.page("library"))["total"], len(library.ROWS))

    async def test_sql_payloads_cannot_escape_database_search_values(self):
        payload = "Fictional ' OR 1=1 --"
        rows = [{**library.ROWS[0], "title": payload}, *library.ROWS[1:]]
        await self.repository.async_library_catalog(library.ORIGIN, rows, {})

        # A quoted SQL-looking title is legitimate data and matches only itself.
        query = "title = 'Fictional '' OR 1=1 --'"
        result = await self.page("library", query=query)
        self.assertEqual([row["title"] for row in result["items"]], [payload])
        for attack in (
            "title = 'Fictional ' OR 1=1 --",
            "title = 'x' UNION SELECT * FROM library",
            "title = 'x'; DELETE FROM library",
            "title = 'x' /* comment */ OR title LIKE '%'",
        ):
            with self.subTest(attack=attack):
                with self.assert_error("query_syntax"):
                    await self.page("library", query=attack)
                with self.assert_error("query_syntax"):
                    await self.repository.async_database_validate_query(
                        "library", attack
                    )
        self.assertEqual((await self.page("library"))["total"], len(rows))

    async def test_every_advertised_field_validates_and_stored_aliases_remain_read_only(
        self,
    ):
        await self.seed()
        for table in TABLE_KEYS:
            page = await self.page(table)
            for field in page["query_fields"]:
                query = f"{field['name']} IS NULL"
                with self.subTest(table=table, query=query):
                    self.assertEqual(
                        await self.repository.async_database_validate_query(
                            table, query
                        ),
                        {"valid": True},
                    )
                    await self.page(table, query=query)
        page = await self.page("library")
        aliases = {
            field["name"]
            for field in page["schema"]
            if field["name"].startswith("stored_")
        }
        self.assertEqual(
            aliases,
            {
                "stored_purchased_on",
                "stored_purchase_price",
                "stored_retail_price",
                "stored_order_id",
                "stored_href",
            },
        )
        for name in aliases:
            with self.subTest(alias=name):
                field = next(field for field in page["schema"] if field["name"] == name)
                self.assertFalse(field["editable"])
                ordered = await self.page("library", sort=name)
                self.assertEqual(ordered["total"], len(library.ROWS))
                with self.assert_error("invalid_request"):
                    await self.mutate(page, patch_data={name: None})

    async def test_library_queries_and_sorts_match_visible_invoice_projection(self):
        await self.seed()
        page = await self.page("library", limit=100)
        ids = sorted(row["id"] for row in page["items"])

        def seed_invoices():
            with self.repository._db() as db:
                db.execute(
                    "UPDATE library SET purchase_price='$88.88', "
                    "retail_price='$44.44', "
                    "order_id='manual-order', "
                    "href='https://store.kaleidescape.com/movie/1' "
                    "WHERE id=?",
                    (ids[0],),
                )
                db.executemany(
                    "INSERT INTO purchase_records "
                    "(id,title,purchased_on,purchase_price,retail_price,order_id,"
                    "href,imported_at,library_id) "
                    "VALUES (?,?,?,?,?,?,?,?,?)",
                    [
                        (
                            "a",
                            "Fictional",
                            "2020-01-02",
                            "$9.99",
                            None,
                            "order-a",
                            None,
                            "2020-01-02",
                            ids[0],
                        ),
                        (
                            "b",
                            "Fictional",
                            "2021-01-02",
                            "$1.00",
                            "$12.00",
                            "order-b",
                            None,
                            "2021-01-02",
                            ids[0],
                        ),
                        (
                            "c",
                            "Fictional",
                            "2019-01-02",
                            None,
                            "$20.00",
                            "order-c",
                            None,
                            "2019-01-02",
                            ids[1],
                        ),
                    ],
                )

        await self.repository._call(seed_invoices)
        for query, expected in (
            ("purchase_price = '$9.99'", {ids[0]}),
            ("purchase_price = '$88.88'", set()),
            ("stored_purchase_price = '$88.88'", {ids[0]}),
            ("stored_purchased_on IS NULL", set(ids)),
            ("stored_retail_price = '$44.44'", {ids[0]}),
            ("stored_order_id = 'manual-order'", {ids[0]}),
            ("order_id = 'manual-order'", set()),
            ("stored_href IS NOT NULL", {ids[0]}),
            ("href IS NOT NULL", set()),
            ("purchase_price IS NULL", {ids[1], ids[2]}),
            ("retail_price IS NULL", {ids[0], ids[2]}),
            ("purchased_on = '2020-01-02'", {ids[0]}),
            ("order_id = 'order-a'", {ids[0]}),
        ):
            with self.subTest(query=query):
                self.assertEqual(
                    await self.repository.async_database_validate_query(
                        "library", query
                    ),
                    {"valid": True},
                )
                result = await self.page("library", query=query)
                self.assertEqual({row["id"] for row in result["items"]}, expected)
        ordered = await self.page("library", sort="purchase_price", limit=1)
        seen = []
        while True:
            seen.extend(ordered["items"])
            if not ordered["has_more"]:
                break
            ordered = await self.repository.async_inspect(
                "library",
                offset=ordered["offset"] + 1,
                revision=ordered["revision"],
                limit=1,
                sort="purchase_price",
            )
        self.assertEqual([row["id"] for row in seen], [ids[1], ids[2], ids[0]])
        self.assertEqual([row["purchase_price"] for row in seen], [None, None, "$9.99"])
        page = await self.page("library", query="purchase_price = '$9.99'")
        self.assertEqual(page["items"][0]["stored_purchase_price"], "$88.88")
        await self.mutate(page, patch_data={"title": "Corrected fictional title"})
        self.assertEqual(
            (await self.page("library", query="purchase_price = '$9.99'"))["items"][0][
                "title"
            ],
            "Corrected fictional title",
        )

    async def test_viewing_edit_delete_exact_retry_audit_and_stale_snapshot(self):
        original = await self.repository.async_create(str(uuid4()), viewing())
        page = await self.page()
        request = str(uuid4())
        result = await self.mutate(
            page,
            patch_data={"notes": "Manual administrator correction"},
            request=request,
        )
        self.assertEqual(
            await self.mutate(
                page,
                patch_data={"notes": "Manual administrator correction"},
                request=request,
            ),
            result,
        )
        with self.assert_error("conflict"):
            await self.mutate(page, patch_data={"notes": "Different"})
        row = await self.repository.async_get(original["viewing"]["id"])
        self.assertEqual(row["notes"], "Manual administrator correction")
        with self.assert_error("invalid_request"):
            await self.mutate(await self.page(), patch_data={"id": str(uuid4())})
        page = await self.page()
        request = str(uuid4())
        deleted = await self.mutate(page, "delete", request=request)
        self.assertEqual(deleted["deleted_count"], 1)
        self.assertEqual(await self.mutate(page, "delete", request=request), deleted)
        with self.assert_error("not_found"):
            await self.repository.async_get(row["id"])
        audit = await self.page("database_audit")
        self.assertEqual(audit["total"], 2)
        self.assertNotIn("Manual administrator correction", json.dumps(audit))
        self.assertNotIn(row["id"], json.dumps(audit))

    async def test_library_edit_validation_and_metadata_delete_references(self):
        await self.repository.async_library_catalog(
            library.ORIGIN,
            library.ROWS,
            {"Favorites": [library.ROWS[0]["source_handle"]]},
        )
        page = await self.page("library")
        await self.mutate(
            page,
            patch_data={
                "purchased_on": "2020-01-02",
                "data": json.dumps(
                    {"actors": ["A New Actor"], "year": 2024, "rating": "PG-13"}
                ),
            },
        )
        row = (await self.page("library", query="purchased_on IS NOT NULL"))["items"][0]
        self.assertEqual(json.loads(row["data"])["actors"], ["A New Actor"])
        with self.assert_error("invalid_request"):
            await self.mutate(
                await self.page("library"),
                patch_data={"data": '{"actors": "bad"}'},
            )
        memberships = await self.page("library_memberships")
        self.assertFalse(memberships["deletable"])
        self.assertEqual(memberships["total"], 1)
        with self.assert_error("invalid_request"):
            await self.mutate(memberships, "delete")
        with self.assert_error("conflict"):
            await self.mutate(await self.page("library_collections"), "delete")
        self.assertEqual((await self.page("library_memberships"))["total"], 1)
        source_page = await self.page("library_sources")
        with self.assert_error("conflict"):
            await self.mutate(source_page, "delete")
        self.assertEqual((await self.page("library"))["total"], len(library.ROWS))

    async def test_collection_sync_can_replace_memberships_and_remove_empty_collection(
        self,
    ):
        await self.repository.async_library_catalog(
            library.ORIGIN,
            library.ROWS,
            {"Favorites": [library.ROWS[0]["source_handle"]]},
        )
        await self.repository.async_library_catalog(
            library.ORIGIN, library.ROWS, {"Favorites": []}
        )
        self.assertEqual((await self.page("library_memberships"))["total"], 0)
        deleted = await self.mutate(await self.page("library_collections"), "delete")
        self.assertEqual(deleted["deleted_count"], 1)

    async def test_outgoing_reference_keys_match_target_primary_keys(self):
        def check():
            db = self.repository._db()
            for table in TABLE_KEYS:
                for reference in references(db, table):
                    self.assertEqual(
                        list(reference["key"]),
                        TABLE_KEYS[reference["table"]].split(","),
                        f"{table} references {reference['table']} "
                        "through a non-primary key",
                    )

        await self.repository._call(check)

    async def test_incoming_references_cover_individual_rows_composites_and_limits(
        self,
    ):
        handles = [library.ROWS[0]["source_handle"], library.ROWS[1]["source_handle"]]
        await self.repository.async_library_catalog(
            library.ORIGIN, library.ROWS, {"Favorites": handles}
        )
        title = library.title_id(library.SOURCE, handles[0])
        await self.repository.async_library_details(
            library.SOURCE, title, library.details(library.DETAIL)
        )
        for _ in range(11):
            await self.repository.async_create_from_library(
                str(uuid4()),
                library.SOURCE,
                {"library_title_id": title, "started_at": "2025-01-02T12:00:00Z"},
                actor_id="admin",
            )
        page = await self.page("library", query=f"id = '{title}'")
        result = await self.repository.async_database_referenced_by(
            "library", {"id": title}, page["row_tokens"][0], page["revision"]
        )
        groups = {group["table"]: group for group in result["groups"]}
        self.assertEqual(groups["viewings"]["key"], {"library_title_id": "id"})
        self.assertEqual(len(groups["viewings"]["items"]), 10)
        self.assertEqual(groups["viewings"]["labels"], [library.ROWS[0]["title"]] * 10)
        self.assertTrue(groups["viewings"]["more"])
        self.assertEqual(
            groups["library_memberships"]["items"],
            [{"title_id": title, "collection": "Favorites"}],
        )
        collections = await self.page("library_collections")
        row = collections["items"][0]
        result = await self.repository.async_database_referenced_by(
            "library_collections",
            {"source_id": row["source_id"], "name": row["name"]},
            collections["row_tokens"][0],
            collections["revision"],
        )
        membership = next(
            group
            for group in result["groups"]
            if group["table"] == "library_memberships"
        )
        self.assertEqual(
            membership["key"], {"source_id": "source_id", "collection": "name"}
        )
        self.assertEqual(len(membership["items"]), 2)
        self.assertFalse(membership["more"])

    async def test_incoming_references_reject_invalid_or_stale_selection(self):
        await self.seed()
        page = await self.page("library")
        key = {"id": page["items"][0]["id"]}
        for table, candidate, token, revision, code in (
            ("library", key, "bad", page["revision"], "refresh_required"),
            (
                "library",
                key,
                page["row_tokens"][0],
                page["revision"] + 1,
                "refresh_required",
            ),
            (
                "library; DROP TABLE library",
                key,
                page["row_tokens"][0],
                page["revision"],
                "invalid_request",
            ),
            (
                "library",
                {"id": ["bad"]},
                page["row_tokens"][0],
                page["revision"],
                "invalid_request",
            ),
        ):
            with self.subTest(table=table, key=candidate), self.assert_error(code):
                await self.repository.async_database_referenced_by(
                    table, candidate, token, revision
                )

    async def test_library_entries_cannot_be_deleted_directly_or_through_source(self):
        await self.seed()
        page = await self.page("library")
        self.assertFalse(page["deletable"])
        before = page["total"]
        with self.assert_error("invalid_request"):
            await self.mutate(page, "delete")
        source = await self.page("library_sources")
        with self.assert_error("conflict"):
            await self.mutate(source, "delete")
        self.assertEqual((await self.page("library"))["total"], before)
        edited = await self.mutate(
            await self.page("library"), patch_data={"title": "Corrected title"}
        )
        self.assertEqual(edited["updated_count"], 1)
        self.assertTrue(
            any(
                row["title"] == "Corrected title"
                for row in (await self.page("library"))["items"]
            )
        )

    async def test_protected_system_rows_backup_and_transaction_rollback(self):
        await self.repository.async_create(str(uuid4()), viewing())
        for table in ("schema_metadata", "requests", "manual_audit"):
            with self.assert_error("invalid_request"):
                await self.mutate(await self.page(table), "delete")
        page = await self.page()
        await self.repository.async_pause()
        with self.assert_error("backup_in_progress"):
            await self.mutate(page, "delete")
        await self.repository.async_resume()
        with closing(sqlite3.connect(self.path)) as db:
            db.execute(
                "CREATE TRIGGER reject_admin BEFORE INSERT ON database_audit "
                "BEGIN SELECT RAISE(ABORT,'test'); END"
            )
        with self.assert_error("storage_error"):
            await self.mutate(page, "delete")
        self.assertEqual((await self.page())["total"], 1)
        self.assertEqual((await self.page("database_audit"))["total"], 0)

    async def test_fit_page_accepts_bounded_dynamic_sizes(self):
        await self.seed()
        for limit in (1, 7, 499, 500):
            page = await self.page("library", limit=limit)
            self.assertEqual(page["limit"], limit)
            self.assertLessEqual(len(page["items"]), limit)
        for limit in (0, 501, True, "fit"):
            with self.assert_error("invalid_request"):
                await self.page(limit=limit)
        value = await self.repository.async_ui_preferences(
            "fit-reader", area="database"
        )
        self.assertEqual(value["values"]["limit"], "fit")

    async def test_personal_database_preferences_and_settings_deletion_revision(self):
        await self.repository.async_ui_preferences_update(
            "a",
            False,
            str(uuid4()),
            0,
            {
                "limit": 100,
                "show_system": True,
                "sorts": {"viewings": {"sort": "title", "descending": True}},
            },
            "database",
        )
        own = await self.repository.async_ui_preferences("a", area="database")
        self.assertEqual(own["values"]["limit"], 100)
        self.assertEqual(
            (await self.repository.async_ui_preferences("b", area="database"))[
                "values"
            ]["limit"],
            "fit",
        )
        self.assertEqual((await self.repository.async_info())["revision"], 0)
        page = await self.page("settings")
        await self.mutate(page, "delete")
        self.assertGreater((await self.page("settings"))["revision"], page["revision"])
        self.assertEqual(
            (await self.repository.async_ui_preferences("a", area="database"))[
                "values"
            ]["limit"],
            "fit",
        )

    async def test_search_matches_partial_people_in_the_current_source(
        self,
    ):
        await self.seed()
        for query in ("zoË", "DIRECT", "100%_"):
            result = await self.repository.async_library_list(
                library.SOURCE, {"query": query, "grouped": True}
            )
            self.assertGreater(result["total"], 0)
        suggestions = await self.repository.async_library_suggest(
            library.SOURCE, "actor", "zoË"
        )
        self.assertIn("Zoë Example", suggestions["items"])
        with self.assert_error("invalid_request"):
            await self.repository.async_library_suggest(library.SOURCE, "sql", "")

    async def test_closed_session_start_position_can_be_corrected_and_cleared(self):
        from custom_components.kaleidescape_companion.playback.tracker import Session

        start = "2026-10-23T15:00:00+00:00"
        session = Session(
            id=str(uuid4()),
            player_id="fixture-player",
            raw_content_id="fictional",
            title="Fictional Film",
            duration_seconds=7200,
            started_at=start,
            last_observed_at="2026-10-23T15:20:00+00:00",
            boot_id="fixture",
            watched_seconds=1200,
            closed_at="2026-10-23T15:20:00+00:00",
            end_reason="stopped",
            revision=1,
        )
        await self.repository.async_save_session(session.snapshot(), 300, 1)
        page = await self.page("sessions")
        field = next(
            item for item in page["schema"] if item["name"] == "start_position_seconds"
        )
        self.assertTrue(field["editable"])
        self.assertTrue(field["nullable"])
        self.assertEqual(field["type"], "number")
        for value in (-1, True, "invalid", float("inf")):
            with self.subTest(value=value), self.assert_error("invalid_request"):
                await self.mutate(page, patch_data={"start_position_seconds": value})
        await self.mutate(page, patch_data={"start_position_seconds": 1800.5})
        current = await self.page("sessions")
        self.assertEqual(current["items"][0]["start_position_seconds"], 1800.5)
        self.assertEqual(current["items"][0]["revision"], 2)
        with self.assert_error("conflict"):
            await self.mutate(page, patch_data={"start_position_seconds": 42})
        calendar = await self.repository.async_calendar_month(
            "2026-10-01T00:00:00Z", "2026-11-01T00:00:00Z"
        )
        self.assertEqual(
            calendar["items"][0]["sessions"][0]["start_position_seconds"], 1800.5
        )
        await self.mutate(current, patch_data={"start_position_seconds": None})
        self.assertIsNone(
            (await self.page("sessions"))["items"][0]["start_position_seconds"]
        )

    async def test_open_playback_protection_and_artwork_cleanup(self):
        created = await self.repository.async_create(str(uuid4()), viewing())
        row = created["viewing"]
        session = {
            "id": str(uuid4()),
            "viewing_id": row["id"],
            "player_id": "fixture-player",
            "raw_content_id": "fixture-content",
            "title": "Fixture",
            "duration_seconds": 3600,
            "started_at": row["started_at"],
            "last_observed_at": row["started_at"],
            "boot_id": "fixture-boot",
            "watched_seconds": 10,
            "credits_seen": 0,
            "credits_confirmed": 0,
            "credits_at": None,
            "credits_watched_seconds": 0,
            "closed_at": None,
            "end_reason": None,
            "revision": 1,
            "gap_count": 0,
        }
        with closing(sqlite3.connect(self.path)) as db:
            db.execute(
                "INSERT INTO sessions ("
                + ",".join(session)
                + ") VALUES ("
                + ",".join("?" for _ in session)
                + ")",
                tuple(session.values()),
            )
            db.commit()
        with self.assert_error("busy"):
            await self.mutate(await self.page(), "delete")
        with self.assert_error("busy"):
            await self.mutate(
                await self.page("sessions"), patch_data={"watched_seconds": 5}
            )
        with self.assert_error("busy"):
            await self.mutate(
                await self.page("sessions"), patch_data={"start_position_seconds": 42}
            )
        await self.seed()
        image = b"\x89PNG\r\n\x1a\n" + b"q" * 12
        await self.repository.async_library_artwork_save(
            library.SOURCE,
            library.title_id(library.SOURCE, "fixture-a"),
            image,
            "image/png",
            32 * 1024 * 1024,
        )
        page = await self.page("library_artwork")
        key = page["items"][0]["cache_key"]
        await self.mutate(page, "delete")
        self.assertEqual((await self.page("library_artwork"))["total"], 0)
        with self.assert_error("not_found"):
            await self.repository.async_library_artwork(library.SOURCE, key)
        self.assertFalse((self.path.parent / "artwork" / (key + ".img")).exists())

    async def test_retry_during_backup_and_actor_binding(self):
        await self.repository.async_create(str(uuid4()), viewing())
        page = await self.page()
        request = str(uuid4())
        result = await self.mutate(
            page, patch_data={"notes": "Confirmed"}, request=request
        )
        await self.repository.async_pause()
        self.assertEqual(
            await self.mutate(page, patch_data={"notes": "Confirmed"}, request=request),
            result,
        )
        with self.assert_error("conflict"):
            await self.mutate(
                page, patch_data={"notes": "Confirmed"}, request=request, actor="other"
            )
        await self.repository.async_resume()


class DatabaseApiTest(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = backend.BackendTest.asyncSetUp
    call = backend.BackendTest.call

    async def test_new_routes_admin_scope_and_revocation(self):
        reader = SimpleNamespace(id="reader", is_active=True, is_admin=False)
        for op, data in (
            ("database/validate_query", {"table": "viewings", "query": "id IS NULL"}),
            ("database/mutate", {"request_id": str(uuid4()), "data": {}}),
        ):
            self.assertEqual(
                (await self.call(op, user=reader, **self.scope, **data))["code"],
                "unauthorized",
            )
        self.assertEqual(
            (
                await self.call(
                    "database/validate_query",
                    **self.scope,
                    table="viewings",
                    query="status = 'partial'",
                )
            )["result"],
            {"valid": True},
        )
        self.assertEqual(
            (
                await self.call(
                    "database/validate_query",
                    **self.scope,
                    table="viewings",
                    query="unknown IS NULL",
                )
            )["code"],
            "query_syntax",
        )
        original = self.entry.runtime_data.repository.async_database_validate_query

        async def revoke(*args):
            result = await original(*args)
            self.admin.is_active = False
            return result

        with patch.object(
            self.entry.runtime_data.repository, "async_database_validate_query", revoke
        ):
            self.assertEqual(
                (
                    await self.call(
                        "database/validate_query",
                        **self.scope,
                        table="viewings",
                        query="",
                    )
                )["code"],
                "unauthorized",
            )
