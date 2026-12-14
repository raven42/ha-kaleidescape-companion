"""Exercise reconciliation through the same worker contracts used by HA."""

import json
import unittest
from uuid import uuid4

import test_library as library
import test_repository as repository
from test_purchase_email import invoice, movie

from custom_components.kaleidescape_companion.core.repository import JournalRepository
from custom_components.kaleidescape_companion.library.store import title_id

TITLE = "The Glass Harbor"
OLD = {
    **library.ROWS[0],
    "title": TITLE,
    "year": 1988,
    "source_handle": "original",
    "source_group": "harbor-original",
    "duration_seconds": 5400,
}
NEW = {**OLD, "year": 2025, "source_handle": "remake", "source_group": "harbor-remake"}
OLD_ID = title_id(library.SOURCE, OLD["source_handle"])
NEW_ID = title_id(library.SOURCE, NEW["source_handle"])


class PurchaseWorkspaceTest(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = repository.RepositoryTest.asyncSetUp
    assert_error = repository.RepositoryTest.assert_error

    async def scan(self, *rows):
        await self.repository.async_library_catalog(library.ORIGIN, list(rows), {})

    async def detail(self, purchase):
        return await self.repository.async_purchase_queue(purchase_id=purchase)

    async def review(self, page, action, target=None):
        detail = page["detail"]
        return await self.repository.async_purchase_repair_preview(
            action,
            detail["record"]["id"],
            detail["token"],
            {"library_id": target} if target else {},
            "reviewer",
            page["revision"],
        )

    async def apply(self, plan, request=None):
        return await self.repository.async_purchase_repair_apply(
            request or str(uuid4()), plan["plan_id"], plan["revision"], "reviewer"
        )

    async def restart(self):
        await self.repository.async_close()
        self.repository = JournalRepository(self.path)
        await self.repository.async_open()
        self.addAsyncCleanup(self.repository.async_close)

    async def test_purchase_queue_page_size(self):
        await self.repository.async_purchase_email(
            invoice(movie("First"), movie("Second"))
        )
        queue = self.repository.async_purchase_queue
        first = await queue("unmatched", limit=1)
        second = await queue("unmatched", offset=1, limit=1, revision=first["revision"])
        self.assertEqual(first["limit"], 1)
        self.assertEqual(len(first["items"]), 1)
        self.assertEqual(len(second["items"]), 1)
        self.assertNotEqual(first["items"][0]["id"], second["items"][0]["id"])
        self.assertEqual(first["counts"]["unmatched"], 2)
        for limit in (0, 501, True):
            with self.assert_error("invalid_request"):
                await queue(limit=limit)

    async def test_later_remake_and_atomic_correction_of_a_legacy_link(self):
        await self.scan(OLD)
        await self.repository.async_purchase_email(invoice(movie(TITLE + " (2025)")))
        page = await self.repository.async_purchase_queue(status="review")
        purchase = page["items"][0]["id"]
        detail = (await self.detail(purchase))["detail"]
        self.assertEqual(detail["kind"], "year_unverified")
        invoice_data = detail["record"]

        # Reproduce a pre-review association with no audit provenance.
        def legacy():
            db = self.repository._db()
            with db:
                db.execute(
                    "UPDATE purchase_records SET library_id=?,issue=NULL WHERE id=?",
                    (OLD_ID, purchase),
                )
                db.execute("UPDATE schema_metadata SET revision=revision+1")

        await self.repository._call(legacy)
        await self.scan(OLD, NEW)
        page = await self.detail(purchase)
        self.assertEqual(page["counts"], {"linked": 1, "review": 1, "unmatched": 0})
        self.assertEqual(page["detail"]["current"]["id"], OLD_ID)
        self.assertEqual(page["detail"]["origin"], "Origin unknown")
        self.assertEqual(page["detail"]["suggested"]["id"], NEW_ID)
        self.assertEqual((await self.detail(purchase))["revision"], page["revision"])
        targets = await self.repository.async_purchase_targets(
            "Glass Harbor", page["revision"]
        )
        self.assertEqual({row["id"] for row in targets["items"]}, {NEW_ID, OLD_ID})
        self.assertEqual(targets["items"][0]["runtime_minutes"], 90)
        filtered = await self.repository.async_purchase_queue(
            "linked", "order-1", library_id=OLD_ID
        )
        self.assertEqual([i["id"] for i in filtered["items"]], [purchase])
        with self.assert_error("conflict"):
            await self.review(page, "associate", "a" * 64)
        plan = await self.review(page, "associate", NEW_ID)
        summaries = {item["id"]: item for item in plan["projections"]}
        self.assertEqual(summaries[OLD_ID]["after"]["invoices"], 0)
        self.assertEqual(summaries[NEW_ID]["after"]["purchase_price"], "$9.99")
        self.assertEqual(
            (await self.detail(purchase))["detail"]["current"]["id"], OLD_ID
        )
        request = str(uuid4())
        result = await self.apply(plan, request)
        self.assertEqual(await self.apply(plan, request), result)
        with self.assert_error("conflict"):
            await self.review(page, "unlink")
        page = await self.detail(purchase)
        self.assertEqual(page["detail"]["origin"], "Administrator confirmed")
        self.assertEqual(page["detail"]["current"]["id"], NEW_ID)
        self.assertEqual(page["counts"]["review"], 0)
        await self.apply(await self.review(page, "unlink"))
        await self.restart()
        await self.scan(OLD, NEW)
        self.assertEqual(
            await self.repository.async_purchase_auto_match(library.SOURCE),
            {"matched_count": 0},
        )
        page = await self.detail(purchase)
        self.assertEqual(page["detail"]["record"], invoice_data)
        self.assertEqual(page["detail"]["kind"], "rejected")
        self.assertEqual(page["detail"]["history"][0]["actor_id"], "reviewer")
        override = await self.review(page, "associate", NEW_ID)
        self.assertTrue(
            any("overrides an earlier rejection" in w for w in override["warnings"])
        )
        await self.apply(override)
        await self.restart()
        self.assertEqual(
            (await self.detail(purchase))["detail"]["origin"], "Administrator confirmed"
        )

    async def test_missing_version_year_is_not_a_group_year_conflict(self):
        await self.scan(OLD)
        await self.repository.async_purchase_email(invoice(movie(TITLE + " (1988)")))
        purchase = (await self.repository.async_purchase_queue("linked"))["items"][0][
            "id"
        ]
        sibling = {**OLD, "source_handle": "second-format"}
        await self.scan({**OLD, "year": None}, sibling)
        page = await self.detail(purchase)
        self.assertEqual(page["counts"]["review"], 0)
        self.assertEqual(page["detail"]["current"]["id"], OLD_ID)
        await self.scan({**OLD, "year": 2000}, sibling)
        self.assertEqual((await self.detail(purchase))["counts"]["review"], 1)

    async def test_existing_cut_link_survives_format_only_scan(self):
        cut = TITLE + " (Extended Cut)"
        await self.scan({**OLD, "title": cut})
        await self.repository.async_purchase_email(invoice(movie(cut)))
        purchase = (await self.repository.async_purchase_queue("linked"))["items"][0][
            "id"
        ]
        await self.scan(OLD)
        page = await self.detail(purchase)
        self.assertEqual(page["detail"]["kind"], "existing_group")
        self.assertEqual(page["counts"]["review"], 0)
        self.assertEqual(page["detail"]["current"]["id"], OLD_ID)
        await self.scan({**OLD, "title": TITLE + " (Theatrical Cut)"})
        self.assertEqual((await self.detail(purchase))["counts"]["review"], 1)

    async def test_confirmed_year_conflict_remains_visible_without_reopening(self):
        await self.scan(OLD)
        await self.repository.async_purchase_email(invoice(movie(TITLE + " (1988)")))
        purchase = (await self.repository.async_purchase_queue("linked"))["items"][0][
            "id"
        ]
        changed = {**OLD, "year": 2000}
        await self.scan(changed)
        page = await self.detail(purchase)
        self.assertTrue(page["detail"]["needs_review"])
        await self.apply(await self.review(page, "confirm"))
        await self.restart()
        await self.scan(changed)
        detail = (await self.detail(purchase))["detail"]
        self.assertFalse(detail["needs_review"])
        self.assertIn("contradicts", detail["reason"])
        self.assertEqual(detail["current"]["id"], OLD_ID)
        await self.apply(await self.review(await self.detail(purchase), "defer"))
        self.assertTrue((await self.detail(purchase))["detail"]["needs_review"])

    async def test_provisional_link_revalidated_by_group_without_duplicate_events(self):
        await self.scan(OLD)
        await self.repository.async_purchase_email(invoice(movie(TITLE)))
        page = await self.repository.async_purchase_queue("linked")
        purchase = page["items"][0]["id"]
        page = await self.detail(purchase)
        self.assertEqual(page["counts"]["review"], 0)
        self.assertEqual(page["detail"]["history"][0]["evidence"], "title_only")
        filtered = await self.repository.async_purchase_queue(
            "linked", origin="Provisional title match"
        )
        self.assertEqual([item["id"] for item in filtered["items"]], [purchase])
        record = page["detail"]["record"]
        sibling = {**OLD, "source_handle": "original-hd"}
        await self.scan(OLD, sibling)
        self.assertEqual((await self.detail(purchase))["counts"]["review"], 0)
        await self.scan(OLD, sibling, NEW)
        await self.scan(OLD, sibling, NEW)
        page = await self.detail(purchase)
        self.assertEqual(page["counts"]["review"], 1)
        self.assertEqual(page["detail"]["record"], record)
        candidates = page["detail"]["alternatives"]
        self.assertEqual({r["year"] for r in candidates}, {1988, 2025})
        self.assertEqual(len(candidates), 2)
        self.assertEqual(len(page["detail"]["history"]), 1)
        await self.apply(await self.review(page, "confirm"))
        await self.restart()
        await self.scan(OLD, NEW)
        self.assertEqual((await self.detail(purchase))["counts"]["review"], 0)

    async def test_scoped_rejection_reversal_and_defer(self):
        await self.scan(OLD, NEW)
        href = "/movie-store/movie/details/417"
        receipt = invoice(movie(TITLE, href=href))
        await self.repository.async_purchase_email(receipt)
        page = await self.repository.async_purchase_queue()
        purchase = page["items"][0]["id"]
        page = await self.detail(purchase)
        event = await self.apply(await self.review(page, "reject", OLD_ID))
        await self.scan(OLD)
        await self.restart()

        def bind():
            db = self.repository._db()
            with db:
                db.execute(
                    "UPDATE library SET enrichment=? WHERE id=?",
                    (
                        json.dumps(
                            {
                                "matches": {
                                    "kaleidescape": {"provider_id": "edition-9"}
                                },
                                "kaleidescape": {
                                    "provider_id": "edition-9",
                                    "url": "https://www.kaleidescape.com" + href,
                                },
                            }
                        ),
                        OLD_ID,
                    ),
                )
                db.execute("UPDATE schema_metadata SET revision=revision+1")

        await self.repository._call(bind)
        second = invoice(movie(TITLE, href="https://www.kaleidescape.com" + href))
        second.update(purchased_on="2021-06-02", order_id="ORDER-2")
        await self.repository.async_purchase_email(second)
        await self.repository.async_purchase_email(receipt)
        self.assertEqual(
            await self.repository.async_purchase_auto_match(library.SOURCE),
            {"matched_count": 0},
        )
        page = await self.detail(purchase)
        self.assertEqual(page["counts"], {"review": 0, "linked": 1, "unmatched": 1})
        self.assertEqual(page["detail"]["kind"], "rejected")
        events = await self.repository.async_inspect("purchase_repair_events")
        idx = next(
            i
            for i, row in enumerate(events["items"])
            if row["request_id"] == event["event_id"]
        )
        reverse = await self.repository.async_purchase_repair_preview(
            "reverse", event["event_id"], events["row_tokens"][idx], {}, "reviewer"
        )
        await self.apply(reverse)
        page = await self.detail(purchase)
        self.assertEqual(page["detail"]["kind"], "store")
        await self.apply(await self.review(page, "defer"))
        await self.restart()
        self.assertEqual(
            await self.repository.async_purchase_auto_match(library.SOURCE),
            {"matched_count": 0},
        )
        page = await self.detail(purchase)
        self.assertEqual(page["detail"]["kind"], "deferred")
        await self.apply(await self.review(page, "associate", OLD_ID))
        page = await self.detail(purchase)
        await self.apply(await self.review(page, "confirm"))
        self.assertEqual(
            (await self.detail(purchase))["detail"]["history"][0]["decision"], "confirm"
        )

    async def test_reversing_an_automatic_link_preserves_invoice_and_can_be_undone(
        self,
    ):
        await self.scan(OLD)
        await self.repository.async_purchase_email(invoice(movie(TITLE + " (1988)")))
        page = await self.repository.async_purchase_queue("linked")
        purchase = page["items"][0]["id"]
        detail = (await self.detail(purchase))["detail"]
        self.assertEqual(detail["origin"], "Automatic match")
        record = detail["record"]

        async def reverse(event_id):
            events = await self.repository.async_inspect("purchase_repair_events")
            idx = next(
                i
                for i, row in enumerate(events["items"])
                if row["request_id"] == event_id
            )
            return await self.apply(
                await self.repository.async_purchase_repair_preview(
                    "reverse", event_id, events["row_tokens"][idx], {}, "reviewer"
                )
            )

        reversal = await reverse(detail["history"][0]["request_id"])
        await self.restart()
        await self.scan(OLD)
        after = (await self.detail(purchase))["detail"]
        self.assertEqual(
            after["record"], {**record, "library_id": None, "issue": "unmatched"}
        )
        self.assertEqual(after["kind"], "rejected")
        await reverse(reversal["event_id"])
        restored = (await self.detail(purchase))["detail"]
        self.assertEqual(restored["record"], record)
        self.assertEqual(restored["origin"], "Automatic match")

    async def test_unmatched_invoice_replay_only_fills_missing_prices(self):
        data = invoice(movie(TITLE, purchase_price=None))
        await self.repository.async_purchase_email(data)
        data["purchases"][0]["purchase_price"] = "$9.99"
        result = await self.repository.async_purchase_email(data)
        self.assertEqual(result["updated_count"], 1)
        page = await self.repository.async_purchase_queue("unmatched")
        self.assertEqual(len(page["items"]), 1)
        self.assertEqual(page["items"][0]["purchase_price"], "$9.99")
        await self.repository.async_purchase_email(data)
        self.assertEqual(
            (await self.repository.async_purchase_queue())["revision"], page["revision"]
        )
        data["purchases"][0]["purchase_price"] = "$1.00"
        result = await self.repository.async_purchase_email(data)
        self.assertIn("conflict", {item["reason"] for item in result["issues"]})
        fresh = await self.repository.async_purchase_queue("unmatched")
        self.assertEqual(fresh["items"][0]["purchase_price"], "$9.99")
        self.assertEqual(fresh["revision"], page["revision"])

    async def test_conflicting_edition_year_and_untrusted_store_links_remain_pending(
        self,
    ):
        await self.scan(NEW)
        inputs = [
            (
                TITLE,
                "https://other.invalid/movie-store/movie/the-glass-harbor-2025",
                "title_only",
            ),
            (
                TITLE,
                "/movie-store/movie/the-glass-harbor-2025-directors-cut",
                "suggested",
            ),
            (TITLE + " (1988)", "/movie-store/movie/the-glass-harbor-2025", "conflict"),
            (
                TITLE + " II (2025)",
                "/movie-store/movie/the-glass-harbor-iii-2025",
                "conflict",
            ),
        ]
        for idx, (title, href, kind) in enumerate(inputs):
            data = invoice(movie(title, href=href))
            data.update(purchased_on=f"2025-01-0{idx + 1}", order_id=f"ORDER-{idx}")
            await self.repository.async_purchase_email(data)
            page = await self.repository.async_purchase_queue(
                "linked" if kind == "title_only" else "review", f"ORDER-{idx}"
            )
            self.assertEqual(len(page["items"]), 1)
            detail = (await self.detail(page["items"][0]["id"]))["detail"]
            self.assertEqual(detail["kind"], kind)
            self.assertEqual(detail["current"] is None, kind != "title_only")
        self.assertEqual(
            await self.repository.async_purchase_auto_match(library.SOURCE),
            {"matched_count": 0},
        )
