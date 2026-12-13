/** Exercise the Journal through its shared toolbar and real preference store. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KaleidescapeJournal } from "../src/ui/journal";
import type { JournalCalendar } from "../src/ui/journal-calendar";
import type { JournalActivity } from "../src/ui/journal-activity";
import type { JournalMode } from "../src/core/api";
import { info, record, FixtureTransport } from "./fixture";
import { journalButton } from "./journal-helpers";

let journal: KaleidescapeJournal;
let transport: FixtureTransport;
beforeEach(() => {
  transport = new FixtureTransport();
  journal = new KaleidescapeJournal();
  journal.client = transport.client();
  journal.scope = {
    ...info,
    permissions: { read: true, edit: false, export: false },
  };
  journal.context.month = new Date(2026, 9, 1);
});
afterEach(() => journal.remove());
async function mount(mode: JournalMode) {
  transport.journalPreferences.view = mode;
  document.body.append(journal);
  await vi.waitFor(() =>
    expect(
      journal.querySelector(".fullscreen-journal")?.getAttribute("data-mode"),
    ).toBe(mode),
  );
}
function button(name: string, root: ParentNode = journal) {
  const node = journalButton(root, name);
  expect(node, name).toBeDefined();
  return node!;
}
async function mode(value: JournalMode) {
  button("More Journal actions").click();
  await journal.updateComplete;
  journal
    .querySelector<HTMLInputElement>(`[name=journal_view][value="${value}"]`)!
    .click();
  await vi.waitFor(() =>
    expect(
      journal.querySelector(".fullscreen-journal")?.getAttribute("data-mode"),
    ).toBe(value),
  );
}
const activity = () =>
  journal.querySelector<JournalActivity>("kaleidescape-journal-activity")!
    .shadowRoot!;
const yearlyReads = () =>
  transport.calls.filter((c) => c.type.endsWith("/journal/calendar/year"));
const calendar = () =>
  journal.querySelector<JournalCalendar>("kaleidescape-journal-calendar")!;
function metrics(root: Element) {
  return Object.fromEntries(
    [...root.querySelectorAll(".metrics > div")].map((item) => [
      item.querySelector("dt")!.textContent,
      item.querySelector("dd")!.textContent,
    ]),
  );
}

it("fits every week into the calendar pane and restores the saved row size when Fit is turned off", async () => {
  transport.journalPreferences.calendar_fit = true;
  transport.journalPreferences.calendar_size = 110;
  await mount("calendar");
  const root = calendar().shadowRoot!;
  const grid = root.querySelector<HTMLElement>(".month-grid")!;
  const picker = root.querySelector<HTMLInputElement>(".month-picker input")!;
  for (const [month, weeks] of [
    ["2026-11", 5],
    ["2026-08", 6],
    ["2026-02", 4],
  ] as const) {
    picker.value = month;
    picker.dispatchEvent(new Event("change"));
    await vi.waitFor(() => {
      expect(location.search).toContain(`companion_month=${month}`);
      expect(grid.closest("[data-fit]")).toBeTruthy();
      expect(grid.style.getPropertyValue("--calendar-weeks")).toBe(
        String(weeks),
      );
      expect(grid.querySelectorAll(".day")).toHaveLength(weeks * 7);
      expect(grid.style.getPropertyValue("--calendar-day-size")).toBe("");
    });
  }
  const reads = () =>
    transport.calls.filter((call) => call.type.endsWith("/journal/calendar"))
      .length;
  const before = reads();
  button("More Journal actions").click();
  await journal.updateComplete;
  button("Journal options…").click();
  const options = journal.querySelector(
    "kaleidescape-journal-options",
  )!.shadowRoot!;
  options
    .querySelector<HTMLInputElement>('[name="journal_calendar_fit"]')!
    .click();
  await vi.waitFor(() =>
    expect(grid.style.getPropertyValue("--calendar-day-size")).toBe("110px"),
  );
  expect(grid.closest("[data-fit]")).toBeNull();
  expect(reads()).toBe(before);
});

it("uses real month geometry, saves the chosen month, and keeps status when switching modes", async () => {
  journal.context.month = new Date(2024, 1, 1);
  journal.context.status = "partial";
  await mount("year");
  await vi.waitFor(() =>
    expect(activity().querySelectorAll("button.month")).toHaveLength(12),
  );
  const feb = activity().querySelectorAll<HTMLButtonElement>(".month")[1];
  expect(feb.getAttribute("aria-label")).toContain("February 2024");
  expect(feb.querySelectorAll(".day")).toHaveLength(29);
  expect(
    feb.querySelector(".day")!.parentElement!.children[7 + 4].textContent,
  ).toBe("1");
  expect(feb.querySelector("button, [tabindex]")).toBeNull();
  feb.click();
  await vi.waitFor(() =>
    expect(calendar().shadowRoot!.textContent).toContain("February 2024"),
  );
  expect(location.search).toContain("companion_month=2024-02");
  expect(journal.querySelector("footer")?.textContent).toContain(
    "Totals for all Journal viewings",
  );
  expect(
    transport.calls.filter((c) => c.type.endsWith("/journal/calendar")).at(-1),
  ).toMatchObject({ status: "partial" });
  await mode("year");
  await vi.waitFor(() =>
    expect(transport.journalPreferences.view).toBe("year"),
  );
  expect(activity().querySelector(".year-bar")!.textContent).toContain("2024");
  expect(yearlyReads()).toHaveLength(1);
});
it("shares filtered annual counts and both charts with Insights and refreshes on content revision", async () => {
  await mount("year");
  const summary = () => activity().querySelector(".year-content")!;
  await vi.waitFor(() => expect(metrics(summary()).Viewings).toBe("3"));
  expect(metrics(summary())).toMatchObject({
    Completed: "2",
    Partial: "1",
    "Watch time": "3h 48m",
  });
  const mostActive = activity().querySelector('.day[data-level="3"]');
  expect(mostActive?.getAttribute("data-day")).toContain("2026-10-24");
  button("More Journal actions").click();
  await journal.updateComplete;
  button("Viewing insights…").click();
  const dialog = activity().querySelector("dialog")!;
  await vi.waitFor(() => expect(dialog.open).toBe(true));
  expect(metrics(dialog)["Completion rate"]).toBe("67%");
  expect(dialog.querySelectorAll("figure")).toHaveLength(2);
  expect(dialog.querySelectorAll("figure li[aria-label]")).toHaveLength(24);
  expect(yearlyReads()).toHaveLength(1);
  button("Previous year", dialog).click();
  await vi.waitFor(() => expect(metrics(dialog).Viewings).toBe("0"));
  expect(metrics(dialog)["Completion rate"]).toBe("—");
  dialog.close();
  await vi.waitFor(() => expect(dialog.open).toBe(false));
  expect(metrics(summary()).Viewings).toBe("3");
  button("Journal filters").click();
  await journal.updateComplete;
  const status = journal.querySelector<HTMLSelectElement>(
    '[name="filter_status"]',
  )!;
  status.value = "partial";
  status.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(metrics(summary()).Viewings).toBe("1"));
  expect(metrics(summary())["Watch time"]).toBe("0h 28m");
  transport.records = [];
  journal.scope = { ...journal.scope, revision: journal.scope.revision + 1 };
  await vi.waitFor(() => expect(metrics(summary()).Viewings).toBe("0"));
  expect(summary().textContent).toContain("No viewings match");
});
it.each(["compact", "full"] as const)(
  "opens the exact repeat viewing from %s calendar details across pages",
  async (presentation) => {
    transport.journalPreferences.page_size = 10;
    transport.journalPreferences.movie_details = presentation;
    journal.scope = { ...journal.scope, library_enabled: true };
    transport.options.library_enabled = true;
    const title = transport.libraryTitles[0];
    transport.records = Array.from({ length: 12 }, (_, i) =>
      record({
        id: crypto.randomUUID(),
        title: title.title,
        started_at: new Date(2026, 9, i + 1, 12).toISOString(),
        ended_at: new Date(2026, 9, i + 1, 13).toISOString(),
      }),
    );
    for (const row of transport.records)
      transport.viewingLinks.set(row.id, title.id);
    const repeat = transport.records[10];
    await mount("calendar");
    await vi.waitFor(() =>
      expect(calendar().shadowRoot!.querySelectorAll(".poster")).toHaveLength(
        12,
      ),
    );
    const poster =
      calendar().shadowRoot!.querySelectorAll<HTMLButtonElement>(".poster")[10];
    poster.click();
    const entry = () =>
      presentation === "full"
        ? calendar().shadowRoot!.querySelector<HTMLButtonElement>(
            'button[slot="journal-entry"]',
          )
        : journalButton(calendar().shadowRoot!, "View Journal Entry");
    await vi.waitFor(() => expect(entry()).toBeTruthy());
    entry()!.click();
    await vi.waitFor(() =>
      expect(
        journal
          .querySelector("[aria-current=true][data-id]")
          ?.getAttribute("data-id"),
      ).toBe(repeat.id),
    );
    expect(journal.querySelector(".pinned-label")).not.toBeNull();
    expect(journal.querySelector(".journal-title")?.textContent).toContain(
      title.title,
    );
    expect(
      transport.calls.filter((c) => c.type.endsWith("/journal/get")).at(-1),
    ).toMatchObject({ viewing_id: repeat.id, timeline: true });
    expect(
      transport.calls.some((c) => c.type.endsWith("/journal/sessions")),
    ).toBe(false);
    expect(journalButton(journal, "Edit viewing")).toBeUndefined();
    journal
      .querySelector<HTMLButtonElement>(".journal-row:not(.selected) button")!
      .click();
    await vi.waitFor(() =>
      expect(journal.querySelector(".pinned-label")).toBeNull(),
    );
  },
);
it("starts with chronological selection and restores it after a mode switch", async () => {
  transport.records[0] = record({
    ...transport.records[0],
    status: "partial",
    ended_at: null,
    started_at: "2026-09-10T10:00:00Z",
  });
  transport.records[2] = record({
    ...transport.records[2],
    ended_at: "2026-11-02T18:00:00Z",
  });
  await mount("list");
  const selected = () =>
    journal
      .querySelector("[aria-current=true][data-id]")
      ?.getAttribute("data-id");
  await vi.waitFor(() => expect(selected()).toBe(transport.records[2].id));
  button(transport.records[0].title).click();
  await mode("year");
  await mode("list");
  await vi.waitFor(() => expect(selected()).toBe(transport.records[0].id));
});

it("orders actual sessions, omits empty timelines and keeps private evidence in Advanced", async () => {
  const timing = [
    { started_at: "2026-10-24T19:00:00Z", watched_seconds: 2400 },
    { started_at: "2026-10-23T18:00:00Z", watched_seconds: 900 },
  ];
  const get = vi
    .spyOn(journal.client, "get")
    .mockImplementation(async (_scope, id) => ({
      ...transport.records.find((row) => row.id === id)!,
      timeline: {
        items: id === transport.records[0].id ? timing : [],
        has_more: false,
      },
    }));
  await mount("list");
  const sessions = () =>
    [...journal.querySelectorAll(".timeline li small")].map(
      (e) => e.textContent,
    );
  await vi.waitFor(() =>
    expect(sessions()).toEqual(["15 min watched", "40 min watched"]),
  );
  expect(journal.querySelector(".journal-notes")).toBeNull();
  expect(journal.querySelector(".entries-detail details")).toBeNull();
  button(transport.records[1].title).click();
  await vi.waitFor(() => expect(journal.querySelector(".timeline")).toBeNull());
  expect(get).toHaveBeenLastCalledWith(
    journal.scope,
    transport.records[1].id,
    true,
  );
  journal.advanced = true;
  journal.scope = { ...info };
  vi.spyOn(journal.client, "sessions").mockResolvedValue({
    items: timing.map((t, i) => ({
      ...t,
      id: String(i),
      last_observed_at: t.started_at,
      credits_confirmed: 0,
      gap_count: 0,
      end_reason: "stopped",
    })),
    has_more: false,
  });
  await vi.waitFor(() =>
    expect(sessions()).toEqual(["15 min watched", "40 min watched"]),
  );
  expect(
    journal.querySelector(".entries-detail details")?.textContent,
  ).toContain("Credits unconfirmed");
  expect(journal.querySelector(".journal-notes")?.textContent).toContain(
    "fictional",
  );
});
it("ignores an earlier annual response after the user changes the year", async () => {
  let delayed!: () => void;
  const original = journal.client.journalYear.bind(journal.client);
  vi.spyOn(journal.client, "journalYear").mockImplementation(
    async (...args) => {
      if (args[1] === 2026)
        await new Promise<void>((resolve) => {
          delayed = resolve;
        });
      return original(...args);
    },
  );
  await mount("year");
  button("Previous year", activity().querySelector(".year-content")!).click();
  const summary = () => activity().querySelector(".year-content")!;
  await vi.waitFor(() => expect(metrics(summary()).Viewings).toBe("0"));
  delayed();
  await vi.waitFor(() =>
    expect(yearlyReads().map((c) => c.year)).toContain(2026),
  );
  expect(summary().querySelector(".year-bar h2")?.textContent).toContain(
    "2025",
  );
  expect(metrics(summary()).Viewings).toBe("0");
});
async function yearMonths() {
  return vi.waitFor(() => {
    const months =
      activity().querySelectorAll<HTMLButtonElement>("button.month");
    expect(months).toHaveLength(12);
    return months;
  });
}
function hover(target: Element, pointerType = "mouse") {
  target.dispatchEvent(
    new PointerEvent("pointerover", { bubbles: true, pointerType }),
  );
}
function preview() {
  return activity().querySelector<HTMLElement>("#year-preview");
}
function press(target: EventTarget, key: string) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, composed: true }),
  );
}
it("loads one filtered month on hover and reuses it for the day's cover, movie facts and viewing history", async () => {
  transport.options.library_enabled = true;
  journal.scope = { ...journal.scope, library_enabled: true };
  const first = transport.records[0];
  const title = transport.libraryTitles[2];
  title.artwork_key = "fictional-chosen-cover";
  transport.viewingLinks.set(first.id, title.id);
  const monthsRead = vi.spyOn(journal.client, "calendarMonth");
  const detailsRead = vi.spyOn(journal.client, "calendarDetails");
  await mount("year");
  const october = (await yearMonths())[9];
  expect(monthsRead).not.toHaveBeenCalled();
  hover(october.querySelector(".month-head")!);
  await vi.waitFor(() =>
    expect(preview()?.querySelectorAll("li")).toHaveLength(3),
  );
  expect(
    [...preview()!.querySelectorAll("li")].map((item) => item.textContent),
  ).toEqual(transport.records.map((row) => row.title));
  expect(detailsRead).not.toHaveBeenCalled();
  hover(october.querySelector('[data-day="2026-10-24"]')!);
  await vi.waitFor(() =>
    expect(
      preview()?.querySelector(".preview-metadata")?.textContent,
    ).toContain("PG"),
  );
  const popup = preview()!;
  expect(
    october.querySelector("[data-preview]")?.getAttribute("data-day"),
  ).toBe("2026-10-24");
  expect(popup.textContent).toContain(first.title);
  expect(popup.textContent).toContain("2025");
  expect(popup.textContent).toContain("1h 50m");
  expect(popup.textContent).toContain("Ended");
  expect(popup.textContent).not.toContain(title.synopsis);
  expect(popup.textContent).not.toContain(first.notes);
  expect(popup.querySelector("kaleidescape-library-cover")).toHaveProperty(
    "artworkKey",
    title.artwork_key,
  );
  const choice = popup.querySelector("select")!;
  expect(choice.options).toHaveLength(3);
  choice.value = "1";
  choice.dispatchEvent(new Event("change"));
  await vi.waitFor(() =>
    expect(popup.querySelector(".preview-metadata")?.textContent).toContain(
      transport.records[1].title,
    ),
  );
  expect(popup.querySelector(".viewing-facts")?.textContent).toContain(
    "Partial",
  );
  expect(popup.querySelector(".viewing-facts")?.textContent).not.toContain(
    "Ended",
  );
  expect(popup.textContent).toContain("0h 28m");
  expect(monthsRead).toHaveBeenCalledTimes(1);
  expect(detailsRead).toHaveBeenCalledTimes(1);
  press(window, "Escape");
  await vi.waitFor(() => expect(preview()).toBeNull());
  expect(yearlyReads()).toHaveLength(1);
});

it("keeps one keyboard stop per month and touch opens the calendar directly", async () => {
  const monthsRead = vi.spyOn(journal.client, "calendarMonth");
  journal.context.status = "partial";
  await mount("year");
  const months = await yearMonths();
  const october = months[9];
  months[0].focus();
  await vi.waitFor(() =>
    expect(preview()?.textContent).toContain("No matching viewings"),
  );
  expect(monthsRead).not.toHaveBeenCalled();
  october.focus();
  await vi.waitFor(() =>
    expect(preview()?.querySelector("ul")?.textContent).toContain(
      transport.records[1].title,
    ),
  );
  expect(preview()!.querySelectorAll("li")).toHaveLength(1);
  expect(monthsRead.mock.calls[0].slice(3)).toEqual([
    "",
    "partial",
    true,
    undefined,
  ]);
  press(october, "ArrowRight");
  await vi.waitFor(() =>
    expect(preview()?.querySelector(".viewing-facts")?.textContent).toContain(
      "Partial",
    ),
  );
  press(october, "ArrowLeft");
  await vi.waitFor(() => expect(preview()?.querySelector("ul")).toBeTruthy());
  press(october, "Escape");
  await vi.waitFor(() => expect(preview()).toBeNull());
  const january = months[0];
  hover(january, "touch");
  january.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }),
  );
  january.focus();
  january.click();
  await vi.waitFor(() =>
    expect(calendar().shadowRoot?.textContent).toContain("January 2026"),
  );
  expect(preview()).toBeNull();
});

it("discards an outstanding month preview when the year changes", async () => {
  const original = journal.client.calendarMonth.bind(journal.client);
  let release!: () => void;
  vi.spyOn(journal.client, "calendarMonth").mockImplementationOnce(
    async (...params) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return original(...params);
    },
  );
  await mount("year");
  const october = (await yearMonths())[9];
  october.focus();
  await vi.waitFor(() => expect(release).toBeTypeOf("function"));
  button("Previous year", activity().querySelector(".year-content")!).click();
  await vi.waitFor(() =>
    expect(activity().querySelector(".months")?.textContent).toContain(
      "October",
    ),
  );
  release();
  await journal.updateComplete;
  await vi.waitFor(() =>
    expect(activity().querySelector(".year-bar h2")?.textContent).toContain(
      "2025",
    ),
  );
  expect(preview()).toBeNull();
  const empty = (await yearMonths())[9];
  empty.focus();
  await vi.waitFor(() =>
    expect(preview()?.textContent).toContain("No matching viewings"),
  );
  expect(preview()?.textContent).not.toContain(transport.records[0].title);
});
it("keeps a late movie detail response out of the next filtered preview", async () => {
  journal.scope = { ...journal.scope, library_enabled: true };
  transport.options.library_enabled = true;
  transport.viewingLinks.set(
    transport.records[0].id,
    transport.libraryTitles[2].id,
  );
  const client = journal.client;
  const original = client.calendarDetails.bind(client);
  let release!: () => void;
  const read = vi
    .spyOn(client, "calendarDetails")
    .mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return original(...args);
    });
  await mount("year");
  const october = (await yearMonths())[9];
  october.focus();
  await vi.waitFor(() => expect(preview()?.querySelector("li")).toBeTruthy());
  press(october, "ArrowRight");
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  button("Journal filters").click();
  await journal.updateComplete;
  const status = journal.querySelector<HTMLSelectElement>(
    '[name="filter_status"]',
  )!;
  status.value = "partial";
  status.dispatchEvent(new Event("change"));
  await vi.waitFor(() =>
    expect(
      activity().querySelectorAll(".month")[9]?.getAttribute("data-count"),
    ).toBe("1"),
  );
  const filtered = (await yearMonths())[9];
  hover(filtered.querySelector("[data-day]")!);
  await vi.waitFor(() =>
    expect(preview()?.querySelector(".viewing-facts")).toBeTruthy(),
  );
  release();
  await read.mock.results[0].value;
  await journal.querySelector<JournalActivity>("kaleidescape-journal-activity")!
    .updateComplete;
  expect(preview()?.textContent).toContain(transport.records[1].title);
  expect(preview()?.textContent).not.toContain("PG");
});
