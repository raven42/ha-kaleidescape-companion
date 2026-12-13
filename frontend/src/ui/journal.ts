/** The household and Advanced panels share one Journal and separate mutation controls. */
import { LitElement, html, nothing, type TemplateResult } from "lit";
import { html as staticHtml, literal } from "lit/static-html.js";
import { repeat } from "lit/directives/repeat.js";
import type {
  JournalClient,
  JournalInfo,
  JournalMode,
  Session,
  Viewing,
  ViewingSummary,
} from "../core/api";
import { errorCode, errorMessage } from "../core/api";
import { counted } from "../core/text";
import { applicationNavigation, ToolbarPopovers } from "./app-navigation";
import { toolbarSearch, viewSelector } from "./browse-toolbar";
import { actionIcon } from "./action-icons";
import { closeButton, dismissBackdrop } from "./dialog";
import "./journal-activity";
import type { JournalActivity } from "./journal-activity";
import { calendarMonth, JournalCalendar } from "./journal-calendar";
import "./journal-options";
import type { JournalOptions, JournalOptionsValue } from "./journal-options";
import {
  calendarNotice,
  journalTotals,
  type CalendarStatus,
} from "./journal-view";
import "./viewing-library";
import type { ViewingLibrary } from "./viewing-library";

export class JournalContext {
  query = "";
  status = "";
  sort = "completed_at";
  descending = true;
  month = calendarMonth();
  year?: number;
  selectedId?: string;
  cursor?: string;
  history: (string | undefined)[] = [];
  firstPage() {
    this.cursor = undefined;
    this.history = [];
  }
}
type SessionSummary = Pick<Session, "started_at" | "watched_seconds"> &
  Partial<Session>;
function date(value: string | null | undefined, time = true) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    ...(time ? ({ timeStyle: "short" } as const) : {}),
  });
}
function minutes(seconds: number | null | undefined) {
  return seconds == null || !Number.isFinite(seconds)
    ? "—"
    : `${Math.round(seconds / 60)} min`;
}
function latest(rows: ViewingSummary[]) {
  const stamp = (row: ViewingSummary) =>
    Date.parse(row.ended_at ?? row.completed_at ?? row.started_at);
  return rows.reduce<ViewingSummary | undefined>(
    (last, row) => (!last || stamp(row) > stamp(last) ? row : last),
    undefined,
  );
}
export class KaleidescapeJournal extends LitElement {
  static properties = {
    client: { attribute: false },
    scope: { attribute: false },
    context: { attribute: false },
    movie: { attribute: false },
    advanced: { type: Boolean },
    locked: { type: Boolean },
    sidebar: { type: Boolean },
    modeControl: { attribute: false },
    narrow: { type: Boolean },
  };
  client!: JournalClient;
  scope!: JournalInfo;
  context = new JournalContext();
  movie?: { id: string; title: string };
  advanced = false;
  locked = false;
  sidebar = false;
  narrow = false;
  modeControl?: TemplateResult;
  private options?: JournalOptionsValue;
  private widthObserver?: ResizeObserver;
  private compact?: boolean;
  private menus = new ToolbarPopovers(this);
  private searchOpen = false;
  private draftQuery = "";
  private searchTimer?: ReturnType<typeof setTimeout>;
  private listKey = "";
  private listVersion = 0;
  private detailVersion = 0;
  private rows: ViewingSummary[] = [];
  private pinned?: ViewingSummary;
  private next: string | null = null;
  private selected?: ViewingSummary;
  private adminRecord?: Viewing;
  private sessions: SessionSummary[] = [];
  private moreSessions = false;
  private linkedId?: string;
  private loading = false;
  private loadingDetails = false;
  private error = "";
  private sessionError = "";
  private calendarStatus?: CalendarStatus;
  private calendarVisited = false;
  private requestedId?: string;
  private focusRecord = false;
  private missingEntry = false;
  private restoreFocusId?: string;
  private get editable() {
    return this.advanced && !!this.scope?.permissions.edit;
  }
  protected createRenderRoot() {
    return this;
  }
  connectedCallback() {
    super.connectedCallback();
    this.widthObserver = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width;
      if (width && this.compact !== width <= 700) {
        this.compact = width <= 700;
        this.requestUpdate();
      }
    });
    this.widthObserver.observe(this);
    this.draftQuery = this.context.query;
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    this.widthObserver?.disconnect();
    this.listVersion++;
    this.detailVersion++;
    clearTimeout(this.searchTimer);
  }
  focusNavigation() {
    this.querySelector<HTMLElement>("#app-menu-button")?.focus({
      preventScroll: true,
    });
  }
  private get mode() {
    return this.options?.view;
  }
  private optionsElement() {
    return this.querySelector<JournalOptions>("kaleidescape-journal-options");
  }
  private activity() {
    return this.querySelector<JournalActivity>("kaleidescape-journal-activity");
  }
  private calendar() {
    return this.querySelector<JournalCalendar>("kaleidescape-journal-calendar");
  }
  private signal<T>(name: string, detail?: T) {
    this.dispatchEvent(
      new CustomEvent(name, { detail, bubbles: true, composed: true }),
    );
  }
  private fail(error: unknown) {
    this.error = errorMessage(error);
    if (errorCode(error) === "unauthorized") this.signal("access-denied");
    this.requestUpdate();
  }
  private resetDetail() {
    this.detailVersion++;
    this.loadingDetails = false;
    this.selected = undefined;
    this.adminRecord = undefined;
    this.sessions = [];
    this.moreSessions = false;
    this.linkedId = undefined;
    this.sessionError = "";
  }
  protected willUpdate(changed: Map<PropertyKey, unknown>) {
    if (changed.has("context")) this.draftQuery = this.context.query;
    if (
      changed.has("client") ||
      changed.has("context") ||
      changed.has("movie")
    ) {
      this.listKey = "";
      this.listVersion++;
      this.rows = [];
      this.pinned = undefined;
      this.resetDetail();
    }
    if (this.mode === "calendar") this.calendarVisited = true;
    if (!this.options || !this.scope || this.mode !== "list") return;
    const ctx = this.context;
    const key = JSON.stringify([
      this.scope.entry_id,
      this.scope.dataset_id,
      this.scope.revision,
      this.scope.permissions.edit,
      ctx.query,
      ctx.status,
      ctx.sort,
      ctx.descending,
      ctx.cursor,
      this.movie?.id,
      this.options.page_size,
      this.options.fuzzy_search,
    ]);
    if (this.listKey !== key) {
      this.listKey = key;
      void this.loadList();
    } else if (
      changed.has("advanced") &&
      this.editable &&
      ctx.selectedId &&
      !this.adminRecord
    ) {
      void this.select(ctx.selectedId, false, true);
    }
  }
  private async loadList() {
    if (!this.options) return;
    const request = ++this.listVersion,
      current = () => this.isConnected && request === this.listVersion;
    const ctx = this.context,
      preferred = this.requestedId ?? ctx.selectedId;
    this.loading = true;
    this.error = "";
    this.missingEntry = false;
    this.next = null;
    this.resetDetail();
    this.rows = [];
    this.pinned = undefined;
    try {
      const page = await this.client.listSized(
        this.scope,
        {
          query: ctx.query,
          status: ctx.status,
          sort: ctx.sort,
          descending: ctx.descending,
          cursor: ctx.cursor,
          libraryTitleId: this.movie?.id,
          pageSize: this.options.page_size,
          fuzzy: this.options.fuzzy_search,
          focus: preferred ?? "latest",
        },
        current,
      );
      if (!current()) return;
      this.rows = page.items;
      this.next = page.next_cursor;
      const row =
        this.rows.find((item) => item.id === preferred) ??
        page.focused ??
        latest(this.rows);
      const missing = this.requestedId && row?.id !== this.requestedId;
      this.requestedId = undefined;
      if (missing) {
        ctx.selectedId = undefined;
        this.missingEntry = true;
      } else if (row) {
        if (!this.rows.some((item) => item.id === row.id)) this.pinned = row;
        void this.select(row.id, this.focusRecord);
      } else ctx.selectedId = undefined;
      this.focusRecord = false;
    } catch (error) {
      if (current()) this.fail(error);
    } finally {
      if (current()) {
        this.loading = false;
        this.requestUpdate();
      }
    }
  }
  private async select(id: string, inspect = false, refresh = false) {
    this.context.selectedId = id;
    this.missingEntry = false;
    if (this.pinned?.id !== id) this.pinned = undefined;
    if (inspect) {
      this.requestUpdate();
      this.showRecord(id);
    }
    if (this.selected?.id !== id) this.resetDetail();
    else {
      if (!refresh && !this.sessionError) return;
      this.detailVersion++;
      this.sessionError = "";
    }
    const version = this.detailVersion;
    this.loadingDetails = true;
    this.requestUpdate();
    try {
      const editable = this.editable;
      const row = await this.client.get(this.scope, id, !editable);
      if (version !== this.detailVersion || !this.isConnected) return;
      this.selected = row;
      this.loadingDetails = false;
      if (editable) {
        this.adminRecord = row;
        this.requestUpdate();
        try {
          const page = await this.client.sessions(this.scope, id);
          if (version !== this.detailVersion) return;
          this.setSessions(page);
        } catch (error) {
          if (version !== this.detailVersion) return;
          if (errorCode(error) === "unauthorized") this.fail(error);
          else this.sessionError = "Session details could not be loaded.";
        }
      } else if (row.timeline) this.setSessions(row.timeline);
    } catch (error) {
      if (version === this.detailVersion) this.fail(error);
    } finally {
      if (version === this.detailVersion) {
        this.loadingDetails = false;
        this.requestUpdate();
      }
    }
  }
  private setSessions(page: { items: SessionSummary[]; has_more: boolean }) {
    this.sessions = page.items
      .filter((s) => Number.isFinite(Date.parse(s.started_at)))
      .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
    this.moreSessions = page.has_more;
  }
  private showRecord(id: string) {
    this.restoreFocusId = id;
    void this.updateComplete.then(() => {
      const dialog = this.querySelector<HTMLDialogElement>(
        "dialog.journal-detail-dialog",
      );
      if (dialog && !dialog.open) dialog.showModal();
      else {
        const row = this.querySelector<HTMLElement>(
          `.journal-row [data-id="${CSS.escape(id)}"]`,
        );
        row?.focus({ preventScroll: true });
        row?.scrollIntoView?.({ block: "nearest" });
      }
    });
  }
  private inspectEntry(id: string) {
    this.context.firstPage();
    this.context.selectedId = this.requestedId = id;
    this.focusRecord = true;
    this.listKey = "";
    this.optionsElement()?.selectView("list");
  }
  refresh() {
    this.listKey = "";
    this.context.firstPage();
    this.error = "";
    if (this.mode === "calendar") void this.calendar()?.refresh();
    this.activity()?.refresh();
    this.requestUpdate();
  }
  afterWrite(id: string, deleted: boolean) {
    const index = this.rows.findIndex((r) => r.id === id);
    this.context.selectedId = deleted
      ? (this.rows[index + 1] ?? this.rows[index - 1])?.id
      : id;
    this.context.firstPage();
    this.listKey = "";
    this.requestUpdate();
  }
  private criteriaChanged() {
    this.context.firstPage();
    this.requestUpdate();
  }
  private search(value: string, immediate: boolean) {
    this.draftQuery = value;
    clearTimeout(this.searchTimer);
    this.requestUpdate();
    const apply = () => {
      if (this.context.query === value.trim()) return;
      this.context.query = value.trim();
      this.criteriaChanged();
    };
    if (immediate || !value) apply();
    else this.searchTimer = setTimeout(apply, 220);
  }
  private setSearch(open: boolean) {
    this.menus.close();
    this.searchOpen = open;
    this.requestUpdate();
    void this.updateComplete.then(() =>
      this.querySelector<HTMLElement>(
        open ? '[name="search"]' : "#journal-search-button",
      )?.focus({ preventScroll: true }),
    );
  }
  private insightsYear() {
    if (this.mode === "year")
      return this.context.year ?? this.context.month.getFullYear();
    if (this.mode === "list" && this.selected) {
      const viewing = this.selected;
      const date = new Date(
        viewing.status === "completed"
          ? (viewing.ended_at ?? viewing.completed_at ?? viewing.started_at)
          : viewing.started_at,
      );
      if (Number.isFinite(date.getTime())) return date.getFullYear();
    }
    return this.context.month.getFullYear();
  }
  private toolbar() {
    const ready = !!this.options && !this.locked;
    const menuAction = (callback: () => void) => () => {
      this.menus.close(true);
      callback();
    };
    const ctx = this.context;
    return html`<header
      class="library-topbar entries-header"
      data-search-open=${this.searchOpen}
      @keydown=${(event: KeyboardEvent) => {
        if (
          this.searchOpen &&
          !this.menus.open &&
          event.key === "Escape" &&
          !event.isComposing
        ) {
          event.preventDefault();
          this.setSearch(false);
        }
      }}
    >
      ${applicationNavigation(this, this.menus, "journal", { library: !!this.scope.library_enabled, admin: this.editable, locked: this.locked, sidebar: this.sidebar })}
      <h1>Journal</h1>
      <div class="library-context-actions">
        ${toolbarSearch(
          "Journal",
          "search",
          "Search titles",
          this.searchOpen,
          ready,
          this.draftQuery,
          ctx.query,
          (v, i) => this.search(v, i),
          (v) => this.setSearch(v),
        )}
        <div class="library-browse-actions" ?hidden=${this.searchOpen}>
          <div class="toolbar-disclosure">
            <button
              class="toolbar-button"
              aria-label="Journal filters"
              title="Filters"
              aria-controls="journal-filters"
              aria-expanded=${this.menus.open === "journal-filters"}
              data-active=${!!ctx.status || !!this.movie}
              ?disabled=${!ready}
              @click=${() => this.menus.toggle("journal-filters")}
            >
              ${actionIcon("options")}
            </button>
            <div
              class="menu-popover"
              id="journal-filters"
              ?hidden=${this.menus.open !== "journal-filters"}
            >
              <label
                >Status<select
                  name="filter_status"
                  .value=${ctx.status}
                  @change=${(e: Event) => {
                    ctx.status = (e.target as HTMLSelectElement).value;
                    this.menus.close(true);
                    this.criteriaChanged();
                  }}
                >
                  ${[
                    ["", "All"],
                    ["partial", "Partial"],
                    ["completed", "Completed"],
                  ].map(
                    ([v, label]) =>
                      html`<option value=${v} .selected=${ctx.status === v}>
                        ${label}
                      </option>`,
                  )}
                </select></label
              >
            </div>
          </div>
          ${this.editable ? html`<button class="toolbar-button add-viewing" aria-label="Add viewing" title="Add viewing" ?disabled=${!ready} @click=${() => this.signal("journal-add")}>${actionIcon("add")}</button>` : nothing}
          <div class="toolbar-disclosure">
            <button
              class="toolbar-button"
              aria-label="More Journal actions"
              title="More Journal actions"
              aria-controls="journal-more"
              aria-expanded=${this.menus.open === "journal-more"}
              @click=${() => this.menus.toggle("journal-more")}
            >
              ${actionIcon("more")}
            </button>
            <div
              id="journal-more"
              class="menu-popover"
              ?hidden=${this.menus.open !== "journal-more"}
            >
              ${viewSelector<JournalMode>(
                "journal_view",
                this.mode ?? "calendar",
                [
                  ["calendar", "Calendar", "calendar"],
                  ["list", "List", "list"],
                  ["year", "Year", "grid"],
                ],
                ready,
                (mode) => {
                  this.menus.close(true);
                  this.optionsElement()?.selectView(mode);
                },
              )}
              <div class="menu-group">
                <button
                  aria-haspopup="dialog"
                  ?disabled=${!ready}
                  @click=${menuAction(() => this.optionsElement()?.open())}
                >
                  Journal options…
                </button>
                <button
                  aria-haspopup="dialog"
                  ?disabled=${!ready}
                  @click=${menuAction(() => void this.activity()?.openInsights(this.insightsYear()))}
                >
                  Viewing insights…
                </button>
                <button
                  aria-haspopup="dialog"
                  ?disabled=${!ready}
                  @click=${menuAction(() => this.querySelector<HTMLDialogElement>("#journal-status")?.showModal())}
                >
                  Journal status
                </button>
                <button
                  ?disabled=${!ready}
                  @click=${menuAction(() => {
                    this.context.firstPage();
                    this.signal("journal-refresh");
                  })}
                >
                  Refresh viewings
                </button>
              </div>
              ${this.modeControl ? html`<div class="menu-group">${this.modeControl}</div>` : nothing}
            </div>
          </div>
        </div>
      </div>
    </header>`;
  }
  private sortMenu() {
    const ctx = this.context;
    return html`<div class="toolbar-disclosure">
      <button
        class="sort-trigger"
        ?disabled=${this.locked}
        aria-label="Sort viewings"
        title="Sort viewings"
        aria-controls="journal-sort"
        aria-expanded=${this.menus.open === "journal-sort"}
        @click=${() => this.menus.toggle("journal-sort")}
      >
        ${actionIcon(ctx.descending ? "descending" : "ascending")}
      </button>
      <div
        class="menu-popover"
        id="journal-sort"
        ?hidden=${this.menus.open !== "journal-sort"}
      >
        <label
          >Sort by<select
            name="journal_sort"
            ?disabled=${this.locked}
            @change=${(e: Event) => {
              ctx.sort = (e.target as HTMLSelectElement).value;
              this.criteriaChanged();
            }}
          >
            ${[
              ["completed_at", "Completed date · partial first"],
              ["title", "Title"],
            ].map(
              ([v, label]) =>
                html`<option value=${v} .selected=${ctx.sort === v}>
                  ${label}
                </option>`,
            )}
          </select></label
        >
        <button
          ?disabled=${this.locked}
          @click=${() => {
            ctx.descending = !ctx.descending;
            this.criteriaChanged();
          }}
        >
          ${ctx.descending ? "Descending ↓" : "Ascending ↑"}
        </button>
      </div>
    </div>`;
  }
  private listRow(row: ViewingSummary) {
    const selected = row.id === this.context.selectedId;
    return html`<li class=${selected ? "journal-row selected" : "journal-row"}>
      <button
        data-id=${row.id}
        aria-label=${row.title}
        aria-describedby=${`viewing-date-${row.id} viewing-status-${row.id}`}
        class="entry-name"
        ?disabled=${this.locked}
        aria-current=${selected ? "true" : nothing}
        @click=${() => void this.select(row.id, true)}
      >
        <strong>${row.title}</strong
        ><time id=${`viewing-date-${row.id}`} datetime=${row.started_at}
          >${date(row.started_at, false)}</time
        ><span
          id=${`viewing-status-${row.id}`}
          class="journal-row-status"
          data-status=${row.status}
          >${row.status === "completed" ? "Completed" : "Partial"}</span
        >
      </button>
    </li>`;
  }
  private timeline() {
    return html`${this.sessionError ? html`<p role="alert">${this.sessionError} <button @click=${() => this.select(this.context.selectedId!)}>Retry sessions</button></p>` : nothing}
    ${
      this.sessions.length
        ? html`<section class="timeline">
            <h3>Viewing sessions</h3>
            <ol>
              ${this.sessions.map((s, i) => html`<li><strong>Session ${i + 1}</strong><span>${date(s.started_at)}${this.editable && s.last_observed_at ? ` – ${date(s.last_observed_at)}` : ""}</span><small>${minutes(s.watched_seconds)} watched</small></li>`)}
            </ol>
            ${this.moreSessions ? html`<small>Showing the latest 100 sessions.</small>` : nothing}
          </section>`
        : nothing
    }`;
  }
  private details() {
    const row = this.selected,
      admin = this.editable ? this.adminRecord : undefined;
    if (!row)
      return this.loadingDetails
        ? html`<p role="status">Loading entry…</p>`
        : nothing;
    return html`<div class="viewing-header">
        <kaleidescape-viewing-library
          .client=${this.client}
          .scope=${this.scope}
          .viewingId=${row.id}
          .disabled=${this.locked}
          .advanced=${this.editable}
          @viewing-library-link=${(
            e: CustomEvent<{ viewingId: string; linked: boolean }>,
          ) => {
            if (this.selected?.id !== e.detail.viewingId) return;
            const id = e.detail.linked ? e.detail.viewingId : undefined;
            if (this.linkedId !== id) {
              this.linkedId = id;
              this.requestUpdate();
            }
          }}
        ></kaleidescape-viewing-library>
        <div>
          <h3 class="journal-title">
            ${this.linkedId === row.id ? html`<button class="link" @click=${() => this.querySelector<ViewingLibrary>("kaleidescape-viewing-library")?.openLibrary()}>${row.title}</button>` : row.title}
          </h3>
          <time datetime=${row.started_at}>${date(row.started_at, false)}</time>
          <p class="completion" data-status=${row.status}>
            ${row.status === "completed" ? "Completed" : "Partial"}
          </p>
        </div>
      </div>
      <dl class="journal-summary">
        ${[
          ["Started", date(row.started_at)],
          ["Ended", date(row.ended_at)],
          ["Watched", minutes(row.watched_seconds)],
          ["Runtime", minutes(row.duration_seconds)],
          ["Origin", row.origin === "observed" ? "Recorded" : "Manual"],
        ].map(
          ([k, v]) =>
            html`<div>
              <dt>${k}</dt>
              <dd>${v}</dd>
            </div>`,
        )}
      </dl>
      ${
        this.editable && admin
          ? html`<div class="journal-detail-actions">
              <button
                aria-label="Edit viewing"
                ?disabled=${this.locked}
                @click=${() => this.signal("journal-edit", admin)}
              >
                ${actionIcon("edit")} Edit viewing
              </button>
              <button
                class="danger"
                aria-label="Delete entry"
                title="Delete entry"
                ?disabled=${this.locked}
                @click=${() => this.signal("journal-delete", admin)}
              >
                ${actionIcon("delete")}<span class="visually-hidden"
                  >Delete entry</span
                >
              </button>
            </div>`
          : nothing
      }
      ${
        admin?.notes
          ? html`<h3>Notes</h3>
              <p class="journal-notes">${admin.notes}</p>`
          : nothing
      }
      ${this.timeline()}
      ${
        admin
          ? html`<details>
              <summary>Record details</summary>
              <p>
                Record ${admin.id} · Revision ${admin.revision}<br />Updated
                ${date(admin.updated_at)}<br />Completion:
                ${admin.completion_reason ?? "Not completed"}
              </p>
              ${this.sessions.map((s, i) => html`<p>Session ${i + 1} · ${s.credits_confirmed ? "Credits confirmed" : "Credits unconfirmed"} · ${(s.watched_seconds / 60).toFixed(2)} min watched · ${counted(s.gap_count ?? 0, "timing gap")} · ${s.end_reason ?? "Open session"}</p>`)}
            </details>`
          : nothing
      }`;
  }
  private list() {
    const mobile = this.compact ?? this.narrow,
      tag = mobile ? literal`dialog` : literal`section`;
    return html`<div class="entries-layout">
      <section class="entries-list" aria-label="Journal entries">
        <div class="card-head">
          <h2>Viewings</h2>
          ${this.sortMenu()}
        </div>
        ${
          this.loading
            ? html`<p role="status">Loading viewings…</p>`
            : this.rows.length || this.pinned
              ? html`<ul class="entry-list" aria-label="Viewings">
                  ${
                    this.pinned
                      ? html`<li class="pinned-label">
                            Selected viewing from another page
                          </li>
                          ${this.listRow(this.pinned)}`
                      : nothing
                  }
                  ${repeat(
                    this.rows,
                    (r) => r.id,
                    (r) => this.listRow(r),
                  )}
                </ul>`
              : html`<div class="empty">
                  <strong
                    >${this.context.query || this.context.status || this.movie ? "No matching viewings" : "Your journal is empty"}</strong
                  >
                </div>`
        }
      </section>
      ${staticHtml`<${tag} class="entries-detail journal-detail-dialog" aria-label="Viewing details" tabindex="0" @click=${mobile ? dismissBackdrop : nothing} @close=${() => {
        if (this.restoreFocusId)
          this.querySelector<HTMLElement>(
            `.journal-row [data-id="${CSS.escape(this.restoreFocusId)}"]`,
          )?.focus({ preventScroll: true });
      }}>
       ${mobile ? html`<button class="back-viewings" @click=${() => this.querySelector<HTMLDialogElement>("dialog.journal-detail-dialog")?.close()}>${actionIcon("previous")} Back to viewings</button>` : nothing}
       ${this.details()}</${tag}>`}
    </div>`;
  }
  private footer() {
    const ctx = this.context;
    const page = (direction: "First" | "Previous" | "Next") => {
      if (direction === "First") ctx.firstPage();
      else if (direction === "Previous") ctx.cursor = ctx.history.pop();
      else {
        ctx.history.push(ctx.cursor);
        ctx.cursor = this.next!;
      }
      this.requestUpdate();
    };
    const opts = this.options;
    const showScope =
      (ctx.query || ctx.status || this.movie) &&
      opts &&
      (opts.calendar_show_month ||
        opts.calendar_show_year ||
        opts.calendar_show_total);
    return html`<footer class="entries-footer">
      ${
        this.mode === "calendar"
          ? html`${showScope ? html`<small>Totals for all Journal viewings</small>` : nothing}${journalTotals(this.scope, this.calendarStatus, true, opts)}${calendarNotice(this.calendarStatus, () => void this.calendar()?.refresh())}`
          : html`<span
                >${this.rows.length} on page ·
                ${journalTotals(this.scope)}</span
              >
              <div class="pagination">
                <small
                  >${this.options?.page_size === "all" ? "All entries" : `Page ${ctx.history.length + 1}`}</small
                >
                <div class="actions">
                  ${(["First", "Previous", "Next"] as const).map((label, i) => html`<button aria-label=${`${label} page`} title=${`${label} page`} ?disabled=${this.locked || this.loading || (label === "Next" ? !this.next : !ctx.history.length)} @click=${() => page(label)}>${actionIcon((["first", "previous", "next"] as const)[i])}<span>${label}</span></button>`)}
                </div>
              </div>`
      }
    </footer>`;
  }
  private statusDialog() {
    const s = this.scope,
      size = (v: number) => `${(v / 1048576).toFixed(1)} MiB`;
    return html`<dialog
      id="journal-status"
      class="database-dialog"
      aria-labelledby="journal-status-title"
      @click=${dismissBackdrop}
    >
      <div class="card-head">
        <h2 id="journal-status-title">Journal status</h2>
        ${closeButton(() => this.querySelector<HTMLDialogElement>("#journal-status")?.close())}
      </div>
      <div class="journal-system-details">
        ${journalTotals(s)}${this.editable && s.tracking_enabled != null ? html`<p>Journaling: ${s.tracking_enabled ? "Enabled" : "Manual only"}</p>` : nothing}
        ${this.editable && s.database_bytes != null && s.database_limit_bytes != null ? html`<p>Database: ${size(s.database_bytes)} / ${size(s.database_limit_bytes)}</p>` : nothing}
        ${this.editable && s.backup_in_progress != null ? html`<p>${s.backup_in_progress ? "Backing up" : "Storage ready"}</p>` : nothing}
        ${this.editable ? html`<p>${s.schema_version != null ? `Schema ${s.schema_version} · ` : ""}Revision ${s.revision}</p>` : nothing}
      </div>
    </dialog>`;
  }
  protected render() {
    if (!this.scope) return nothing;
    const ctx = this.context,
      opts = this.options;
    return html`<section
      class="journal fullscreen-journal"
      data-mode=${this.mode ?? nothing}
      aria-label="Journal"
    >
      ${this.toolbar()}
      <kaleidescape-journal-options
        .client=${this.client}
        .scope=${this.scope}
        .disabled=${this.locked}
        @journal-options=${(e: CustomEvent<JournalOptionsValue>) => {
          if (
            this.options &&
            (this.options.page_size !== e.detail.page_size ||
              this.options.fuzzy_search !== e.detail.fuzzy_search)
          )
            ctx.firstPage();
          if (e.detail.view === "year") ctx.year ??= ctx.month.getFullYear();
          this.options = e.detail;
          this.requestUpdate();
        }}
      ></kaleidescape-journal-options>
      ${this.movie ? html`<div class="movie-filter">Viewings for ${this.movie.title} <button @click=${() => this.signal("journal-clear-movie")}>Show all viewings</button></div>` : nothing}
      ${this.mode === "list" && this.missingEntry ? html`<p role="status">That viewing is no longer in the current results.</p>` : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error} <button @click=${() => this.refresh()}>Retry viewings</button></p>` : nothing}
      ${
        this.calendarVisited && opts
          ? html`<kaleidescape-journal-calendar
              data-fullscreen
              ?hidden=${this.mode !== "calendar"}
              .active=${this.mode === "calendar"}
              .journalNavigation=${true}
              .client=${this.client}
              .scope=${this.scope}
              .month=${ctx.month}
              .query=${ctx.query}
              .status=${ctx.status}
              .fuzzy=${opts.fuzzy_search}
              .libraryTitleId=${this.movie?.id}
              .daySize=${opts.calendar_size}
              .fitScreen=${opts.calendar_fit}
              .hoverPreview=${opts.calendar_hover_preview}
              .disabled=${this.locked}
              .editable=${this.editable}
              @calendar-status=${(e: CustomEvent<CalendarStatus>) => {
                this.calendarStatus = e.detail;
                if (e.detail.monthStart) ctx.month = e.detail.monthStart;
                this.requestUpdate();
              }}
              @inspect-viewing=${(e: CustomEvent<string>) => this.inspectEntry(e.detail)}
            ></kaleidescape-journal-calendar>`
          : nothing
      }
      ${this.mode === "list" ? this.list() : nothing}
      <kaleidescape-journal-activity
        .visible=${this.mode === "year"}
        .year=${ctx.year ?? ctx.month.getFullYear()}
        .scope=${this.scope}
        .client=${this.client}
        .query=${ctx.query}
        .status=${ctx.status}
        .fuzzy=${opts?.fuzzy_search ?? true}
        .titleId=${this.movie?.id}
        .movieTitle=${this.movie?.title}
        @journal-year=${(e: CustomEvent<number>) => {
          ctx.year = e.detail;
          this.requestUpdate();
        }}
        @journal-month=${(e: CustomEvent<Date>) => {
          ctx.month = e.detail;
          this.optionsElement()?.selectView("calendar");
          void this.updateComplete.then(() =>
            this.calendar()
              ?.shadowRoot?.querySelector<HTMLElement>(".month-picker input")
              ?.focus(),
          );
        }}
      ></kaleidescape-journal-activity>
      ${this.mode && this.mode !== "year" ? this.footer() : nothing}${this.statusDialog()}
    </section>`;
  }
}
if (!customElements.get("kaleidescape-journal"))
  customElements.define("kaleidescape-journal", KaleidescapeJournal);
