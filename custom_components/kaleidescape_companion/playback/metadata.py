"""Worker-only Library display snapshots and exact playback identity resolution."""

import json
import re

from ..core.preferences import excluded
from ..library.browse import PUBLIC_FIELDS, PURCHASE_SQL, group_metadata
from ..library.config import excluded_collections


def metadata_text(value, limit=1024):
    """Bound a display snapshot in UTF-8 bytes without splitting a character."""
    return str(value).encode("utf-8", "replace")[:limit].decode("utf-8", "ignore")


def _movie_display(db, row, *, live=False):
    """Apply the Library's field preferences to one version's public movie facts."""
    data = json.loads(row["data"])
    shared = group_metadata(db, row["source_id"], [row["source_group"]]).get(
        row["source_group"], {}
    )
    data = {
        **shared,
        **{key: value for key, value in data.items() if value not in (None, "", [])},
    }
    from ..enrichment.selection import image
    from ..enrichment.store import effective

    enrichment = {**shared.get("_providers", {}), **json.loads(row["enrichment"])}
    data = json.loads(effective(data, enrichment, shared.get("_sources", {})))
    fields = {}
    for key in PUBLIC_FIELDS:
        value = data.get(key)
        if isinstance(value, list):
            value = [metadata_text(item, 100) for item in value[:20]]
        elif isinstance(value, str):
            value = metadata_text(value, 8192 if live and key == "synopsis" else 1024)
        fields[key] = value
    sources = shared.get("_sources", {})
    fields["artwork_key"] = image(row["artwork_key"], enrichment, sources)
    if live:
        from ..library.formats import values as format_values

        fields["formats"] = [
            metadata_text(item, 100)
            for item in format_values(row["data"], row["enrichment"])[:20]
        ]
        fields["backdrop_key"] = image(None, enrichment, sources, "backdrop")
        for key in ("artwork_key", "backdrop_key"):
            if not isinstance(fields[key], str) or not re.fullmatch(
                r"[a-f0-9]{64}", fields[key]
            ):
                fields[key] = None
    return fields


def snapshot(db, row):
    hidden = excluded_collections(excluded(db))
    purchased = db.execute(
        f"SELECT {PURCHASE_SQL} FROM library t WHERE t.id=?", (row["id"],)
    ).fetchone()[0]
    return {
        "title": row["title"],
        **_movie_display(db, row),
        "collection": [
            "Watched" if item[0].casefold() == "played" else metadata_text(item[0], 100)
            for item in db.execute(
                "SELECT collection FROM library_memberships WHERE title_id=? "
                "ORDER BY collection LIMIT 20",
                (row["id"],),
            )
            if item[0].casefold() not in hidden
        ],
        "purchase_date": purchased,
        "added_on": row["first_seen"],
    }


def library_row(db, viewing, source):
    """Resolve one version in the configured source, never by movie name.

    The saved playback/browser data uses 26-N.0-S_HEX and N-S_HEX for the
    same version. Translate only this recognized spelling; other opaque IDs
    retain exact matching. Keep the original playback identity in storage.
    """
    if not source:
        return None
    if viewing["library_title_id"]:
        return db.execute(
            "SELECT * FROM library WHERE source_id=? AND id=?",
            (source, viewing["library_title_id"]),
        ).fetchone()
    raw = viewing["raw_content_id"]
    if not raw:
        return None
    handles = [raw]
    match = re.fullmatch(r"26-([0-9]{1,3})\.0-(S_[0-9A-Fa-f]{8})", raw)
    if match:
        handles.append(f"{match[1]}-{match[2]}")
    placeholders = ",".join("?" for _ in handles)
    rows = db.execute(
        f"SELECT * FROM library WHERE source_id=? "
        f"AND source_handle IN ({placeholders}) LIMIT 2",
        (source, *handles),
    ).fetchall()
    return rows[0] if len(rows) == 1 else None


def missing_changes(db, viewing, source):
    """Fill absent snapshot values; keep existing metadata and exact links."""
    row = library_row(db, viewing, source)
    if row is None:
        return {}
    existing = json.loads(viewing["library_metadata"])
    fresh = snapshot(db, row)
    merged = {**fresh, **existing}
    for key, value in fresh.items():
        if merged.get(key) in (None, "", [], {}) and value not in (None, "", [], {}):
            merged[key] = value
    changes = {}
    if not viewing["library_title_id"]:
        changes["library_title_id"] = row["id"]
    if merged != existing:
        changes["library_metadata"] = json.dumps(merged, ensure_ascii=False)
    return changes


def now_playing_metadata(db, source, content_id):
    """Resolve exact playback identity to bounded public Library metadata."""
    row = library_row(
        db, {"library_title_id": None, "raw_content_id": content_id}, source
    )
    if row is None or not row["available"] or row["purchase_match_pending"]:
        return None
    return _movie_display(db, row, live=True)
