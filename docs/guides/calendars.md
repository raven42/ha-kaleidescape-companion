# Calendars

Companion has a local Journal month view and two optional ways to publish
completed viewings to an HA calendar. The month view needs no calendar provider.
Publishing is disabled by default and requires administrator setup. Calendar
providers and anyone sharing the destination can see the rendered movie and
viewing information.

| Use                                                                                          | Choose                            |
| -------------------------------------------------------------------------------------------- | --------------------------------- |
| Browse viewings inside Companion or a dashboard                                              | Local Journal calendar            |
| Add new completions without maintaining old events                                           | Create-only publishing            |
| Keep a separate movie calendar aligned with the Journal, including removing unmatched events | Full Sync on a dedicated calendar |

## Browse the local Journal calendar

Open **Journal → More → Calendar** to browse viewing posters. Choose the month
heading to jump to a month, use the arrows or swipe to move one month, or choose
**Today** to return to the current local month. **More → Journal options**
includes **Calendar size** (60–320 pixels per day row) and **Fit month to
screen**. Turn on Fit to see every week and the footer together, including in
landscape on a phone. Turn it off to scroll at your chosen cover size. Title
search and the status filter apply directly to the posters. Open a poster for
movie details and use **View Journal Entry** to inspect the original viewing.
Administrators can edit in Advanced mode. See
[Journal setup](journal-and-library.md) to start recording.

On a phone or touch-first tablet, tap a day with multiple viewings to expand its
covers, then select one to open its details. Tap outside the covers to return to
the calendar. A day with one viewing opens directly.

For quick details, enable **Show movie preview on hover or focus** in Journal
Options. Hover over or focus a cover to see its rating, runtime, genres, top
cast and synopsis when available. Press Escape to dismiss the preview.

In **Journal → More → Year**, hover over a month heading for a bulleted movie
list. Hover over a highlighted day for cover art, movie details, viewing status,
start and end times, and recorded watch time. If the day has several viewings,
use the viewing selector. With a keyboard, focus a month, use Left/Right to move
between watched dates and Up/Down to change viewings. Escape dismisses the
preview. Click, tap or press Enter on a month to open its full calendar.

[![Journal Year view with twelve miniature calendars and highlighted viewing dates](../../assets/screenshots/journal-year.png)](../../assets/screenshots/journal-year.png)

Select a month in the year overview to open its poster calendar.

A completed viewing spanning two dates has complementary cut posters on its
start and completion dates. These represent one viewing. Month totals count it
once, by completion date; partial viewings use their start date. Intermediate
days of a long viewing are not filled with additional posters. A month query is
bounded to 1000 viewings and two seconds; narrow filters if it reaches a limit.
The [Journal calendar card](dashboard-cards.md) uses the same local records and
does not read events from your published HA calendar.

[![Journal month view with November viewing posters and stacked covers](../../assets/screenshots/calendar.png)](../../assets/screenshots/calendar.png)

The local Journal calendar shows viewings by date. Stacked posters indicate
multiple viewings on the same day.

## Publish new completions

1. Set up an existing HA calendar that supports creating events. Choose a
   destination whose audience should see your movie history.
2. As an administrator, open **Companion → Advanced → Settings → Calendar**.
   Enable **Add watched movies to calendar** and select the destination. The
   integration's HA **Configure** form also exposes these options.
3. Keep Full Sync disabled for create-only publishing. For a minimal template,
   use event title `Watched: {title}` and description
   `Watched {watched} minutes`. Save the settings.
4. Complete a new viewing through your configured tracking source, or add an
   intentional completed viewing through Journal's administrator tools. Inspect
   the destination calendar for the corresponding timed event.

For example, a newly completed viewing titled _Example Movie_ should produce
`Watched: Example Movie` with the viewing's start/end interval. This is an
expected result, not evidence that a provider write has been tested. Use an
isolated instance and test calendar for fictional entries.

Templates use flat placeholders, not Jinja. Missing metadata becomes blank;
watched time and duration are in minutes. Events use HA's time zone. Private
Journal notes and raw identities are not included, but selected metadata such as
cast, synopsis or purchase date can be published if included in the template.
See the
[template reference](../development/calendar.md#templates-and-event-metadata)
for the allowed fields.

New completions, including manual completions and partial viewings changed to
completed, queue an event. Existing history, imported records and ordinary
corrections are not automatically backfilled. Publishing does not change Library
Watched status, device collections or playback.

If the calendar is unavailable, queued work waits for it. A failed or timed-out
call that may have reached the provider becomes uncertain and is not retried
automatically. Inspect the real calendar first. Administrators can review
publication receipts under **Database → Records → More → Database options → Show
system tables → calendar_publications**; these records are read-only.

## Export existing completed history

With Full Sync off, save calendar settings, then open **Settings → Calendar →
Existing viewing history → Sync all watched movies to calendar**. Review the
count and confirm. This exports completed, nondeleted Journal records, including
imported history; a Library title's Played collection is not a Journal viewing.

The job creates missing events and skips matches with the same rendered title
and start/end times. It does not edit or delete existing events. Changing only
the description does not refresh a matched event; changing the title format can
create duplicates. Review progress counts for created, matched, skipped, failed,
uncertain and cancelled work.

Cancel stops unstarted work; already accepted provider calls may finish. After a
lost response, check the existing job rather than starting another export.
Restart cancels remaining work and does not resume it automatically. A later
explicit export can recognize an uncertain event by reading a matching event; it
does not blindly recreate every uncertain write.

## Maintain a dedicated calendar with Full Sync

**Full Sync permanently deletes unmatched events within its age window. Assign
it a separate calendar with no other appointments.** It requires calendar
read/create/delete support and stable event identifiers. Update support allows
edits in place; otherwise Companion verifies a replacement before the older
event becomes eligible for deletion.

1. Select the dedicated calendar, then open **Settings → Calendar → Dedicated
   calendar maintenance**.
2. Turn on **Enable Full Sync**, acknowledge the dedicated-calendar warning and
   choose the age window: 1–12 whole months, default 3. Save.
3. Choose **Run Full Sync now** and inspect both **Full Sync status** and the
   destination calendar. This requests one guarded pass.
4. If you want a daily schedule, explicitly create and enable the calendar
   blueprint described in
   [Entities and automations](entities-and-automations.md).

Full Sync replaces create-only publishing/export for the selected target. It
maintains completed Journal records inside a rolling window ending now; older
and future events remain outside maintenance. Recurring events and their
instances are skipped. Managed descriptions include a Companion maintenance
notice.

Deletion needs two successful unchanged scans at least ten minutes apart.
Journal, configuration or event changes restart that waiting period. Failed or
ambiguous calendar reads do not count as an empty calendar. **Pending delete:
N** can remain after a successful pass; another **Run Full Sync now** rechecks
work without waiving the waiting period. The optional blueprint requests a
second pass after 11 minutes; an HA restart or cancelled automation can prevent
that request.

If Full Sync reports an unconfirmed write, inspect the assigned calendar, then
use **Review unconfirmed writes → Check again**. Only after inspecting should an
administrator choose **I inspected the calendar · acknowledge**. Acknowledging
permits another attempt; it is not proof that a delayed provider write is
absent. Provider visibility delays can still lead to duplicates after
acknowledgement.

Disable Full Sync or calendar publishing and save to stop new work. Disable its
HA automation to stop scheduled requests too. Calls already accepted by a
provider may finish, and existing events are not removed just because you
disabled the feature. After restoring an older database, inspect the destination
before re-enabling publishing because the restored copy may lack newer receipts.

Native calendar-provider, time-zone and recovery checks remain operator work.
For detailed reconciliation rules and diagnostics, see the
[calendar reference](../development/calendar.md) and
[troubleshooting](troubleshooting.md).
