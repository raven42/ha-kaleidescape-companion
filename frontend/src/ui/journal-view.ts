/** Shared presentation of the household-safe viewing fields. */
import { css, html, nothing } from "lit";
import type { JournalInfo } from "../core/api";

export interface CalendarStatus {
  month: string;
  monthStart?: Date;
  monthName?: string;
  count?: number;
  watchedSeconds?: number;
  loading: boolean;
  error: string;
  empty: boolean;
}
export interface CalendarTotalsVisibility {
  calendar_show_month: boolean;
  calendar_show_year: boolean;
  calendar_show_total: boolean;
}
export const defaultCalendarTotals: CalendarTotalsVisibility = {
  calendar_show_month: true,
  calendar_show_year: true,
  calendar_show_total: true,
};
export function watchedTime(seconds = 0) {
  const minutes = Math.floor(seconds / 60);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
export function journalTotals(
  info?: JournalInfo | null,
  calendar?: CalendarStatus,
  calendarView = !!calendar,
  visibility: CalendarTotalsVisibility = defaultCalendarTotals,
) {
  if (calendarView) {
    const sections = [
      visibility.calendar_show_month
        ? html`<span title="All viewings attributed to the selected month"
            >${calendar?.monthName ?? calendar?.month ?? "Selected Month"}:
            ${calendar?.count ?? "—"}</span
          >`
        : nothing,
      visibility.calendar_show_year
        ? html`<span title="All viewings in the current year to date"
            >Year: ${info?.year_viewing_count ?? "—"}</span
          >`
        : nothing,
      visibility.calendar_show_total
        ? html`<span title="All viewings across the Journal"
            >Total: ${info?.viewing_count ?? "—"}</span
          >`
        : nothing,
    ].filter((section) => section !== nothing);
    return sections.length
      ? html`<div
          class="calendar-totals"
          style=${`grid-template-columns: repeat(${sections.length}, minmax(0, 1fr))`}
        >
          ${sections}
        </div>`
      : nothing;
  }
  return html`<span
    >Total Viewings ${info?.viewing_count ?? 0} · Watched Time
    ${watchedTime(info?.watched_seconds)}</span
  >`;
}
export function calendarNotice(
  state: CalendarStatus | undefined,
  retry: () => void,
) {
  if (!state) return nothing;
  return state.error
    ? html`<span class="error" role="alert"
        >${state.error} <button @click=${retry}>Retry month</button></span
      >`
    : state.loading
      ? html`<span role="status">Loading month…</span>`
      : state.empty
        ? html`<span class="calendar-empty-notice" role="status"
            >No viewings match this month</span
          >`
        : nothing;
}

export const calendarTotalsStyles = css`
  .calendar-totals {
    display: grid;
    width: 100%;
    gap: 8px;
  }
  .calendar-totals > span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .calendar-totals > span:last-child:not(:first-child) {
    text-align: right;
  }
  .calendar-totals > span:nth-child(2):not(:last-child) {
    text-align: center;
  }
  .journal-calendar-mode .entries-footer {
    flex-wrap: wrap;
  }
  @media (max-width: 700px) {
    .calendar-empty-notice {
      display: none;
    }
  }
`;
