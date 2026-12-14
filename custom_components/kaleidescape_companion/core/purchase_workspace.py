"""Revision-scoped read model for the private purchase reconciliation workspace."""

import json
import re
import time

from ..library.purchase_evidence import PurchaseEvidence, store_path
from .maintenance import row_token
from .models import JournalError, invalid
from .search import fold_search

PAGE_SIZE = 40
MAX_PURCHASES = 10000
TARGET_FIELDS = (
    "id,title,source_id,source_group,source_handle,available,"
    "json_extract(data,'$.year') year,json_extract(data,'$.edition') edition,"
    "json_extract(data,'$.directors') directors,"
    "cast(json_extract(data,'$.duration_seconds')/60 AS integer) runtime_minutes,"
    "companion_artwork(artwork_key,enrichment,'artwork') artwork_key"
)


def version(row):
    if row is None:
        return None
    result = dict(row)
    result["directors"] = json.loads(result["directors"] or "[]")
    return result


class PurchaseWorkspace:
    def __init__(self, db, revision):
        self.revision = revision
        self.rows = []
        deadline = time.monotonic() + 5
        invoices = db.execute(
            "SELECT p.*,l.title library_title,"
            "json_extract(l.data,'$.year') library_year "
            "FROM purchase_records p LEFT JOIN library l ON l.id=p.library_id "
            "ORDER BY p.purchased_on DESC,p.id LIMIT ?",
            (MAX_PURCHASES + 1,),
        ).fetchall()
        if len(invoices) > MAX_PURCHASES:
            raise invalid("Purchase validation is limited to 10000 invoices")
        if not invoices:
            return
        index = PurchaseEvidence(db, deadline)
        for row in invoices:
            record = dict(row)
            label, year = record.pop("library_title"), record.pop("library_year")
            evidence = index.evaluate(record)
            owner = record["library_id"]
            current = index.versions.get(owner)
            suggested = index.versions.get(evidence.target)
            decisions = index.decisions.get(record["id"])
            confirmed = bool(owner and decisions and decisions.approved == owner)
            reason = evidence.detail
            review = not evidence.automatic and evidence.kind != "no_match"
            if owner and evidence.kind == "ambiguous":
                reason = "Multiple movies match. Current association preserved."
            if owner:
                if current is None:
                    review, reason = True, "Current Library version is unavailable."
                elif confirmed and evidence.kind not in {
                    "conflict",
                    "year_unverified",
                    "conflicting_titles",
                    "conflicting_numbers",
                }:
                    review, reason = (
                        False,
                        "Administrator confirmed this Library version.",
                    )
                elif evidence.kind == "existing_group":
                    review = False
                elif not suggested or not evidence.automatic:
                    review = True
                if (
                    current
                    and evidence.year
                    and current["year"] not in (None, evidence.year)
                ):
                    review, reason = (
                        True,
                        "Current Library release year contradicts the receipt.",
                    )
                if current and suggested and evidence.automatic:
                    same_group = (current["source_id"], current["source_group"]) == (
                        suggested["source_id"],
                        suggested["source_group"],
                    )
                    other_edition = evidence.kind == "store" and all(
                        row["id"] != owner
                        for row in index.store_versions[store_path(record["href"])]
                    )
                    if not same_group or other_edition:
                        review, reason = (
                            True,
                            "Evidence points to a different scanned Library version.",
                        )
            if (
                not owner
                and suggested
                and index.price_conflict(record, evidence.target)
            ):
                review, reason = (
                    True,
                    "The receipt and the Library's manual prices differ.",
                )
            # A reviewed choice settles the association. Keep any contradictory
            # matching evidence visible in the inspector for that invoice.
            if confirmed and current is not None and review:
                review = False
                reason = f"Administrator confirmed this Library version. {reason}"
            if record["issue"] not in (None, "unmatched"):
                review, reason = True, "This invoice has a stored reconciliation issue."
            if decisions and decisions.deferred:
                review, reason = (
                    True,
                    "An administrator deferred this invoice for review.",
                )
            elif not owner and evidence.kind == "rejected":
                review = False
            origin = (
                "Administrator confirmed"
                if confirmed
                else "Provisional title match"
                if owner
                and decisions
                and decisions.automatic == owner
                and decisions.evidence == "title_only"
                else "Automatic match"
                if owner and decisions and decisions.automatic == owner
                else "Origin unknown"
                if owner
                else "Unlinked"
            )
            self.rows.append(
                {
                    "record": record,
                    "library_title": label,
                    "library_year": year,
                    "kind": evidence.kind,
                    "reason": reason,
                    "needs_review": review,
                    "release_year": evidence.year,
                    "alternatives": evidence.alternatives,
                    "suggested_id": evidence.target,
                    "origin": origin,
                    "search": fold_search(
                        " ".join(
                            str(v)
                            for v in (
                                record["title"],
                                label,
                                year,
                                evidence.year,
                                record["order_id"],
                                record["purchased_on"],
                            )
                            if v
                        )
                    ),
                }
            )

    def page(
        self,
        db,
        status,
        query,
        offset,
        purchase_id,
        library_id,
        limit=PAGE_SIZE,
        origin=None,
    ):
        if (
            status not in ("review", "unmatched", "linked")
            or origin
            not in (
                None,
                "Administrator confirmed",
                "Provisional title match",
                "Automatic match",
                "Origin unknown",
            )
            or type(limit) is not int
            or not 1 <= limit <= 500
            or type(offset) is not int
            or not 0 <= offset <= MAX_PURCHASES
        ):
            raise invalid("Invalid purchase queue selection")
        if not isinstance(query, str) or len(query) > 200:
            raise invalid("Purchase search is limited to 200 characters")
        for key in (purchase_id, library_id):
            if key is not None and (
                not isinstance(key, str) or not re.fullmatch(r"[a-f0-9]{64}", key)
            ):
                raise invalid("Invalid purchase queue identity")
        query = fold_search(query.strip())
        counts = {"review": 0, "linked": 0, "unmatched": 0}
        items, detail = [], None
        for row in self.rows:
            record = row["record"]
            if record["id"] == purchase_id:
                detail = self.detail(db, row)
            if query not in row["search"] or (
                library_id and record["library_id"] != library_id
            ):
                continue
            category = "linked" if record["library_id"] else "unmatched"
            if category == "unmatched" and row["needs_review"]:
                category = "review"
            matches_origin = not origin or row["origin"] == origin
            if category != "review" and (category != "linked" or matches_origin):
                counts[category] += 1
            counts["review"] += int(row["needs_review"])
            if (status == category and (status != "linked" or matches_origin)) or (
                status == "review" and row["needs_review"]
            ):
                if offset < counts[status] <= offset + limit:
                    items.append(
                        {
                            **{
                                k: record[k]
                                for k in (
                                    "id",
                                    "title",
                                    "purchased_on",
                                    "purchase_price",
                                )
                            },
                            **{
                                k: row[k]
                                for k in (
                                    "library_title",
                                    "library_year",
                                    "needs_review",
                                    "reason",
                                )
                            },
                        }
                    )
        return {
            "items": items,
            "detail": detail,
            "counts": counts,
            "revision": self.revision,
            "limit": limit,
            "offset": offset,
        }

    def detail(self, db, row):
        record = row["record"]

        def target(key):
            return (
                version(
                    db.execute(
                        f"SELECT {TARGET_FIELDS} FROM library WHERE id=?", (key,)
                    ).fetchone()
                )
                if key
                else None
            )

        events = db.execute(
            "SELECT request_id,actor_id,operation,occurred_at,reverses,"
            "json_extract(before_library,'$.title') previous,"
            "json_extract(after_library,'$.title') destination,"
            "json_extract(after_library,'$.association_review.kind') decision,"
            "json_extract(after_library,'$.association_review.evidence') evidence,"
            "json_extract(after_library,'$.association_review.title') reviewed_title "
            "FROM purchase_repair_events WHERE json_extract(after_record,'$.id')=? "
            "OR json_extract(before_record,'$.id')=? ORDER BY rowid DESC LIMIT 21",
            (record["id"], record["id"]),
        ).fetchall()
        return {
            **{
                k: row[k]
                for k in (
                    "record",
                    "kind",
                    "reason",
                    "origin",
                    "release_year",
                    "needs_review",
                )
            },
            "alternatives": [target(key) for key in row["alternatives"]],
            "current": target(record["library_id"]),
            "suggested": target(row["suggested_id"]),
            "token": row_token(record),
            "history": [dict(e) for e in events[:20]],
            "more_history": len(events) > 20,
        }


def targets(db, query, revision):
    if db.execute("SELECT revision FROM schema_metadata").fetchone()[0] != revision:
        raise JournalError("conflict", "Database changed; refresh the purchase")
    if not isinstance(query, str) or not 1 <= len(query.strip()) <= 200:
        raise invalid("Enter 1–200 characters of the Library movie title")
    rows = db.execute(
        f"SELECT {TARGET_FIELDS} FROM library WHERE available=1 "
        "AND purchase_match_pending=0 "
        "AND companion_matches(title_search,?,0) "
        "ORDER BY title_search,year,source_group,id LIMIT 21",
        (query.strip().casefold(),),
    ).fetchall()
    return {"items": [version(r) for r in rows[:20]], "more": len(rows) > 20}
