"""Apply the same local identity policy used for receipt automation on full scans."""

import logging
import time
from datetime import UTC, datetime

from ..core.models import JournalError
from ..core.purchase_repair import record_link
from .purchase_evidence import PurchaseEvidence

_LOGGER = logging.getLogger(__name__)
MAX_ITEMS = 10000
BUDGET_SECONDS = 2


def auto_match(db, source):
    """Plan every association before writing. The caller owns the transaction."""
    deadline = time.monotonic() + BUDGET_SECONDS
    pending = db.execute(
        "SELECT p.* FROM purchase_records p WHERE p.library_id IS NULL "
        "AND (p.issue IS NULL OR p.issue='unmatched') "
        "AND NOT EXISTS (SELECT 1 FROM purchase_identity_barriers b "
        "WHERE b.purchase_id=p.id) ORDER BY p.id LIMIT ?",
        (MAX_ITEMS + 1,),
    ).fetchall()
    if not pending:
        return 0
    if len(pending) > MAX_ITEMS:
        _LOGGER.warning("Automatic purchase matching exceeded its record limit")
        return 0
    planned = []
    try:
        index = PurchaseEvidence(db, deadline)
        for row in pending:
            record = dict(row)
            match = index.evaluate(record)
            if (
                match.automatic
                and index.versions[match.target]["source_id"] == source
                and not index.price_conflict(record, match.target)
            ):
                planned.append((match.target, record["id"], match.kind))
    except JournalError:
        _LOGGER.warning(
            "Automatic purchase matching could not complete its bounded review"
        )
        return 0
    now = datetime.now(UTC).isoformat()
    for target, purchase, kind in planned:
        db.execute(
            "UPDATE purchase_records SET library_id=?,issue=NULL WHERE id=?",
            (target, purchase),
        )
        record_link(db, purchase, None, "automatic", now, kind)
    return len(planned)
