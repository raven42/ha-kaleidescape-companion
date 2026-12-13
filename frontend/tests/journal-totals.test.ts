import { expect, it } from "vitest";
import { html, render } from "lit";
import { journalTotals } from "../src/ui/journal-view";
import { info } from "./fixture";

it("shows the selected month, yearly and all-time totals, respecting every visibility choice", () => {
  const target = document.createElement("div");
  const calendar = {
    month: "November 2026",
    monthName: "November",
    count: 1,
    watchedSeconds: 5400,
    loading: false,
    error: "",
    empty: false,
  };
  const totals = {
    ...info,
    viewing_count: 8,
    watched_seconds: 36000,
    year_viewing_count: 3,
    year_watched_seconds: 10800,
  };
  for (let bits = 0; bits < 8; bits++) {
    const options = {
      calendar_show_month: !!(bits & 1),
      calendar_show_year: !!(bits & 2),
      calendar_show_total: !!(bits & 4),
    };
    render(html`${journalTotals(totals, calendar, true, options)}`, target);
    const spans = [...target.querySelectorAll(".calendar-totals > span")].map(
      (span) => span.textContent!.replace(/\s+/g, " ").trim(),
    );
    expect(spans).toEqual([
      ...(options.calendar_show_month ? ["November: 1"] : []),
      ...(options.calendar_show_year ? ["Year: 3"] : []),
      ...(options.calendar_show_total ? ["Total: 8"] : []),
    ]);
    expect(
      target.querySelector(".calendar-totals")?.getAttribute("style") ?? "",
    ).toContain(spans.length ? `repeat(${spans.length},` : "");
  }
  render(html`${journalTotals(info, undefined, true)}`, target);
  expect(target.textContent!.replace(/\s+/g, " ")).toContain(
    "Selected Month: —",
  );
});
