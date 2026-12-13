/** One filtered annual result drives both the miniature calendars and Insights. */
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import type {
  JournalClient,
  JournalInfo,
  JournalMonthStats,
  JournalYear,
} from "../core/api";
import { errorCode, errorMessage } from "../core/api";
import { counted } from "../core/text";
import { actionIcon } from "./action-icons";
import { closeButton, dismissBackdrop } from "./dialog";
import { dayKey } from "./journal-calendar";
import { watchedTime } from "./journal-view";
import { JournalYearPreview, yearPreviewStyles } from "./journal-year-preview";
import { moviePreviewStyles } from "./movie-preview";
import { styles } from "./styles";

const weekdayNames = Array.from({ length: 7 }, (_, index) =>
  new Date(2023, 0, index + 1).toLocaleString(undefined, { weekday: "narrow" }),
);
const monthNames = new Intl.DateTimeFormat(undefined, { month: "long" });
const shortMonthNames = new Intl.DateTimeFormat(undefined, { month: "short" });

function viewings(month: JournalMonthStats) {
  return month.completed + month.partial;
}
function monthName(year: number, index: number, short = false) {
  return (short ? shortMonthNames : monthNames).format(
    new Date(year, index, 1),
  );
}
function metrics(data: JournalYear, insights = false) {
  const total = data.months.reduce(
    (sum, m) => ({
      completed: sum.completed + m.completed,
      partial: sum.partial + m.partial,
      watched_seconds: sum.watched_seconds + m.watched_seconds,
    }),
    { completed: 0, partial: 0, watched_seconds: 0 },
  );
  const count = viewings(total);
  return html`<dl class="metrics">
      ${[
        ["Viewings", count],
        ["Watch time", watchedTime(total.watched_seconds)],
        ["Completed", total.completed],
        ["Partial", total.partial],
        ...(insights
          ? [
              [
                "Completion rate",
                count ? `${Math.round((total.completed * 100) / count)}%` : "—",
              ],
              [
                data.unidentified_viewings
                  ? "Identified movies"
                  : "Unique movies",
                data.unique_movies,
              ],
            ]
          : []),
      ].map(
        ([label, value]) =>
          html`<div>
            <dt>${label}</dt>
            <dd>${value}</dd>
          </div>`,
      )}
    </dl>
    ${insights && data.unidentified_viewings ? html`<p class="muted">${counted(data.unidentified_viewings, "viewing")} without a linked movie. Only linked movies contribute to the unique count.</p>` : nothing}`;
}
function chart(data: JournalYear, time: boolean) {
  const values = data.months.map((m) =>
    time ? m.watched_seconds / 3600 : viewings(m),
  );
  const max = Math.max(1, Math.ceil(Math.max(...values)));
  return html`<figure>
    <figcaption>
      ${time ? "Recorded watch time (hours)" : "Viewing records by month"}
    </figcaption>
    <div class="chart">
      <div class="axis" aria-hidden="true">
        <span>${max}</span><span>0</span>
      </div>
      <ol>
        ${values.map((v, i) => {
          const label = `${monthName(data.year, i)} · ${time ? watchedTime(data.months[i].watched_seconds) : counted(v, "viewing")}`;
          return html`<li title=${label} aria-label=${label} tabindex="0">
            <span class="bar-track" aria-hidden="true"
              ><i style=${`height:${(100 * v) / max}%`}></i></span
            ><small aria-hidden="true">${monthName(data.year, i, true)}</small
            ><span class="tooltip">${label}</span>
          </li>`;
        })}
      </ol>
    </div>
  </figure>`;
}
export class JournalActivity extends LitElement {
  static properties = {
    client: { attribute: false },
    scope: { attribute: false },
    year: { type: Number },
    visible: { type: Boolean },
    query: {},
    status: {},
    fuzzy: { type: Boolean },
    titleId: {},
    movieTitle: {},
  };
  static styles = [
    styles,
    moviePreviewStyles,
    yearPreviewStyles,
    css`
      :host {
        display: block;
        min-height: 0;
        container: journal-activity / inline-size;
      }
      .year-content {
        padding: 8px clamp(10px, 2cqi, 24px) 16px;
      }
      .year-bar {
        display: flex;
        gap: 8px;
        align-items: center;
      }
      .year-bar h2 {
        margin: 0;
        font-size: clamp(17px, 2cqi, 23px);
      }
      .year-bar button {
        width: 44px;
        height: 44px;
        padding: 10px;
        background: transparent;
        border: 0;
      }
      svg {
        width: 20px;
        height: 20px;
      }
      .metrics {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(120px, 45%), 1fr));
        gap: 8px;
        margin: 10px 0 16px;
      }
      .metrics > div {
        background: var(--surface);
        border: 1px solid var(--line);
        padding: 8px 12px;
        border-radius: 8px;
      }
      dt,
      .month-count {
        color: var(--muted);
        font-size: 12px;
      }
      dd {
        margin: 4px 0 0;
        font-size: clamp(16px, 2cqi, 24px);
        font-weight: 650;
      }
      .months {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 10px;
      }
      .month {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 8px;
        padding: 12px;
      }
      .month:is(:hover, :focus-visible) {
        border-color: var(--accent);
      }
      .month:active {
        background: var(--secondary-background-color);
      }
      .month-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 6px;
      }
      .month-grid {
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
        gap: 3px;
      }
      .weekday {
        color: var(--muted);
        font-size: 10px;
      }
      .day {
        background: var(--secondary-background-color);
        font-size: 10px;
        line-height: 1.7;
        border-radius: 3px;
      }
      .day[data-level="1"] {
        background: color-mix(in srgb, var(--accent) 33%, var(--surface));
      }
      .day[data-level="2"] {
        background: color-mix(in srgb, var(--accent) 60%, var(--surface));
        color: #08141a;
      }
      .day[data-level="3"] {
        background: var(--accent);
        color: #08141a;
        font-weight: 700;
      }
      .day[data-preview] {
        outline: 2px solid var(--primary-text-color);
        outline-offset: -2px;
      }
      .insights {
        width: min(820px, calc(100% - 24px));
        padding: 0;
        overflow: hidden;
      }
      .insights:modal {
        display: flex;
        flex-direction: column;
      }
      .insights > .card-head {
        flex: none;
        margin: 0;
        padding: 10px 16px;
        position: static;
        border-bottom: 1px solid var(--line);
      }
      .insights-body {
        padding: 12px 16px;
        overflow: auto;
        overscroll-behavior: contain;
      }
      figure {
        margin: 20px 0;
      }
      figcaption {
        font-weight: 600;
        margin-bottom: 12px;
      }
      .chart {
        display: flex;
        gap: 6px;
      }
      .axis {
        display: flex;
        flex-flow: column;
        justify-content: space-between;
        color: var(--muted);
        font-size: 11px;
        padding-bottom: 20px;
      }
      ol {
        flex: 1;
        display: grid;
        grid-template-columns: repeat(12, minmax(0, 1fr));
        gap: 3px;
        list-style: none;
        margin: 0;
        padding: 0;
      }
      li {
        position: relative;
        text-align: center;
      }
      li small {
        font-size: clamp(9px, 1.5cqi, 12px);
      }
      .bar-track {
        display: flex;
        align-items: end;
        justify-content: center;
        height: 90px;
        border-block: 1px solid var(--line);
      }
      .bar-track i {
        width: 68%;
        background: var(--accent);
        border-radius: 3px 3px 0 0;
      }
      .tooltip {
        display: none;
        position: absolute;
        bottom: 100%;
        inset-inline-start: 0;
        z-index: 1;
        white-space: nowrap;
        background: var(--surface);
        border: 1px solid var(--line);
        border-radius: 5px;
        padding: 5px;
      }
      li:nth-child(n + 7) .tooltip {
        inset-inline: auto 0;
      }
      li:hover .tooltip,
      li:focus-visible .tooltip {
        display: block;
      }
      @container journal-activity (max-width:750px) {
        .months {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      @container journal-activity (max-width:430px) {
        .months {
          grid-template-columns: 1fr;
        }
      }
    `,
  ];
  client?: JournalClient;
  scope?: JournalInfo;
  year = new Date().getFullYear();
  visible = false;
  query = "";
  status = "";
  fuzzy = true;
  titleId?: string;
  movieTitle?: string;
  private preview = new JournalYearPreview(this);
  private insightsYear?: number;
  private cache = new Map<number, JournalYear>();
  private key = "";
  private bound?: JournalClient;
  private request = 0;
  private loadingYear?: number;
  private error = "";
  private get activeYear() {
    return this.insightsYear ?? this.year;
  }
  protected willUpdate(changed: PropertyValues<this>) {
    const key = JSON.stringify([
      this.scope?.entry_id,
      this.scope?.dataset_id,
      this.scope?.revision,
      this.scope?.library_enabled,
      this.scope?.permissions.edit,
      this.query,
      this.status,
      this.fuzzy,
      this.titleId,
    ]);
    if (this.key !== key || this.bound !== this.client) {
      this.invalidate();
      this.key = key;
      this.bound = this.client;
    } else if (
      changed.has("year") ||
      (changed.has("visible") && !this.visible)
    ) {
      this.preview.reset();
    }
    if (this.visible || this.insightsYear !== undefined) {
      if (
        this.loadingYear !== this.activeYear &&
        !this.cache.has(this.activeYear)
      )
        void this.load(this.activeYear);
    }
  }
  private invalidate() {
    this.preview.reset();
    this.request++;
    this.loadingYear = undefined;
    this.error = "";
    this.cache.clear();
  }
  refresh() {
    this.invalidate();
    this.requestUpdate();
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    this.invalidate();
    this.insightsYear = undefined;
  }
  private async load(year: number) {
    if (!this.client || !this.scope) return;
    const request = ++this.request;
    this.loadingYear = year;
    this.error = "";
    try {
      const data = await this.client.journalYear(
        this.scope,
        year,
        this.query,
        this.status,
        this.fuzzy,
        this.titleId,
      );
      if (request !== this.request) return;
      if (this.cache.size >= 4)
        this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(year, data);
    } catch (error) {
      if (request !== this.request) return;
      this.error = errorMessage(error);
      if (errorCode(error) === "unauthorized")
        this.dispatchEvent(
          new CustomEvent("access-denied", { bubbles: true, composed: true }),
        );
    } finally {
      if (request === this.request) this.requestUpdate();
    }
  }
  async openInsights(year: number) {
    this.preview.close();
    this.insightsYear = year;
    this.requestUpdate();
    await this.updateComplete;
    this.renderRoot.querySelector("dialog")?.showModal();
  }
  private yearBar(insights = false) {
    const year = insights ? this.activeYear : this.year;
    const move = (delta: number) => {
      if (insights) {
        this.insightsYear = year + delta;
        this.requestUpdate();
      } else
        this.dispatchEvent(
          new CustomEvent("journal-year", { detail: year + delta }),
        );
    };
    return html`<div class="year-bar">
      <button
        aria-label="Previous year"
        ?disabled=${year <= 100}
        @click=${() => move(-1)}
      >
        ${actionIcon("previous")}
      </button>
      <h2 aria-live="polite">${year} viewing history</h2>
      <button
        aria-label="Next year"
        ?disabled=${year >= 9998}
        @click=${() => move(1)}
      >
        ${actionIcon("next")}
      </button>
    </div>`;
  }
  private month(data: JournalYear, index: number) {
    const year = data.year,
      first = new Date(year, index, 1),
      length = new Date(year, index + 1, 0).getDate();
    const name = monthName(year, index),
      count = viewings(data.months[index]);
    return html`<button
      type="button"
      class="month"
      data-count=${count}
      aria-describedby=${this.preview.describedBy(first)}
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
      @pointerover=${(event: PointerEvent) => this.preview.pointer(event, first)}
      @pointerdown=${this.preview.pointerDown}
      @pointerleave=${this.preview.leave}
      @focus=${(event: FocusEvent) => this.preview.focus(event, first)}
      @blur=${this.preview.leave}
      @keydown=${(event: KeyboardEvent) => this.preview.keys(event, first)}
      aria-label=${`Open ${name} ${year} calendar, ${counted(count, "viewing")}`}
      @click=${() => {
        this.preview.close();
        this.dispatchEvent(new CustomEvent("journal-month", { detail: first }));
      }}
    >
      <span class="month-head"
        ><strong>${name}</strong><span class="month-count">${count}</span></span
      >
      <span class="month-grid" aria-hidden="true"
        >${weekdayNames.map((label) => html`<span class="weekday">${label}</span>`)}
        ${Array.from({ length: first.getDay() }, () => html`<span></span>`)}
        ${Array.from({ length }, (_, i) => {
          const key = dayKey(new Date(year, index, i + 1));
          const n = data.days[key] ?? 0;
          return html`<span
            class="day"
            data-level=${Math.min(3, n)}
            data-day=${n ? key : nothing}
            ?data-preview=${this.preview.activeDay === key}
            >${i + 1}</span
          >`;
        })}</span
      >
    </button>`;
  }
  private state() {
    return this.error
      ? html`<p class="error" role="alert">
          ${this.error}
          <button @click=${() => this.refresh()}>Retry year</button>
        </p>`
      : html`<p role="status">Loading viewing history…</p>`;
  }
  protected render() {
    const year = this.cache.get(this.year),
      insights =
        this.insightsYear === undefined
          ? undefined
          : this.cache.get(this.insightsYear);
    return html`${
        this.visible
          ? html`<section class="year-content">
              ${this.yearBar()}${
                year
                  ? html`${metrics(year)}${!Object.keys(year.days).length && !year.months.some(viewings) ? html`<p class="muted">No viewings match this year.</p>` : nothing}
                      <div class="months">
                        ${year.months.map((_, i) => this.month(year, i))}
                      </div>`
                  : this.state()
              }
              ${this.preview.render()}
            </section>`
          : nothing
      }
      <dialog
        class="database-dialog insights"
        aria-labelledby="insights-title"
        @click=${dismissBackdrop}
        @close=${() => {
          this.insightsYear = undefined;
          this.requestUpdate();
        }}
      >
        <div class="card-head">
          <h2 id="insights-title">Viewing insights</h2>
          ${closeButton(() => this.renderRoot.querySelector("dialog")?.close())}
        </div>
        <div class="insights-body" ?hidden=${this.insightsYear === undefined}>
          ${this.yearBar(true)}${this.query || this.status || this.movieTitle ? html`<p class="muted">Filtered by ${[this.movieTitle, this.query, this.status].filter(Boolean).join(" · ")}</p>` : nothing}
          ${insights ? html`${metrics(insights, true)}${chart(insights, false)}${chart(insights, true)}` : this.insightsYear !== undefined ? this.state() : nothing}
        </div>
      </dialog>`;
  }
}
if (!customElements.get("kaleidescape-journal-activity"))
  customElements.define("kaleidescape-journal-activity", JournalActivity);
