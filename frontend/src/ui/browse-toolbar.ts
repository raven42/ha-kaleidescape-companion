import { css, html } from "lit";
import { live } from "lit/directives/live.js";
import { actionIcon, type ActionIcon } from "./action-icons";

export function toolbarSearch(
  page: string,
  name: string,
  label: string,
  expanded: boolean,
  ready: boolean,
  query: string,
  applied: string,
  search: (query: string, immediate: boolean) => void,
  setSearch: (expanded: boolean) => void,
) {
  const id = `${page.toLowerCase()}-search`;
  return html`<form
      role="search"
      id=${id}
      class="inline-library-search"
      ?inert=${!expanded}
      aria-hidden=${!expanded}
      @submit=${(event: Event) => {
        event.preventDefault();
        search(
          (event.currentTarget as HTMLFormElement).querySelector("input")!
            .value,
          true,
        );
      }}
    >
      <input
        name=${name}
        type="search"
        aria-label=${label}
        placeholder=${label}
        maxlength="500"
        .value=${live(query)}
        @input=${(event: Event) => {
          search((event.target as HTMLInputElement).value, false);
        }}
      />
      <button
        type="button"
        class="clear-query"
        ?hidden=${!query && !applied}
        @click=${(event: Event) => {
          search("", true);
          const form = (event.currentTarget as HTMLElement).closest("form");
          form?.querySelector("input")?.focus();
        }}
      >
        Clear<span class="visually-hidden"> search</span>
      </button>
    </form>
    <button
      type="button"
      class="toolbar-button"
      id=${`${id}-button`}
      aria-label=${expanded ? "Close search" : `Search ${page}`}
      title=${expanded ? "Close search" : `Search ${page}`}
      aria-controls=${id}
      aria-expanded=${expanded}
      data-active=${!!applied}
      ?disabled=${!ready}
      @click=${() => setSearch(!expanded)}
    >
      ${actionIcon(expanded ? "clear" : "search")}
    </button>`;
}

export function viewSelector<T extends string>(
  name: string,
  active: T,
  modes: readonly (readonly [T, string, ActionIcon])[],
  ready: boolean,
  select: (mode: T) => void,
) {
  return html`<fieldset class="view-selector" ?disabled=${!ready}>
    <legend>View</legend>
    <div class="view-segments">
      ${modes.map(
        ([mode, label, icon]) =>
          html`<label
            ><input
              type="radio"
              name=${name}
              value=${mode}
              .checked=${active === mode}
              @click=${() => {
                if (active === mode) select(mode);
              }}
              @change=${(event: Event) => {
                if (
                  (event.target as HTMLInputElement).checked &&
                  active !== mode
                )
                  select(mode);
              }}
            /><span>${actionIcon(icon)}${label}</span></label
          >`,
      )}
    </div>
  </fieldset>`;
}

export const browseToolbarStyles = css`
  kaleidescape-library-toolbar {
    display: block;
    position: relative;
    z-index: 9;
  }
  .library-topbar,
  .library-context-actions,
  .library-browse-actions,
  .inline-library-search {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
  }
  .library-topbar {
    gap: 8px;
    padding: 5px 8px;
    background: #151f29;
    border-bottom: 1px solid var(--line);
  }
  .library-topbar h1 {
    font-size: clamp(15px, 2cqi, 19px);
    line-height: 1;
    font-weight: 650;
    margin: 0;
    letter-spacing: 0;
  }
  .library-context-actions {
    flex: 1;
    min-width: 0;
    justify-content: flex-end;
  }
  .library-topbar .toolbar-button {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    min-height: 44px;
    flex: none;
    padding: 10px;
    color: var(--primary-text-color);
    border: 0;
    border-radius: 50%;
    background: transparent;
  }
  .library-topbar svg {
    width: 22px;
    height: 22px;
  }
  .library-topbar .toolbar-button[data-active="true"],
  .library-topbar .toolbar-button[aria-expanded="true"] {
    color: var(--accent);
    background: #223442;
  }
  .library-topbar button:not(:disabled):hover {
    background: #273945;
  }
  .toolbar-disclosure .menu-popover {
    inset-inline: auto 0;
  }
  #library-sort {
    width: min(260px, calc(100cqi - 64px));
  }
  .toolbar-disclosure .menu-popover button {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  :is(#library-more, #journal-more) {
    width: min(300px, calc(100cqi - 24px));
  }
  :is(#library-more, #journal-more) .view-selector {
    margin: 0;
    padding: 6px;
    border: 0;
    min-width: 0;
  }
  :is(#library-more, #journal-more) .view-selector legend {
    color: var(--muted);
    text-transform: uppercase;
    font-size: 12px;
    padding: 0 6px;
  }
  .view-segments {
    display: flex;
    gap: 6px;
  }
  .view-segments label {
    flex: 1;
    min-width: 0;
    cursor: pointer;
  }
  .view-segments input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
  }
  .view-segments span {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 48px;
    padding: 8px;
    border-radius: 8px;
    border: 1px solid transparent;
    background: #20313d;
  }
  .view-segments input:checked + span {
    color: var(--accent);
    border-color: var(--accent);
    background: #294858;
  }
  .view-segments label:hover span {
    background: #294858;
  }
  .view-segments input:focus-visible + span {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .view-segments input:disabled + span {
    opacity: 0.5;
  }
  :is(#library-more, #journal-more) .menu-group {
    display: grid;
    padding-top: 6px;
    border-top: 1px solid var(--line);
  }
  :is(#library-more, #journal-more) .menu-group > button {
    width: 100%;
  }
  .library-topbar [hidden] {
    display: none;
  }
  .sort-list {
    padding: 6px;
    gap: 6px;
    color: var(--muted);
  }
  .sort-list select {
    padding: 0;
    color: var(--primary-text-color);
  }
  .sort-list option {
    padding: 7px 10px;
  }
  .sort-list option:checked {
    color: var(--accent);
    background: #223442;
  }
  .fullscreen-library ::slotted(.mode-control) {
    margin: 0;
    padding: 4px 10px;
  }
  .inline-library-search {
    width: 0;
    min-width: 0;
    visibility: hidden;
    overflow: hidden;
    transition:
      width 210ms ease-out,
      visibility 0s linear 210ms;
  }
  .library-topbar[data-search-open="true"] .inline-library-search {
    width: min(100%, 38rem);
    visibility: visible;
    transition-delay: 0s;
  }
  .inline-library-search input {
    min-width: 0;
    flex: 1;
    height: 40px;
    border-radius: 8px;
  }
  .inline-library-search input::-webkit-search-cancel-button {
    display: none;
  }
  .inline-library-search .clear-query {
    min-height: 44px;
    border: 0;
    background: transparent;
    color: var(--accent);
  }
  .library-topbar .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  @container (max-width: 700px) {
    .library-topbar[data-search-open="true"] h1 {
      display: none;
    }
  }
  @container (max-width: 380px) {
    .library-topbar {
      gap: 3px;
      padding-inline: 4px;
    }
    .library-topbar[data-search-open="true"] .app-brand {
      display: none;
    }
  }
  @container (max-width: 302px) {
    .library-topbar .app-brand {
      display: none;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .inline-library-search {
      transition: none;
    }
  }
`;
