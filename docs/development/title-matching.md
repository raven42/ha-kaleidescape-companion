# Reusable title matching

`library/title_matching.py` provides local Library candidate suggestions for
import adapters and development tools. It normalizes titles and checks release
years, source groups, remakes and sequel evidence. It does not parse financial
records, apply imports or contact devices.

## Matcher interface

Build one `TitleMatcher` per review on the repository worker. Supply validated,
format-independent evidence through `TitleQuery`:

```python
from .title_matching import TitleMatcher, TitleQuery

matcher = TitleMatcher(db, deadline)
result = matcher.match(
    TitleQuery("Example Film", alternate_title="Alternate Name", year=2025)
)
```

A query has `title`, optional `alternate_title` and `year`, and optional paired
`source_id`/`source_group` scope. The constructor validates text bounds, release
years and scope. `TitleMatch` returns an opaque target ID or `None`, an evidence
method, a review description and the supplied year. Conflicting evidence or
multiple candidate groups stay unresolved. `preferred_ids` can preserve a
caller's existing representative entry within a group; it grants no write
access. The matcher indexes at most 20,000 available versions within the review
deadline.

The index uses the available scanned Library title, `title_search` and raw
release year within each source group; display overrides and provider-enriched
names are not additional identity evidence. Pending legacy purchase placeholders
are excluded. Normalization handles typography, accents, articles, bounded
edition suffixes and written-number/franchise aliases; it does not use the
Library fuzzy-search preference. An inferred year must occur among the group's
known years. Different explicit sequel numbers and contradictory title hints
remain unresolved.

## Purchase association evidence

The purchase ledger identifies an invoice by its normalized title, purchase
date, order and Store link. Its nullable `library_id` points to one scanned
version. Receipt imports, complete Library scans and batch auto-match all use
`library/purchase_evidence.py` to decide whether an unlinked invoice qualifies.

| Receipt and Library evidence                                                                                                          | Result                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| The complete normalized title and release year agree in one source group                                                              | Eligible when the version, edition and other supplied hints agree                     |
| The official Store movie route matches locally cached provider data bound to the same provider ID                                     | Eligible when the scanned version, receipt title and available release evidence agree |
| One complete normalized title matches without a receipt year                                                                          | Link provisionally and record title evidence                                          |
| Different years, incompatible Store references, contradictory hints, ambiguous groups, conflicting manual prices or earlier rejection | Hold for review                                                                       |

An alias that discards edition or sequel information still requires review. The
queue revalidates each association on dataset revision. Competing groups surface
once per purchase and show one representative version per group. This read model
requires no migration and does not write warnings on repeated scans.

A release year can come from a parenthesized year in the receipt title or a
validated Store movie slug. Purchase date contributes only to invoice identity.
A numeric Store details route names a package. The provider resolves it during
ordinary enrichment and validates the returned edition. Matching reads its
cached route and the existing version binding. It makes no network requests. Two
invoices sharing a link supply no independent Store evidence.

Matching groups versions by source and scanned movie group. Within a qualifying
group it prefers an existing purchase owner, then a stable version ID. An exact
bound Store route narrows the eligible versions. Administrators can select a
specific available edition in Reconciliation. A manual file review can offer
weaker suggestions and requires explicit selection before apply. A unique
compatible title-only receipt links automatically and retains provisional
provenance.

The read-only queue validates existing relationships. A linked format may lack a
year when a sibling in its movie group corroborates the receipt year. An
existing movie link may also survive a format-only scan that omits a cut name. A
conflicting cut or release year still requires review. A new link cannot use an
unspecified format as evidence of a specific cut. Active automatic and
administrator decisions are derived from append-only repair history.
[Database reconciliation](data-management.md#purchase-reconciliation) documents
their scope, reversal and recovery.

## Read-only comparison tool

With development dependencies installed, compare a JSON or SQLite input against
an exported reference database:

```sh
.venv/bin/python scripts/src/benchmark_title_matching.py \
  --database /path/to/private-export.sqlite \
  --input .ha-dev/purchases.json \
  --report .ha-dev/new-title-match-review.json
```

`--input` accepts the
[supported Companion exports](data-management.md#reviewed-merge-imports),
purchase arrays, or an explicit title-only manifest. JSON is the default;
`.sqlite`, `.sqlite3` and `.db` select SQLite. `--format json|sqlite` overrides
suffix detection. Mixed Companion exports report each record's type separately.
Journal exports provide title evidence; Library exports also supply known years
and source scope. Purchase arrays use their format adapter. Existing
associations are ignored when measuring fresh suggestion coverage.

A title-only JSON manifest is useful for another importer without constructing
invoice or viewing records:

```json
{
  "titles": [
    { "title": "Example Film", "year": 2025 },
    { "title": "Another Film", "alternate_title": "Alternate Catalog Name" }
  ]
}
```

Manifest rows allow only the five `TitleQuery` fields. Inputs retain the 32 MiB
and 10,000-record limits. Coverage counts proposals, not verified accuracy.
Movie Store numeric detail links contain no title/year slug; those purchases
rely on the supplied title unless the adapter has other evidence.

The reference database opens read-only; the tool starts no HA process, import,
migration or device request. Both input hashes are checked for changes. Standard
output contains aggregate counts only. Optional reports contain private title
evidence/results with unresolved rows first, omit notes/prices/orders/raw URLs,
use `0600`, and refuse existing paths. Keep reports outside Git/static roots.
