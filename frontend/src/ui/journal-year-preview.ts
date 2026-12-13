/** On-demand viewing previews for the miniature month calendars. */
import { css, html, nothing } from "lit";
import type { CalendarMovie, CalendarViewing } from "../core/api";
import { errorCode, errorMessage } from "../core/api";
import { CoverQueue } from "../library/cover";
import type { JournalActivity } from "./journal-activity";
import { calendarDays, dayKey, monthBounds } from "./journal-calendar";
import { watchedTime } from "./journal-view";
import { HoverGate, placePreview, previewHeading } from "./movie-preview";

const dateTime = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const monthYear = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
});
const longDate = new Intl.DateTimeFormat(undefined, {
  month: "long",
  day: "numeric",
  year: "numeric",
});

export class JournalYearPreview {
  private gate = new HoverGate<CalendarViewing[]>();
  private monthRead?: { start: string; rows: Promise<CalendarViewing[]> };
  private movies = new Map<string, Promise<CalendarMovie | null>>();
  private covers = new CoverQueue();
  private anchor?: HTMLButtonElement;
  private day?: string;
  private date?: Date;
  private rows?: CalendarViewing[];
  private index = 0;
  private movie: CalendarMovie | null = null;
  private error = "";
  private closeTimer?: ReturnType<typeof setTimeout>;
  private pointerFocus?: EventTarget | null;
  private scrollRoot?: Node;

  constructor(private host: JournalActivity) {
    host.addController({
      hostUpdated: () => this.position(),
      hostConnected: () => {
        window.addEventListener("keydown", this.escape);
        window.addEventListener("resize", this.close);
        this.scrollRoot = host.getRootNode();
        this.scrollRoot.addEventListener("scroll", this.scrolled, true);
        window.addEventListener("scroll", this.scrolled, true);
      },
      hostDisconnected: () => {
        window.removeEventListener("keydown", this.escape);
        window.removeEventListener("resize", this.close);
        window.removeEventListener("scroll", this.scrolled, true);
        this.scrollRoot?.removeEventListener("scroll", this.scrolled, true);
      },
    });
  }
  private get popup() {
    return this.host.renderRoot.querySelector<HTMLElement>("#year-preview");
  }
  private position() {
    const popup = this.popup;
    if (!popup || !this.anchor?.isConnected) return;
    if (popup.showPopover && !popup.matches(":popover-open"))
      popup.showPopover();
    placePreview(popup, this.anchor);
  }
  private scrolled = (event: Event) => {
    if (this.anchor && !event.composedPath().includes(this.popup!))
      this.close();
  };
  private escape = (event: KeyboardEvent) => {
    if (event.key === "Escape" && this.anchor) {
      if (this.popup?.contains(this.host.shadowRoot?.activeElement ?? null)) {
        this.anchor.focus({ preventScroll: true });
      }
      this.close();
    }
  };
  close = () => {
    clearTimeout(this.closeTimer);
    this.gate.cancel();
    if (!this.anchor) return;
    this.anchor = undefined;
    this.day = undefined;
    this.rows = undefined;
    this.error = "";
    this.movie = null;
    this.host.requestUpdate();
  };
  reset() {
    this.close();
    this.monthRead = undefined;
    this.movies.clear();
    this.covers.cache.dispose();
    this.covers = new CoverQueue();
  }
  leave = () => {
    if (!this.rows && !this.error) return this.close();
    clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => {
      if (!this.popup?.contains(this.host.shadowRoot?.activeElement ?? null))
        this.close();
    }, 150);
  };
  private stay = () => clearTimeout(this.closeTimer);

  get activeDay() {
    return this.rows ? this.day : undefined;
  }
  describedBy(anchorMonth: Date) {
    return (this.rows || this.error) &&
      this.date?.getTime() === anchorMonth.getTime()
      ? "year-preview"
      : nothing;
  }
  pointer(event: PointerEvent, first: Date) {
    if (event.pointerType === "touch") return;
    const button = event.currentTarget as HTMLButtonElement;
    const day = (event.target as Element).closest<HTMLElement>("[data-day]")
      ?.dataset.day;
    this.show(button, first, day);
  }
  pointerDown = (event: PointerEvent) => {
    this.pointerFocus = event.currentTarget;
    this.close();
  };
  focus(event: FocusEvent, first: Date) {
    if (this.pointerFocus !== event.currentTarget)
      this.show(
        event.currentTarget as HTMLButtonElement,
        first,
        undefined,
        false,
      );
    this.pointerFocus = undefined;
  }
  keys(event: KeyboardEvent, first: Date) {
    const button = event.currentTarget as HTMLButtonElement;
    this.pointerFocus = undefined;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const days = [...button.querySelectorAll<HTMLElement>("[data-day]")].map(
        (el) => el.dataset.day!,
      );
      if (!days.length) return;
      event.preventDefault();
      const choices = [undefined, ...days];
      const index = choices.indexOf(this.day);
      const step = event.key === "ArrowRight" ? 1 : -1;
      this.show(
        button,
        first,
        choices[(index + step + choices.length) % choices.length],
        false,
      );
    } else if (
      (event.key === "ArrowDown" || event.key === "ArrowUp") &&
      this.day &&
      this.rows?.length
    ) {
      event.preventDefault();
      const n = this.rows.length;
      this.select((this.index + (event.key === "ArrowDown" ? 1 : -1) + n) % n);
    }
  }
  private readMonth(first: Date) {
    const { client, scope, query, status, fuzzy, titleId } = this.host;
    const [start, end] = monthBounds(first);
    if (this.monthRead?.start !== start) {
      this.movies.clear();
      const rows = client!
        .calendarMonth(scope!, start, end, query, status, fuzzy, titleId)
        .then((result) => result.items)
        .catch((error: unknown) => {
          if (this.monthRead?.rows === rows) this.monthRead = undefined;
          throw error;
        });
      this.monthRead = { start, rows };
    }
    return this.monthRead.rows;
  }
  private show(
    button: HTMLButtonElement,
    first: Date,
    day?: string,
    hover = true,
  ) {
    this.stay();
    if (this.anchor === button && this.day === day) return;
    this.close();
    this.anchor = button;
    this.date = first;
    this.day = day;
    const populated =
      !!button.querySelector("[data-day]") || Number(button.dataset.count) > 0;
    this.gate.start(
      () => (populated ? this.readMonth(first) : Promise.resolve([])),
      (rows) => {
        const month = dayKey(first).slice(0, 7);
        this.rows = rows
          .filter((row) => {
            const days = calendarDays(row);
            if (day) return days.some((d) => d.day === day);
            const stamp =
              row.status === "completed"
                ? (row.ended_at ?? row.completed_at)
                : null;
            return (
              dayKey(new Date(stamp ?? row.started_at)).startsWith(month) ||
              days.some((d) => d.day.startsWith(month))
            );
          })
          .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
        this.select(0);
      },
      (error) => this.fail(error),
      hover,
      325,
    );
  }
  private fail(error: unknown) {
    if (errorCode(error) === "unauthorized") {
      this.reset();
      this.host.dispatchEvent(
        new CustomEvent("access-denied", { bubbles: true, composed: true }),
      );
    } else {
      this.error = errorMessage(error);
      this.host.requestUpdate();
    }
  }
  private select(index: number) {
    this.index = index;
    this.movie = null;
    this.host.requestUpdate();
    const row = this.rows?.[index];
    if (
      !this.day ||
      !row?.library_title_id ||
      !this.host.scope?.library_enabled
    )
      return;
    let read = this.movies.get(row.id);
    if (!read) {
      read = this.host
        .client!.calendarDetails(this.host.scope, row.id)
        .then((result) => result.movie);
      this.movies.set(row.id, read);
    }
    const rows = this.rows;
    void read.then(
      (movie) => {
        if (this.rows !== rows || this.index !== index) return;
        this.movie = movie;
        this.host.requestUpdate();
      },
      (error: unknown) => {
        if (this.movies.get(row.id) === read) this.movies.delete(row.id);
        if (
          this.rows === rows &&
          this.index === index &&
          errorCode(error) === "unauthorized"
        )
          this.fail(error);
      },
    );
  }
  private dayCard(row: CalendarViewing) {
    const artwork = html`<kaleidescape-library-cover
      .client=${this.host.client}
      .scope=${this.host.scope}
      .queue=${this.covers}
      .artworkKey=${this.movie?.artwork_key ?? row.artwork_key}
      .title=${row.title}
    ></kaleidescape-library-cover>`;
    const end = row.ended_at ?? row.completed_at;
    return html`${previewHeading(row.title, this.movie, row.duration_seconds, this.movie?.year, artwork)}
      <dl class="viewing-facts">
        <div>
          <dt>Status</dt>
          <dd>${row.status === "completed" ? "Completed" : "Partial"}</dd>
        </div>
        <div>
          <dt>Started</dt>
          <dd>${dateTime.format(new Date(row.started_at))}</dd>
        </div>
        ${
          end
            ? html`<div>
                <dt>Ended</dt>
                <dd>${dateTime.format(new Date(end))}</dd>
              </div>`
            : nothing
        }
        <div>
          <dt>Total watched</dt>
          <dd>${watchedTime(row.watched_seconds)}</dd>
        </div>
      </dl>`;
  }
  render() {
    if ((!this.rows && !this.error) || !this.date || !this.anchor)
      return nothing;
    const rows = this.rows ?? [];
    const date = this.day
      ? new Date(
          this.date.getFullYear(),
          this.date.getMonth(),
          Number(this.day.slice(-2)),
        )
      : this.date;
    return html`<aside
      id="year-preview"
      class="movie-preview list-preview"
      ?data-month=${!this.day}
      popover="manual"
      aria-labelledby="preview-period"
      @pointerenter=${this.stay}
      @pointerleave=${this.leave}
      @focusin=${this.stay}
      @focusout=${this.leave}
    >
      <strong id="preview-period"
        >${(this.day ? longDate : monthYear).format(date)}</strong
      >
      ${
        this.error
          ? html`<p role="status">${this.error}</p>`
          : !rows.length
            ? html`<p>No matching viewings.</p>`
            : this.day
              ? html` ${
                  rows.length > 1
                    ? html`<select
                        aria-label="Viewing on this day"
                        .value=${String(this.index)}
                        @change=${(ev: Event) => this.select(Number((ev.target as HTMLSelectElement).value))}
                      >
                        ${rows.map((row, i) => html`<option value=${i} ?selected=${i === this.index}>${i + 1} of ${rows.length} · ${row.title}</option>`)}
                      </select>`
                    : nothing
                }
                ${this.dayCard(rows[this.index])}`
              : html`<ul>
                  ${rows.map((row) => html`<li>${row.title}</li>`)}
                </ul>`
      }
    </aside>`;
  }
}
export const yearPreviewStyles = css`
  #year-preview {
    inset: auto;
    margin: 0;
    box-sizing: border-box;
    overscroll-behavior: contain;
  }
  #year-preview[data-month] {
    width: min(16rem, calc(100vw - 24px));
  }
  #preview-period {
    display: block;
    margin-bottom: 8px;
  }
  #year-preview ul {
    margin: 0;
    padding-inline-start: 20px;
    max-height: 16rem;
    overflow-y: auto;
  }
  #year-preview li {
    text-align: start;
  }
  #year-preview select {
    width: 100%;
    margin-bottom: 8px;
  }
  #year-preview .preview-poster {
    flex-basis: 76px;
  }
  #year-preview kaleidescape-library-cover {
    height: 100%;
  }
  .viewing-facts {
    display: grid;
    gap: 3px;
    margin: 8px 0 0;
    padding-top: 6px;
    border-top: 1px solid var(--line);
  }
  .viewing-facts > div {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .viewing-facts dd {
    margin: 0;
    font: inherit;
  }
`;
