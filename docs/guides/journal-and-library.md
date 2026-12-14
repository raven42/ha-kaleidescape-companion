# Journal and Library

The Journal records viewings; Library is a cached catalog of versions on a
selected server. They keep separate identities and enablement. Administrators
configure them and edit records; active HA users browse enabled household
summaries. Private notes, purchases, exports and database tools have narrower
access. Start with [installation](../getting-started.md) if the panel is absent.

## Record and review playback

Select one existing HA media player and its distinct play-status and
media-location sensors, then enable tracking in Configure or Companion Settings.
Player-control selection does not change the recording source. Observation reads
HA states and does not send commands to the device.

Use **Now Playing** to check that the intended source is visible. During
eligible playback, watched time counts only the exact playing state; pauses,
scans and intermissions do not accrue time. A credits indication completes a
viewing only after the configured minimum main-content time. Missing runtime can
delay recording when the minimum-runtime filter is enabled.

Open **Journal → More** to choose **Calendar**, **List** or **Year**. The choice
saves for your HA user and display profile. Search for a title or filter by
completion status from the toolbar in any view.

- **Calendar** shows the posters for each day. Select the month heading to jump
  to another month, or **Today** to return to the current local month. Open a
  poster and choose **View Journal Entry** to inspect that particular viewing,
  including when you have watched the same movie more than once.
- **List** opens with your selected viewing or the most recent match. Select a
  row to see its recorded times and sessions. On a phone, **Back to viewings**
  returns to the list. A linked movie title opens its Library details.
- **Year** shows all twelve months. Brighter days have more viewings. Select a
  month to open its poster calendar. **More → Viewing insights** shows monthly
  viewing counts, recorded watch time and completion rate for the selected year
  and filters.

**More → Journal options** controls the movie details dialog and settings for
the active view. In List, choose the page size or **All** (up to 10,000 entries
and 32 MiB). In Calendar, choose the poster size, month fitting, hover preview
and footer counts. Those footer counts cover the selected month, current year to
date and all time across the entire Journal. **More → Journal status** shows
totals and, for administrators in Advanced mode, storage diagnostics.

A partial viewing may resume for the same player and content within the
configured window. Playback after completion creates a separate viewing.

If no viewing appears, confirm the three source entities, tracking state and
usable runtime before retrying playback. Interrupted observations preserve
recovery evidence rather than inventing time. Disabling tracking stops new
recording; restart/unload retains a checkpoint. See the
[recording reference](../development/journal.md#automatic-tracking) for exact
thresholds and recovery behavior.

[![Journal viewing list with Alice in Wonderland selected](../../assets/screenshots/journal-list.png)](../../assets/screenshots/journal-list.png)

Choose **Journal → More → List** and select a viewing to inspect its recorded
times and sessions.

## Sync the Library

1. As an administrator, open **Settings → Library**.
2. Enable Library sync. Leave **Kaleidescape Server Address** blank for
   `my-kaleidescape.local` discovery, or enter the selected server's private LAN
   hostname/origin, such as fictional `http://cinema-server.local`.
3. Choose whether to sync collections, details and cover artwork. Covers use a
   separate bounded disk cache; artwork is off by default.
4. Save and inspect the Library's sync status. Use **Sync now** for an explicit
   retry or later refresh. An active scan coalesces another sync request.

The first detail/artwork pass can take several minutes for a large catalog.
Successful sync produces locally browsable titles, grouped editions and
available metadata. Missing covers display placeholders. Browsing uses cached
data while the server is offline; a failed scan preserves prior data and does
not establish that it is current.

[![Library cover grid with its compact toolbar and movie format badges](../../assets/screenshots/library.png)](../../assets/screenshots/library.png)

The Library cover view combines cached artwork, format badges and household
status. Open a cover to inspect its movie.

[![A preview of Nightmare Alley beside its Library cover](../../assets/screenshots/library-cover-preview.png)](../../assets/screenshots/library-cover-preview.png)

Hover over a cover to preview the movie while keeping your place in the grid.

In **Library → More → Display options**, choose **Balanced**, **Keep for
session**, or **Keep across restarts** for Library and cover retention. Balanced
limits memory; Keep for session can use considerable memory. Keep across
restarts stores Library results and images in this browser, subject to browser
storage limits. The choice applies to everyone using this browser, regardless of
display width. Changing modes does not erase saved data. **Clear Library and
cover cache** removes this browser's saved results and covers for your current
Library; the separate server artwork cache is unaffected. Covers for the current
page also warm in the background; choose **All** to warm the full result set.

If discovery fails, verify that HA can resolve the server hostname and reach its
local browser interface. Only standard HTTP/HTTPS ports and private LAN
destinations are accepted; URLs containing credentials, paths or queries are
rejected. Password-protected or unrecognized pages are unsupported. Disable
Library sync to stop new connector activity.

Recurring sync uses an HA automation; there is no built-in periodic schedule.
Review the bundled Library sync blueprint under **Settings → Automations**, then
create and enable the desired automation in HA. See
[Library reference](../development/library.md) and
[automation setup](../development/automations.md).

The application menu beside the Library logo switches between Companion pages.
Open **Sort** to change the order or shuffle the collection. Use **More** to
switch between Cover and List. **More → Display options** changes the cover size
and badges. **More → Library status** opens the full status summary, including
on phones. Administrators can switch between Basic and Advanced in **More**.
Advanced also offers **Sync now**.

## Find and inspect a movie

Open **Search** in the Library toolbar and type a title, actor or director.
Results update as you type. Enter searches immediately. Escape or **Close
search** returns to browsing with the query applied. **Clear search** removes
just the query. Unquoted text allows partial matches and uses the shared
fuzzy-search setting. Put the whole query in double quotes for a whole-word
phrase, such as `"Morgan Freeman"` in the example below. Clearing the search
restores the selected sort and shuffle.

[![Library search for the quoted actor name Morgan Freeman, showing matching movie covers](../../assets/screenshots/library-search.png)](../../assets/screenshots/library-search.png)

The search chip shows the active phrase. Remove it to return to the full
Library.

Choose **Filters** to narrow results by status, rating, genre, year or viewing
format. Several selections within one category match any selected value;
different categories must all match the same version. Selections and the
per-category **Clear** links apply immediately. Use **Cancel** to restore the
selections you opened the dialog with, or **Apply** to keep them. Below the
toolbar, remove any single criterion or use **Clear all** to clear search and
filters while keeping your view, sort and page size. Missing-data options are
administrator tools in Advanced view.

Administrators in Advanced mode can also use **System Filters** to find missing
metadata, artwork or purchase details; movies with multiple purchase records;
unavailable items; edits; conflicts; and titles with manually added, edited or
split Journal viewings. Hover over or focus each help icon for its matching
rule. Selections take effect immediately, and choices within the section match
any selected option.

[![Library filters dialog with status, rating, genre, year and viewing-format choices](../../assets/screenshots/library-filters.png)](../../assets/screenshots/library-filters.png)

Filter categories combine to narrow the result. Each change returns to the first
page.

Open a cover to read its synopsis, credits, ratings and available versions.
**Library details**, **Journal** and **Ratings and metadata sources** expand the
relevant information. A filtered movie can still show versions that did not
match the filter. Device controls appear only when enabled; use the
[player-control guide](player-controls.md) before sending a command.

[![Movie details showing artwork, format and status badges, synopsis, credits and expandable information](../../assets/screenshots/movie-details.png)](../../assets/screenshots/movie-details.png)

The household movie dialog brings together Library facts and viewing history.
The **Play** button in this example launches the selected movie when player
controls are enabled.

## Add or correct a viewing

After Library sync, an administrator in Advanced view can use **Add viewing** in
Journal, select the exact Library version with a known positive runtime and set
the local start time. Completed is the default; a partial entry needs positive
watched time within that runtime. The backend derives the title, identity and
end time from the chosen version and time values.

Open an existing viewing to review or correct supported fields. Corrections
preserve recorder evidence and protect manual choices from later recorder
updates. Deleting an entry hides it with a tombstone; it does not erase backups,
exports or retained recovery evidence. A stale revision means another change
won: refresh and review the current record before submitting again.

Manual entries can publish to a configured calendar, so use fictional records
only on an isolated instance with suitable feature settings. See
[data management](../development/data-management.md) for permanent
administration and [calendar behavior](../development/calendar.md) for external
publication and uncertainty recovery.

## Collection changes and uncertainty

Library sync does not enable device writes. **Allow collection changes** is a
separate administrator setting and requires collection sync. In Advanced view,
open a movie, select its exact version and choose **Collection**. For example,
**Add to Watch Soon** queues that version for the device collection. Favorites
and Watch Soon support add/remove; Watched and Unwatched are paired moves. In
Progress is created by playback and can only be removed here.

[![Manage collections dialog for a selected movie version, with Favorites, Watch Soon and viewing-status actions](../../assets/screenshots/collection-management.png)](../../assets/screenshots/collection-management.png)

Check the selected version before choosing an action. Queued changes are
confirmed after a Library refresh.

Changes enter a durable queue. Refresh status after a lost response; do not
repeatedly submit the same external mutation. An uncertain outcome needs
readback/reconciliation before another write. The dialog's refresh icon reads
the selected version's membership from the device; it does not clear an
unconfirmed write. The [collection contract](../development/library.md) explains
supported moves, authorization checks and recovery limits.
