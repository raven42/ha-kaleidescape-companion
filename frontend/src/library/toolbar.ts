import { LitElement, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { JournalInfo } from "../core/api";
import { actionIcon } from "../ui/action-icons";
import { applicationNavigation, ToolbarPopovers } from "../ui/app-navigation";

export const SORTS = [
  ["name", "Title"],
  ["year", "Year"],
  ["collection", "Collection"],
  ["length", "Length"],
  ["watched", "Status"],
  ["added", "Added on"],
  ["random", "Random"],
] as const;

interface LibraryActions {
  view: (mode: "covers" | "list") => void;
  search: (query: string, immediate: boolean) => void;
  sort: (key: string) => void;
  filters: () => void;
  options: () => void;
  status: () => void;
  refresh: () => void;
  sync: () => void;
}

/** Toolbar interactions update this element independently of the poster grid. */
export class LibraryToolbar extends LitElement {
  static properties = {
    scope: { attribute: false },
    actions: { attribute: false },
    advanced: { type: Boolean },
    navigationLocked: { type: Boolean },
    sidebarAvailable: { type: Boolean },
    ready: { type: Boolean },
    loading: { type: Boolean },
    syncBusy: { type: Boolean },
    activeFilters: { type: Number },
    query: {},
    appliedQuery: {},
    sort: {},
    descending: { type: Boolean },
    view: {},
    expanded: { state: true },
  };
  scope?: JournalInfo;
  actions!: LibraryActions;
  advanced = false;
  navigationLocked = false;
  sidebarAvailable = false;
  ready = false;
  loading = false;
  syncBusy = false;
  activeFilters = 0;
  query = "";
  appliedQuery = "";
  sort = "name";
  descending = false;
  view: "covers" | "list" = "covers";
  private expanded = false;
  private menus = new ToolbarPopovers(this);

  // Render inside the Library shadow tree so its dialogs and forwarded
  // view-mode slot share the toolbar's accessibility and style scope.
  protected createRenderRoot() {
    return this;
  }
  private setSearch(open: boolean) {
    this.menus.close();
    this.expanded = open;
    void this.updateComplete.then(() =>
      this.querySelector<HTMLElement>(
        open ? '[name="library_query"]' : "#library-search-button",
      )?.focus({ preventScroll: true }),
    );
  }
  private search() {
    return html`<form
        role="search"
        id="library-search"
        class="inline-library-search"
        ?inert=${!this.expanded}
        aria-hidden=${!this.expanded}
        @submit=${(event: Event) => {
          event.preventDefault();
          this.actions.search(this.query, true);
        }}
      >
        <input
          name="library_query"
          type="search"
          aria-label="Search titles, actors or directors"
          placeholder="Search titles, actors or directors"
          maxlength="500"
          .value=${live(this.query)}
          @input=${(event: Event) => {
            this.query = (event.target as HTMLInputElement).value;
            this.actions.search(this.query, false);
          }}
        />
        <button
          type="button"
          class="clear-query"
          ?hidden=${!this.query && !this.appliedQuery}
          @click=${() => {
            this.query = "";
            this.actions.search("", true);
            this.querySelector<HTMLInputElement>(
              '[name="library_query"]',
            )?.focus();
          }}
        >
          Clear<span class="visually-hidden"> search</span>
        </button>
      </form>
      <button
        type="button"
        class="toolbar-button"
        id="library-search-button"
        aria-label=${this.expanded ? "Close search" : "Search Library"}
        title=${this.expanded ? "Close search" : "Search Library"}
        aria-controls="library-search"
        aria-expanded=${this.expanded}
        data-active=${!!this.appliedQuery}
        ?disabled=${!this.ready}
        @click=${() => this.setSearch(!this.expanded)}
      >
        ${actionIcon(this.expanded ? "clear" : "search")}
      </button>`;
  }
  private sortMenu() {
    const label = SORTS.find(([key]) => key === this.sort)?.[1] ?? "Title";
    return html`<div class="toolbar-disclosure">
      <button
        type="button"
        class="toolbar-button"
        aria-label="Sort Library"
        title=${`Sort Library (${label})`}
        aria-controls="library-sort"
        aria-expanded=${this.menus.open === "library-sort"}
        ?disabled=${!this.ready}
        @click=${() => this.menus.toggle("library-sort")}
      >
        ${actionIcon(this.sort === "random" ? "shuffle" : this.descending ? "descending" : "ascending")}
      </button>
      <div
        class="menu-popover"
        id="library-sort"
        ?hidden=${this.menus.open !== "library-sort"}
      >
        <label class="sort-list"
          >${this.appliedQuery ? "Sort after search" : "Sort by"}
          <select
            name="library_sort"
            size=${SORTS.length}
            @change=${(event: Event) => this.actions.sort((event.target as HTMLSelectElement).value)}
            @keydown=${(event: KeyboardEvent) => {
              if (event.key === "Enter") {
                event.preventDefault();
                this.menus.close(true);
              }
            }}
          >
            ${SORTS.map(([key, label]) => html`<option value=${key} .selected=${live(key === this.sort)}>${label}</option>`)}
          </select>
        </label>
        <button
          type="button"
          ?hidden=${this.sort === "random"}
          aria-label=${this.descending ? "Sort ascending" : "Sort descending"}
          @click=${() => {
            this.menus.close(true);
            this.actions.sort(this.sort);
          }}
        >
          ${this.descending ? "Descending ↓" : "Ascending ↑"}
        </button>
        <button
          type="button"
          @click=${() => {
            this.menus.close(true);
            this.actions.sort("random");
          }}
        >
          ${actionIcon("shuffle")} Randomize
        </button>
      </div>
    </div>`;
  }
  private moreMenu() {
    const action = (callback: () => void) => () => {
      this.menus.close(true);
      callback();
    };
    return html`<div class="toolbar-disclosure">
      <button
        type="button"
        class="toolbar-button"
        aria-label="More Library actions"
        title="More Library actions"
        aria-controls="library-more"
        aria-expanded=${this.menus.open === "library-more"}
        @click=${() => this.menus.toggle("library-more")}
      >
        ${actionIcon("more")}
      </button>
      <div
        id="library-more"
        class="menu-popover"
        ?hidden=${this.menus.open !== "library-more"}
      >
        <fieldset class="view-selector" ?disabled=${!this.ready}>
          <legend>View</legend>
          <div class="view-segments">
            ${(["covers", "list"] as const).map(
              (mode) =>
                html`<label>
                  <input
                    type="radio"
                    name="library_view"
                    value=${mode}
                    .checked=${this.view === mode}
                    @change=${() => {
                      this.menus.close(true);
                      this.actions.view(mode);
                    }}
                  />
                  <span
                    >${actionIcon(mode === "covers" ? "grid" : "list")}${mode === "covers" ? "Cover" : "List"}</span
                  >
                </label>`,
            )}
          </div>
        </fieldset>
        <div class="menu-group">
          <button
            type="button"
            aria-haspopup="dialog"
            aria-controls="library-options"
            ?disabled=${!this.ready}
            @click=${action(this.actions.options)}
          >
            Display options…
          </button>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-controls="library-status"
            ?disabled=${!this.ready}
            @click=${action(this.actions.status)}
          >
            Library status
          </button>
        </div>
        <div class="menu-group">
          <button
            type="button"
            ?disabled=${!this.ready || this.loading}
            @click=${action(this.actions.refresh)}
          >
            Refresh cached data
          </button>
          ${
            this.scope?.permissions.edit
              ? html`<button
                  type="button"
                  ?disabled=${!this.ready || this.syncBusy}
                  @click=${action(this.actions.sync)}
                >
                  Sync now
                </button>`
              : nothing
          }
        </div>
        <div class="menu-group mode-group">
          <slot name="view-mode"></slot>
        </div>
      </div>
    </div>`;
  }
  protected render() {
    return html`<header
      class="library-topbar"
      data-search-open=${this.expanded}
      @keydown=${(event: KeyboardEvent) => {
        if (
          this.expanded &&
          !this.menus.open &&
          event.key === "Escape" &&
          !event.isComposing
        ) {
          event.preventDefault();
          this.setSearch(false);
        }
      }}
    >
      ${applicationNavigation(this, this.menus, "library", {
        library: !!this.scope?.library_enabled,
        admin: this.advanced && !!this.scope?.permissions.edit,
        locked: this.navigationLocked,
        sidebar: this.sidebarAvailable,
      })}
      <h1>Library</h1>
      <div class="library-context-actions">
        ${this.search()}
        <div class="library-browse-actions" ?hidden=${this.expanded}>
          <button
            type="button"
            class="toolbar-button"
            aria-label="Library filters"
            title=${this.activeFilters ? `Filters (${this.activeFilters})` : "Filters"}
            aria-haspopup="dialog"
            aria-controls="filter-dialog"
            data-active=${!!this.activeFilters}
            ?disabled=${!this.ready}
            @click=${() => {
              this.menus.close();
              this.actions.filters();
            }}
          >
            ${actionIcon("options")}<span class="visually-hidden"
              >Filters${this.activeFilters ? ` (${this.activeFilters})` : ""}</span
            >
          </button>
          ${this.sortMenu()}${this.moreMenu()}
        </div>
      </div>
    </header>`;
  }
}
if (!customElements.get("kaleidescape-library-toolbar"))
  customElements.define("kaleidescape-library-toolbar", LibraryToolbar);
