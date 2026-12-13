"""Bounded, household-safe month reads and compact viewing/movie details."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from ..playback.metadata import snapshot
from .journal_store import PUBLIC_FIELDS, get_viewing, library_group, public_viewing
from .models import JournalError, identifier, invalid, status, text, timestamp
from .viewing_visibility import visible_viewing

MOVIE_FIELDS = (
    "title",
    "rating",
    "actors",
    "directors",
    "genres",
    "synopsis",
    "duration_seconds",
    "year",
    "edition",
    "formats",
    "artwork_key",
)


def month_totals(db, start, end):
    """Count once by completion (partial: start); filters never alter totals.

    Attribute the entire recorded watched time to that month, without prorating
    overnight sessions. julianday tolerates both stored timestamp precisions.
    Callers validate/construct the bounded interval before entering this worker.
    """
    date = (
        "CASE WHEN status='completed' THEN coalesce(ended_at,completed_at,started_at) "
        "ELSE started_at END"
    )
    row = db.execute(
        "SELECT count(*),coalesce(sum(watched_seconds),0) FROM viewings "
        f"WHERE deleted_at IS NULL AND {visible_viewing()} "
        f"AND julianday({date})>=julianday(?) "
        f"AND julianday({date})<julianday(?)",
        (start, end),
    ).fetchone()
    return {"viewing_count": row[0], "watched_seconds": row[1]}


def _period_filter(db, start, end, query, viewing_status, fuzzy, source, title_id):
    query = text(query, 500, empty=True).casefold()
    if viewing_status is not None:
        status(viewing_status)
    if type(fuzzy) is not bool:
        raise invalid("Invalid fuzzy search option")
    predicates = [
        "v.deleted_at IS NULL",
        visible_viewing("v"),
        "((v.started_at>=? AND v.started_at<?) OR (v.status='completed' "
        "AND julianday(coalesce(v.ended_at,v.completed_at,v.started_at))>"
        "julianday(v.started_at) "
        "AND julianday(coalesce(v.ended_at,v.completed_at,v.started_at))>=julianday(?) "
        "AND julianday(coalesce(v.ended_at,v.completed_at,v.started_at))"
        "<julianday(?)) OR EXISTS (SELECT 1 FROM sessions s "
        "WHERE s.viewing_id=v.id AND julianday(s.started_at)>=julianday(?) "
        "AND julianday(s.started_at)<julianday(?)))",
    ]
    values = [start, end, start, end, start, end]
    if query:
        predicates.append("companion_matches(v.title,?,?)")
        values.extend((query, fuzzy))
    if viewing_status:
        predicates.append("v.status=?")
        values.append(viewing_status)
    if title_id is not None:
        if source is None:
            raise JournalError("library_disabled", "Enable Library to filter by movie")
        group = library_group(db, source, title_id)
        predicates.append(
            "v.library_title_id IN (SELECT id FROM library WHERE source_id=? "
            "AND source_group=? AND purchase_match_pending=0)"
        )
        values.extend((source, group))
    return predicates, values


def month(
    db,
    start,
    end,
    query="",
    viewing_status=None,
    fuzzy=False,
    source=None,
    title_id=None,
):
    start, end = timestamp(start), timestamp(end)
    span = datetime.fromisoformat(end) - datetime.fromisoformat(start)
    if not timedelta(0) < span <= timedelta(days=32):
        raise invalid("Choose a calendar range of at most 32 days")
    # Observations may omit a zero fractional part; keep midnight bounds inclusive.
    start = datetime.fromisoformat(start).isoformat()
    end = datetime.fromisoformat(end).isoformat()
    predicates, values = _period_filter(
        db, start, end, query, viewing_status, fuzzy, source, title_id
    )
    columns = ",".join(f"v.{key}" for key in sorted(PUBLIC_FIELDS))
    rows = db.execute(
        f"SELECT {columns},v.completed_at,t.id library_title_id,"
        "companion_artwork(t.artwork_key,t.enrichment,'artwork') artwork_key "
        "FROM viewings v "
        "LEFT JOIN library t ON t.id=v.library_title_id AND t.source_id=? "
        "AND t.available=1 AND t.purchase_match_pending=0 "
        f"WHERE {' AND '.join(predicates)} ORDER BY v.started_at,v.id LIMIT 1001",
        [source, *values],
    ).fetchall()
    if len(rows) > 1000:
        raise JournalError(
            "calendar_limit",
            "More than 1000 viewings in this month; narrow the search or status filter",
        )
    sessions = {row["id"]: [] for row in rows}
    if sessions:
        placeholders = ",".join("?" for _ in sessions)
        evidence = db.execute(
            "SELECT viewing_id,started_at,watched_seconds,start_position_seconds "
            "FROM sessions "
            f"WHERE viewing_id IN ({placeholders}) ORDER BY started_at,id LIMIT 10001",
            tuple(sessions),
        ).fetchall()
        if len(evidence) > 10000:
            raise JournalError(
                "calendar_limit", "Too many playback sessions to display"
            )
        for session in evidence:
            sessions[session["viewing_id"]].append(
                {
                    "started_at": session["started_at"],
                    "watched_seconds": session["watched_seconds"],
                    "start_position_seconds": session["start_position_seconds"],
                }
            )
    totals = month_totals(db, start, end)
    partial_minimum = db.execute("SELECT companion_partial_minimum()").fetchone()[0]
    return {
        "summary": totals,
        "items": [
            {
                **public_viewing(row),
                "completed_at": row["completed_at"],
                "library_title_id": row["library_title_id"],
                "artwork_key": row["artwork_key"],
                "sessions": sessions[row["id"]],
                "partial_minimum_seconds": partial_minimum,
            }
            for row in rows
        ],
        "revision": db.execute("SELECT revision FROM schema_metadata").fetchone()[0],
    }


def year_activity(db, year, timezone, query, viewing_status, fuzzy, source, title_id):
    """Summarize one local year without returning movie identities or session rows."""
    if type(year) is not int or not 100 <= year <= 9998:
        raise invalid("Choose a valid calendar year")
    try:
        zone = ZoneInfo(text(timezone, 128))
    except ValueError, ZoneInfoNotFoundError:
        raise invalid("Choose a valid calendar timezone") from None
    start, end = (
        datetime(y, 1, 1, tzinfo=zone).astimezone(UTC).isoformat()
        for y in (year, year + 1)
    )
    predicates, values = _period_filter(
        db, start, end, query, viewing_status, fuzzy, source, title_id
    )
    minimum = db.execute("SELECT companion_partial_minimum()").fetchone()[0]
    months = [{"completed": 0, "partial": 0, "watched_seconds": 0} for _ in range(12)]
    days = {}
    movies = set()
    unidentified = 0
    # Keep the month projection's local start-day and completion-day rules.
    # Stream sessions grouped by viewing, retaining at most one year's day keys.
    rows = db.execute(
        "SELECT v.id,v.status,v.started_at,v.ended_at,v.completed_at,"
        "v.watched_seconds,t.source_id,t.source_group,s.started_at session_start,"
        "s.watched_seconds session_watched FROM viewings v "
        "LEFT JOIN library t ON t.id=v.library_title_id "
        "LEFT JOIN sessions s ON s.viewing_id=v.id "
        f"WHERE {' AND '.join(predicates)} ORDER BY v.id",
        values,
    )
    previous = None
    active_days = set()

    def local_date(value):
        return datetime.fromisoformat(value).astimezone(zone).date()

    for row in rows:
        if previous != row["id"]:
            active_days.clear()
            previous = row["id"]
            completed = row["status"] == "completed"
            endpoint = row["ended_at"] or row["completed_at"] or row["started_at"]
            attributed = local_date(endpoint if completed else row["started_at"])
            if attributed.year == year:
                month = months[attributed.month - 1]
                month[row["status"]] += 1
                month["watched_seconds"] += row["watched_seconds"]
                if row["source_group"]:
                    movies.add((row["source_id"], row["source_group"]))
                else:
                    unidentified += 1
            if completed:
                completion = max(local_date(endpoint), local_date(row["started_at"]))
                if completion.year == year:
                    key = completion.isoformat()
                    days[key] = days.get(key, 0) + 1
                    active_days.add(key)
        watched = (
            row["session_watched"] if row["session_start"] else row["watched_seconds"]
        )
        if watched >= minimum:
            date = local_date(row["session_start"] or row["started_at"])
            key = date.isoformat()
            if date.year == year and key not in active_days:
                days[key] = days.get(key, 0) + 1
                active_days.add(key)
    return {
        "year": year,
        "months": months,
        "days": days,
        "unique_movies": len(movies),
        "unidentified_viewings": unidentified,
        "revision": db.execute("SELECT revision FROM schema_metadata").fetchone()[0],
    }


def details(db, viewing_id, source=None):
    viewing = get_viewing(db, identifier(viewing_id))
    row = (
        db.execute(
            "SELECT t.* FROM library t JOIN viewings v ON v.library_title_id=t.id "
            "WHERE v.id=? AND t.source_id=? AND t.available=1 "
            "AND t.purchase_match_pending=0",
            (viewing_id, source),
        ).fetchone()
        if source is not None
        else None
    )
    movie = None
    if row is not None:
        metadata = snapshot(db, row)
        movie = {key: metadata.get(key) for key in MOVIE_FIELDS}
    return {
        "viewing": {**public_viewing(viewing), "completed_at": viewing["completed_at"]},
        "movie": movie,
    }
