"""Validated invoice history owned by a Library entry, never a public projection."""

import hashlib
import json
import re
import time
from urllib.parse import urlsplit

from ..core.models import JournalError, invalid, text, timestamp
from . import purchase_evidence
from .importing import purchase_date

# Retain the adapter entry point used by offline import tools.
title_query = purchase_evidence.title_query

PURCHASE_COLUMNS = {
    "id",
    "title",
    "purchased_on",
    "purchase_price",
    "retail_price",
    "order_id",
    "href",
    "source_id",
    "source_group",
    "library_id",
}
INVOICE_FIELDS = (
    "title",
    "purchased_on",
    "purchase_price",
    "retail_price",
    "order_id",
    "href",
)
SUMMARY_FIELDS = ("purchase_price", "retail_price", "order_id", "href")
MAX_HISTORY = 1000


def missing_information(db, source):
    """Assess retained purchase evidence for groups with an available edition."""
    return {
        row[0]
        for row in db.execute(
            "SELECT t.source_group FROM library t "
            "LEFT JOIN purchase_records p ON p.library_id=t.id "
            "WHERE t.source_id=? AND t.purchase_match_pending=0 "
            "GROUP BY t.source_group "
            "HAVING max(t.available)=1 AND max(t.purchase_information_unavailable)=0 "
            "AND (max(coalesce(t.purchased_on,p.purchased_on) IS NOT NULL)=0 "
            "OR max(coalesce(t.purchase_price,p.purchase_price) IS NOT NULL)=0 "
            "OR max(coalesce(t.retail_price,p.retail_price) IS NOT NULL)=0)",
            (source,),
        )
    }


def totals(db, source):
    """Sum recorded invoices once, using integer cents and separate currencies."""
    deadline = time.monotonic() + 2
    currencies, invoices, orders = {}, set(), set()
    counts = dict.fromkeys(
        (
            "purchase_count",
            "missing_purchase_prices",
            "missing_retail_prices",
            "missing_order_ids",
            "unpaired_prices",
            "missing_price_entries",
            "currency_mismatch_entries",
            "duplicate_purchases",
        ),
        0,
    )
    for index, row in enumerate(
        db.execute(
            "SELECT json_object('id',p.id,'order_id',p.order_id,"
            "'purchase_price',p.purchase_price,'retail_price',p.retail_price) "
            "FROM purchase_records p JOIN library t ON t.id=p.library_id "
            "WHERE t.source_id=? AND t.purchase_match_pending=0 "
            "UNION ALL SELECT json_object('id',t.id,'order_id',NULL,"
            "'purchase_price',t.purchase_price,'retail_price',t.retail_price) "
            "FROM library t WHERE t.source_id=? AND t.purchase_match_pending=0 "
            "AND NOT EXISTS (SELECT 1 FROM purchase_records p WHERE p.library_id=t.id) "
            "AND t.purchase_price IS NOT NULL LIMIT 100001",
            (source, source),
        )
    ):
        if index == 100000 or time.monotonic() > deadline:
            raise JournalError(
                "purchase_totals_limit", "Purchase totals exceed the read budget"
            )
        invoice = json.loads(row[0])
        if invoice["id"] in invoices:
            counts["duplicate_purchases"] += 1
            continue
        invoices.add(invoice["id"])
        counts["purchase_count"] += 1
        if invoice.get("order_id"):
            orders.add(invoice["order_id"])
        else:
            counts["missing_order_ids"] += 1
        paid = price_cents(invoice.get("purchase_price"))
        retail = price_cents(invoice.get("retail_price"))
        for value, field, missing in (
            (paid, "library_cost", "missing_purchase_prices"),
            (retail, "retail_price", "missing_retail_prices"),
        ):
            if value is None:
                counts[missing] += 1
                continue
            currency, cents = value
            bucket = currencies.setdefault(
                currency, {"library_cost": None, "retail_price": None, "savings": None}
            )
            bucket[field] = (bucket[field] or 0) + cents
        if paid and retail and paid[0] == retail[0]:
            bucket = currencies[paid[0]]
            bucket["savings"] = (bucket["savings"] or 0) + retail[1] - paid[1]
        else:
            counts["unpaired_prices"] += 1
            if paid is None or retail is None:
                counts["missing_price_entries"] += 1
            else:
                counts["currency_mismatch_entries"] += 1
    revision = db.execute(
        "SELECT revision FROM library_sources WHERE id=?", (source,)
    ).fetchone()
    return {
        **counts,
        "unique_transactions": len(orders),
        "missing_information_titles": len(missing_information(db, source)),
        "revision": revision[0] if revision else 0,
        "currencies": [
            {
                "currency": currency,
                **{
                    key: money(currency, value) if value is not None else None
                    for key, value in values.items()
                },
            }
            for currency, values in sorted(currencies.items())
        ],
    }


def price_cents(value):
    value = price(value)
    if value is None:
        return None
    match = re.fullmatch(r"([^\d\s.,+-]{1,8})\s*([\d,]+)\.([0-9]{2})", value)
    return match[1], int(match[2].replace(",", "")) * 100 + int(match[3])


def money(currency, cents):
    amount = abs(cents)
    return f"{'-' if cents < 0 else ''}{currency}{amount // 100}.{amount % 100:02d}"


def price(value):
    if value is None:
        return None
    value = text(value, 64)
    if not re.fullmatch(
        r"[^\d\s.,+-]{1,8}\s*(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\.[0-9]{2}", value
    ):
        raise invalid("Expected a nonnegative currency price with two decimal places")
    return value


def store_href(value):
    """Validate passive metadata only; this URL is never used for networking."""
    if value is None:
        return None
    value = text(value, 2048)
    if any(ord(char) < 32 for char in value):
        raise invalid("Invalid movie-store link")
    try:
        url = urlsplit(value)
        if (
            url.scheme in {"http", "https"}
            and url.hostname
            and not (url.username or url.password)
        ):
            return value
        if (
            not url.scheme
            and not url.netloc
            and value.startswith(("/movie-store/", "movie-store/"))
        ):
            return value
    except ValueError:
        pass
    raise invalid("Expected an HTTP(S) or store-relative movie link")


def purchase_record(row):
    if not isinstance(row, dict):
        raise invalid("Expected a purchase record")
    record = {
        "title": text(row.get("title"), 500),
        "purchased_on": purchase_date(row["purchased_on"])
        if row.get("purchased_on") is not None
        else None,
        "purchase_price": price(row.get("purchase_price")),
        "retail_price": price(row.get("retail_price")),
        "order_id": None if row.get("order_id") is None else text(row["order_id"], 256),
        "href": store_href(row.get("href")),
    }
    identity = [record[key] for key in ("title", "purchased_on", "order_id", "href")]
    record["id"] = hashlib.sha256(
        json.dumps(identity, ensure_ascii=True).encode()
    ).hexdigest()
    if "id" in row and row["id"] != record["id"]:
        raise invalid("Purchase identity does not match its invoice fields")
    source, group = row.get("source_id"), row.get("source_group")
    if (source is None) != (group is None):
        raise invalid("A purchase Library link requires both source and group")
    if source is not None:
        if not re.fullmatch(r"[a-f0-9]{64}", text(source, 64)):
            raise invalid("Invalid purchase Library source")
        group = text(group, 256)
        if any(c.isspace() or ord(c) < 32 for c in group):
            raise invalid("Invalid purchase Library group")
    library_id = row.get("library_id")
    if library_id is not None and not re.fullmatch(
        r"[a-f0-9]{64}", text(library_id, 64)
    ):
        raise invalid("Invalid purchase Library entry")
    return {
        **record,
        "source_id": source,
        "source_group": group,
        "library_id": library_id,
    }


def history(value):
    """Bound and normalize embedded history; no device identity belongs in it."""
    if isinstance(value, str):
        value = json.loads(value)
    if not isinstance(value, list) or len(value) > MAX_HISTORY:
        raise invalid("A Library entry supports up to 1000 purchase records")
    records, seen = [], set()
    for item in value:
        record = purchase_record(item)
        if record["id"] in seen:
            raise invalid("Duplicate purchase identity in Library history")
        seen.add(record["id"])
        stored = {key: record[key] for key in ("id", *INVOICE_FIELDS)}
        if "imported_at" in item:
            stored["imported_at"] = timestamp(item["imported_at"])
        records.append(stored)
    if len(json.dumps(records, ensure_ascii=True).encode()) > 2 * 1024 * 1024:
        raise invalid("Purchase history exceeds 2 MiB for this Library entry")
    return sorted(
        records,
        key=lambda row: (
            row["purchased_on"] is None,
            row["purchased_on"] or "",
            row["id"],
        ),
    )


def embedded_history(row, decode):
    """Read either embedded invoices or compatible flat purchase columns."""
    value = row.get("purchase_history", [])
    records = history(decode(value) if isinstance(value, str) else value)
    flat = {
        "purchase_price": price(row.get("purchase_price")),
        "retail_price": price(row.get("retail_price")),
        "order_id": None if row.get("order_id") is None else text(row["order_id"], 256),
        "href": store_href(row.get("href")),
    }
    if records:
        expected = summary(records)
        if any(key in row and value != expected[key] for key, value in flat.items()):
            raise invalid("Library purchase summary differs from its invoice history")
    elif any(value is not None for value in flat.values()) and not (
        "purchase_history" in row
        and all(flat[key] is None for key in ("order_id", "href"))
    ):
        records = history(
            [
                {
                    "title": row.get("title"),
                    "purchased_on": row.get("purchased_on"),
                    **flat,
                }
            ]
        )
    return records


def summary(records):
    """Flat private columns summarize the earliest invoice; retain every order."""
    first = records[0] if records else {}
    return {key: first.get(key) for key in SUMMARY_FIELDS}


def history_for(db, title_id):
    return [
        {key: row[key] for key in ("id", *INVOICE_FIELDS, "imported_at")}
        for row in db.execute(
            "SELECT * FROM purchase_records WHERE library_id=? "
            "ORDER BY purchased_on IS NULL,purchased_on,id",
            (title_id,),
        )
    ]


def group_details(db, source, group):
    """Project group-owned purchase evidence without inferring an edition."""
    from ..core.maintenance import row_token

    invoices = db.execute(
        "SELECT p.* FROM library t JOIN purchase_records p ON p.library_id=t.id "
        "WHERE t.source_id=? AND t.source_group=? AND t.purchase_match_pending=0 "
        "ORDER BY p.purchased_on IS NULL,p.purchased_on,p.id LIMIT ?",
        (source, group, MAX_HISTORY + 1),
    ).fetchall()
    manual = db.execute(
        "SELECT t.id,t.purchased_on,t.purchase_price,t.retail_price,"
        "t.order_id,t.href,t.available,"
        "EXISTS(SELECT 1 FROM purchase_records p WHERE p.library_id=t.id) has_invoices "
        "FROM library t WHERE t.source_id=? AND t.source_group=? "
        "AND t.purchase_match_pending=0 AND (t.purchased_on IS NOT NULL OR "
        "t.purchase_price IS NOT NULL OR t.retail_price IS NOT NULL OR "
        "t.order_id IS NOT NULL OR t.href IS NOT NULL) "
        "ORDER BY t.purchased_on IS NULL,t.purchased_on,t.id LIMIT ?",
        (source, group, MAX_HISTORY + 1),
    ).fetchall()
    return {
        "unavailable": bool(
            db.execute(
                "SELECT EXISTS(SELECT 1 FROM library WHERE source_id=? "
                "AND source_group=? "
                "AND purchase_match_pending=0 AND purchase_information_unavailable=1)",
                (source, group),
            ).fetchone()[0]
        ),
        "records": [
            {**dict(row), "token": row_token(row)} for row in invoices[:MAX_HISTORY]
        ],
        "manual": [
            {
                "library_id": row["id"],
                "purchased_on": row["purchased_on"],
                "purchase_price": row["purchase_price"],
                "retail_price": row["retail_price"],
                "order_id": row["order_id"],
                "href": row["href"],
                "editable": bool(row["available"]),
                "date_only": bool(row["has_invoices"]),
            }
            for row in manual[:MAX_HISTORY]
        ],
        "truncated": len(invoices) > MAX_HISTORY or len(manual) > MAX_HISTORY,
    }


def index(db):
    if not db.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='purchase_records'"
    ).fetchone():
        result = {}
        for row in db.execute(
            "SELECT id,purchase_history,purchase_match_pending FROM library "
            "WHERE purchase_history!='[]'"
        ):
            for record in json.loads(row["purchase_history"]):
                result[record["id"]] = {
                    "record": record,
                    "owner": row["id"],
                    "pending": bool(row["purchase_match_pending"]),
                }
        return result
    return {
        row["id"]: {
            "record": {key: row[key] for key in ("id", *INVOICE_FIELDS, "imported_at")},
            "owner": row["library_id"],
            "pending": row["library_id"] is None,
        }
        for row in db.execute("SELECT * FROM purchase_records")
    }


def propose_link(
    db, record, old, matcher: purchase_evidence.PurchaseEvidence, *, automatic=False
):
    """Preserve stored identities; other names/years only suggest a reviewed owner."""
    kind = None
    if old and not old["pending"]:
        target = old["owner"]
        reason = "Existing Library entry preserved"
    else:
        target = record.get("library_id")
        reason = "Review exact Library entry"
        if target and not automatic:
            row = matcher.versions.get(target)
            if row is None or (
                record.get("source_id")
                and (record["source_id"], record["source_group"])
                != (row["source_id"], row["source_group"])
            ):
                return (
                    None,
                    "Saved Library version is unavailable or conflicts with its source",
                    None,
                )
            state = matcher.decisions.get(record["id"])
            if state and (
                state.deferred
                or (row["source_id"], row["source_group"]) in state.rejected
            ):
                return (
                    None,
                    "Previous administrator decision requires explicit selection",
                    None,
                )
        else:
            evidence = matcher.evaluate(record)
            if evidence.automatic or (
                not automatic and evidence.kind in {"title_only", "suggested"}
            ):
                target, reason, kind = evidence.target, evidence.detail, evidence.kind
            else:
                return None, evidence.detail, evidence.kind
    if not target:
        return None, "Choose a Library entry before importing this purchase", None
    row = db.execute(
        "SELECT title,json_extract(data,'$.year') year FROM library WHERE id=?",
        (target,),
    ).fetchone()
    return target, f"{reason} · {row['title']} · {row['year'] or 'year unknown'}", kind


def proposal(record, old, target):
    """Review one invoice. Apply re-reads the owner to combine selected invoices."""
    if target is None:
        return {}, [], "skip"
    previous = old["record"] if old else {}
    changes, conflicts = {}, []
    for key in INVOICE_FIELDS:
        value, before = record[key], previous.get(key)
        if before in (None, "") and value not in (None, ""):
            changes[key] = {"before": before, "after": value}
        elif value not in (None, "") and before != value:
            conflicts.append(key)
    if old and old["pending"]:
        changes["library_id"] = {"before": old["owner"], "after": target}
    return (
        changes,
        conflicts,
        "new" if old is None else "merge" if changes else "unchanged",
    )


def fill_missing_price(db, title_id, field, value):
    """Fill an absent price on the earliest invoice or the manual Library value."""
    if field not in {"purchase_price", "retail_price"} or value is None:
        return
    try:
        value = price(value)
    except JournalError:
        return
    invoice = db.execute(
        "SELECT id,purchase_price,retail_price FROM purchase_records "
        "WHERE library_id=? "
        "ORDER BY purchased_on IS NULL,purchased_on,id LIMIT 1",
        (title_id,),
    ).fetchone()
    if invoice:
        if invoice[field] is None:
            db.execute(
                f"UPDATE purchase_records SET {field}=? WHERE id=?",
                (value, invoice["id"]),
            )
    else:
        db.execute(
            f"UPDATE library SET {field}=? WHERE id=? AND {field} IS NULL",
            (value, title_id),
        )


def fill_retail_price(db, title_id, value):
    """Fill missing retail only; a public store price never changes what was paid."""
    fill_missing_price(db, title_id, "retail_price", value)


def merge_into(db, record, target, now, old_owner=None):
    """Link one ledger record to an existing scanned Library entry."""
    row = db.execute(
        "SELECT * FROM library WHERE id=? AND available=1 AND purchase_match_pending=0",
        (target,),
    ).fetchone()
    if row is None:
        raise invalid("Purchase requires an existing matched Library entry")
    previous = db.execute(
        "SELECT * FROM purchase_records WHERE id=?", (record["id"],)
    ).fetchone()
    if previous and previous["library_id"] not in (None, target):
        raise JournalError("conflict", "Purchase already belongs to another movie")
    existing = history_for(db, target)
    previous_date = existing[0]["purchased_on"] if existing else record["purchased_on"]
    values = {key: record[key] for key in INVOICE_FIELDS}
    if previous:
        for key in INVOICE_FIELDS:
            if previous[key] is not None:
                values[key] = previous[key]
    if not existing:
        for key in ("purchase_price", "retail_price"):
            if row[key] is not None:
                values[key] = row[key]
    db.execute(
        "INSERT INTO purchase_records (id,title,purchased_on,purchase_price,"
        "retail_price,order_id,href,imported_at,library_id,issue) "
        "VALUES (?,?,?,?,?,?,?,?,?,NULL) ON CONFLICT(id) DO UPDATE SET "
        "purchase_price=excluded.purchase_price,retail_price=excluded.retail_price,library_id=excluded.library_id,issue=NULL",
        (
            record["id"],
            *(values[key] for key in INVOICE_FIELDS),
            previous["imported_at"] if previous else now,
            target,
        ),
    )
    purchased_on = None if row["purchased_on"] == previous_date else row["purchased_on"]
    db.execute(
        "UPDATE library SET purchase_price=NULL,retail_price=NULL,"
        "order_id=NULL,href=NULL,"
        "purchased_on=?,purchase_imported_at=? WHERE id=?",
        (purchased_on, now, target),
    )
    return row["source_id"]
