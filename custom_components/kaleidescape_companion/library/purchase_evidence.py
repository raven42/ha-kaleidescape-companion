"""Local evidence for invoice relationships. Suggestions and approval are distinct."""

import re
import time
from collections import defaultdict
from dataclasses import dataclass, field
from urllib.parse import urlsplit

from ..core.models import invalid
from ..scrapers.models import ProviderError
from ..scrapers.providers.store import movie_path
from .title_matching import (
    EDITION,
    MAX_MATCH_VERSIONS,
    TitleMatcher,
    TitleQuery,
    aliases,
    numbers,
    store_title,
    title_key,
)

YEAR_SUFFIX = re.compile(r"^(.*?)\s+\(((?:18|19|20|21)\d{2})\)$")
MAX_EVENTS = 40000


def store_path(value):
    if not isinstance(value, str) or any(
        char.isspace() or ord(char) < 32 for char in value
    ):
        return None
    if value.startswith("movie-store/movie/"):
        value = "/" + value
    try:
        parsed = urlsplit(value)
        if parsed.scheme and not parsed.netloc:
            return None
        return movie_path(value)
    except ProviderError, ValueError:
        return None


def compatible_title(receipt, scanned):
    """Allow browsing-title aliases without dropping an edition or sequel identity."""
    if title_key(receipt) == title_key(scanned):
        return True
    if numbers(receipt) != numbers(scanned):
        return False
    receipt_edition = EDITION.search(receipt)
    scanned_edition = EDITION.search(scanned)
    return title_key(receipt_edition[0] if receipt_edition else "") == title_key(
        scanned_edition[0] if scanned_edition else ""
    ) and bool(aliases(receipt) & aliases(scanned))


def title_query(record):
    alternate, year = store_title(store_path(record.get("href")))
    suffix = YEAR_SUFFIX.fullmatch(record["title"].strip())
    return TitleQuery(
        suffix[1] if suffix else record["title"],
        alternate,
        year or (int(suffix[2]) if suffix else None),
        record.get("source_id"),
        record.get("source_group"),
    )


@dataclass
class Decisions:
    approved: str | None = None
    rejected: set = field(default_factory=set)
    deferred: bool = False
    automatic: str | None = None
    evidence: str | None = None


def review_decisions(db, deadline):
    """Fold active repair evidence in commit order, honoring reversals of reversals."""
    events = db.execute(
        "SELECT request_id,reverses,"
        "json_extract(before_record,'$.id') old_id,"
        "json_extract(after_record,'$.id') new_id,"
        "json_extract(before_library,'$.id') old_target,"
        "json_extract(after_library,'$.id') new_target,"
        "json_extract(before_library,'$.source_id') old_source,"
        "json_extract(before_library,'$.source_group') old_group,"
        "json_extract(after_library,'$.source_id') new_source,"
        "json_extract(after_library,'$.source_group') new_group,"
        "json_extract(after_library,'$.association_review.kind') kind,"
        "json_extract(after_library,'$.association_review.evidence') evidence,"
        "json_extract(after_library,'$.association_review.source_id') reviewed_source,"
        "json_extract(after_library,'$.association_review.source_group') review_group "
        "FROM purchase_repair_events ORDER BY rowid DESC LIMIT ?",
        (MAX_EVENTS + 1,),
    ).fetchall()
    if len(events) > MAX_EVENTS:
        raise invalid("Purchase review history exceeds its matching limit")
    active, cancelled = [], set()
    for event in events:
        if event["request_id"] in cancelled:
            continue
        if event["reverses"]:
            cancelled.add(event["reverses"])
        active.append(event)
    by_invoice = {}
    for event in reversed(active):
        if time.monotonic() > deadline:
            raise invalid("Purchase decision lookup exceeded its time budget")
        old, new = event["old_id"], event["new_id"]
        previous = (event["old_source"], event["old_group"])
        destination = (event["new_source"], event["new_group"])
        if event["reverses"]:
            # Withdrawing an accepted owner is a reviewed rejection. The
            # original decision was already cancelled in the backward pass.
            if new and event["old_target"] and previous != destination:
                by_invoice.setdefault(new, Decisions()).rejected.add(previous)
            continue
        if not new:
            by_invoice.pop(old, None)
            continue
        state = by_invoice.setdefault(old or new, Decisions())
        if old and old != new:
            by_invoice[new] = by_invoice.pop(old)
        moved = event["old_target"] != event["new_target"]
        if moved:
            state.automatic = None
            state.approved = None
            state.deferred = False
            if event["old_target"] and previous != destination:
                state.rejected.add(previous)
        if event["kind"] == "automatic":
            state.automatic = event["new_target"]
            state.evidence = event["evidence"]
        elif event["kind"] == "reject":
            state.rejected.add((event["reviewed_source"], event["review_group"]))
        elif event["kind"] == "defer":
            state.deferred = True
        elif (moved or event["kind"] == "confirm") and event["new_target"]:
            state.approved = event["new_target"]
            state.rejected.discard(destination)
            state.deferred = False
    return by_invoice


@dataclass(frozen=True)
class Evidence:
    kind: str
    detail: str
    target: str | None = None
    year: int | None = None

    alternatives: tuple[str, ...] = ()

    @property
    def automatic(self):
        return self.kind in {"store", "title_year", "title_only"}


class PurchaseEvidence:
    """Index scanned titles and locally bound Store references once per review."""

    def __init__(self, db, deadline):
        preferred_ids = (
            row[0]
            for row in db.execute(
                "SELECT id FROM library WHERE available=1 AND purchase_match_pending=0 "
                "AND (purchase_price IS NOT NULL OR retail_price IS NOT NULL OR EXISTS "
                "(SELECT 1 FROM purchase_records WHERE library_id=library.id)) LIMIT ?",
                (MAX_MATCH_VERSIONS + 1,),
            )
        )

        self.decisions = review_decisions(db, deadline)
        self.matcher = TitleMatcher(db, deadline, preferred_ids=preferred_ids)
        self.versions = {}
        self.store_groups = defaultdict(set)
        self.group_paths = defaultdict(set)
        self.store_versions = defaultdict(list)
        self.group_versions = defaultdict(list)
        for row in db.execute(
            "SELECT id,source_id,source_group,title,purchase_price,retail_price,"
            "json_extract(data,'$.year') year,json_extract(data,'$.edition') edition,"
            "EXISTS(SELECT 1 FROM purchase_records WHERE library_id=library.id) owned,"
            "json_extract(enrichment,'$.kaleidescape.url') url,"
            "json_extract(enrichment,'$.kaleidescape.year') store_year,"
            "json_extract(enrichment,'$.kaleidescape.title') store_title,"
            "json_extract(enrichment,'$.kaleidescape.provider_id') provider,"
            "json_extract(enrichment,'$.matches.kaleidescape.provider_id') bound "
            "FROM library WHERE available=1 AND purchase_match_pending=0 "
            "ORDER BY id LIMIT ?",
            (MAX_MATCH_VERSIONS + 1,),
        ):
            self.matcher.check_time()
            group = row["source_id"], row["source_group"]
            self.versions[row["id"]] = row
            self.group_versions[group].append(row)
            if row["provider"] and row["provider"] == row["bound"]:
                if path := store_path(row["url"]):
                    self.store_versions[path].append(row)
                    self.store_groups[path].add(group)
                    self.group_paths[group].add(path)

    def _bound_store(self, path, query, preferred):
        groups = self.store_groups[path]
        scope = (query.source_id, query.source_group)
        if query.source_id:
            if scope not in groups:
                return Evidence(
                    "conflict",
                    "Store reference identifies a different source group.",
                    year=query.year,
                )
            group = scope
        elif len(groups) == 1:
            group = next(iter(groups))
        else:
            return Evidence(
                "ambiguous",
                "Store reference occurs in multiple scanned movie groups.",
                year=query.year,
            )
        rows = [
            r
            for r in self.store_versions[path]
            if (r["source_id"], r["source_group"]) == group
        ]
        alternate = self.matcher.candidates(query.alternate_title, None)
        digits = numbers(query.title)
        if (
            group not in self.matcher.candidates(query.title, None)
            or (digits and all(numbers(r["title"]) != digits for r in rows))
            or (alternate and group not in alternate)
            or (query.year and self.matcher.movies[group].years != {query.year})
        ):
            return Evidence(
                "conflict",
                "Store reference conflicts with the title or release year.",
                year=query.year,
            )
        if any(
            (r["store_year"] and r["year"] and r["store_year"] != r["year"])
            or (
                r["store_title"] and not aliases(r["store_title"]) & aliases(r["title"])
            )
            for r in rows
        ):
            return Evidence(
                "conflict",
                "Cached Store metadata disagrees with the scan.",
                year=query.year,
            )
        edition = EDITION.search(query.title)
        matches = [
            r["id"]
            for r in rows
            if (not query.year or r["year"] in (None, query.year))
            and (
                not edition
                or title_key(r["title"]) == title_key(query.title)
                or title_key(r["edition"] or "") == title_key(edition[0])
            )
        ]
        if not matches:
            return Evidence(
                "conflict",
                "Store version does not corroborate the receipt edition or year.",
                year=query.year,
            )
        return Evidence(
            "store",
            "Official Store reference agrees with bound Library metadata.",
            preferred if preferred in matches else matches[0],
            query.year,
        )

    def evaluate(self, record):
        self.matcher.check_time()
        query = title_query(record)
        year = query.year
        suffix = YEAR_SUFFIX.fullmatch(record["title"].strip())
        if suffix and int(suffix[2]) != year:
            return Evidence(
                "conflict", "Receipt title and Store release years disagree.", year=year
            )
        state = self.decisions.get(record["id"])
        match = self.matcher.match(query, rejected=state.rejected if state else ())
        target = match.target
        path = store_path(record.get("href"))
        if match.method.startswith("conflicting"):
            return Evidence("conflict", match.detail, year=year)
        bound_store = None
        if path in self.store_groups:
            bound_store = self._bound_store(path, query, target)
            if not bound_store.automatic:
                return bound_store
            target = bound_store.target
        if not target:
            detail = {
                "ambiguous": "Several scanned movies match this title.",
                "no_match": "No scanned movie matches the receipt.",
            }.get(match.method, match.detail)
            return Evidence(
                match.method, detail, year=year, alternatives=match.alternatives
            )
        version = self.versions[target]
        group = version["source_id"], version["source_group"]
        if state and group in state.rejected:
            return Evidence(
                "rejected",
                "An administrator removed or rejected this movie for this invoice.",
                target,
                year,
            )
        if state and state.deferred:
            return Evidence(
                "deferred",
                "An administrator deferred this invoice for manual review.",
                target,
                year,
            )
        bound = self.group_paths[group]
        if (
            path
            and bound
            and path not in bound
            and any(("/details/" in other) == ("/details/" in path) for other in bound)
        ):
            return Evidence(
                "conflict", "Receipt and bound Store references differ.", target, year
            )
        if bound_store:
            return bound_store
        if (
            path
            and year
            and re.search(
                rf"-{year}-(?:.*-)?(?:cut|edition|version|extended|unrated|theatrical)(?:-|$)",
                path,
            )
        ):
            return Evidence(
                "suggested", "Review the edition in the Store link.", target, year
            )
        # An existing link can still identify the movie when the scan only
        # names its video format. Never infer a cut for a new association.
        owner = self.versions.get(record.get("library_id"))
        receipt_edition = EDITION.search(query.title)
        if (
            owner is not None
            and (owner["source_id"], owner["source_group"]) == group
            and receipt_edition
            and compatible_title(query.title[: receipt_edition.start()], owner["title"])
            and (
                not query.alternate_title
                or aliases(query.title) & aliases(query.alternate_title)
            )
            and (not year or self.matcher.movies[group].years == {year})
            and all(
                not EDITION.search(row["title"])
                and re.fullmatch(
                    r"(?:SD|HD|UHD|4K|HDR10|Dolby Vision|Cinematic|3D|DVD|Blu-ray|\s)*",
                    row["edition"] or "",
                    re.I,
                )
                for row in self.group_versions[group]
            )
        ):
            return Evidence(
                "existing_group",
                "Current movie matches. The scan does not identify a specific cut.",
                owner["id"],
                year,
            )
        if not year:
            exact = [
                row["id"]
                for row in self.group_versions[group]
                if compatible_title(query.title, row["title"])
            ]
            if not exact or (
                query.alternate_title
                and not aliases(query.title) & aliases(query.alternate_title)
            ):
                return Evidence(
                    "suggested", "Review the title variant or edition.", target
                )
            return Evidence(
                "title_only",
                "One Library movie matches the receipt title. Provisional title match.",
                target if target in exact else exact[0],
            )
        # Aliases can discard an edition or subtitle. Only a complete title
        # and a consistent scanned year qualify for an unattended association.
        exact = [
            row
            for row in self.group_versions[group]
            if row["year"] == year and compatible_title(query.title, row["title"])
        ]
        if (
            not exact
            or self.matcher.movies[group].years != {year}
            or (
                query.alternate_title
                and not aliases(query.title) & aliases(query.alternate_title)
            )
        ):
            return Evidence(
                "suggested",
                "Review the title variant, edition and release year.",
                target,
                year,
            )
        if all(row["id"] != target for row in exact):
            target = exact[0]["id"]
        return Evidence(
            "title_year", "Scanned title and release year agree.", target, year
        )

    def price_conflict(self, record, target):
        version = self.versions[target]
        return not version["owned"] and any(
            version[key] is not None
            and record[key] is not None
            and version[key] != record[key]
            for key in ("purchase_price", "retail_price")
        )
