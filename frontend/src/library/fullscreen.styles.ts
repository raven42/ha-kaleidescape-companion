import { css } from "lit";

export const libraryFullscreenStyles = css`
  .fullscreen-library {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    height: var(
      --library-view-height,
      var(--companion-viewport-height, 100dvh)
    );
    min-height: 0;
    margin: 0;
    background: #0d141c;
  }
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
    padding: max(5px, env(safe-area-inset-top))
      max(8px, env(safe-area-inset-right)) 5px
      max(8px, env(safe-area-inset-left));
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
  #library-more {
    width: min(300px, calc(100cqi - 24px));
  }
  #library-more .view-selector {
    margin: 0;
    padding: 6px;
    border: 0;
    min-width: 0;
  }
  #library-more .view-selector legend {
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
  #library-more .menu-group {
    display: grid;
    padding-top: 6px;
    border-top: 1px solid var(--line);
  }
  #library-more .menu-group button {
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
  .library-criteria {
    flex: none;
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 3px max(8px, env(safe-area-inset-left));
    overflow-x: auto;
  }
  .library-criteria button {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 70cqi;
    min-height: 32px;
    padding: 3px 9px;
    border-radius: 16px;
    background: #1a2d39;
    color: var(--accent);
  }
  .library-criteria button span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .library-criteria svg {
    width: 14px;
    height: 14px;
    flex: none;
  }
  .library-criteria .clear-criteria {
    background: transparent;
    border-color: transparent;
  }
  .fullscreen-library .library-results {
    display: block;
    flex: 1;
    min-height: 0;
    min-width: 0;
    margin: 0;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
  }
  .fullscreen-library .cover-grid {
    gap: 4px;
    margin: 4px;
  }
  .fullscreen-library .table-wrap {
    overflow: visible;
  }
  .fullscreen-library .cover-tile:focus-visible,
  .fullscreen-library .library-results:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  @media (hover: hover) {
    .fullscreen-library .cover-tile:hover,
    .fullscreen-library .cover-tile:focus-visible {
      transform: scale(1.015);
    }
  }
  .fullscreen-library .library-footer {
    position: static;
    flex: none;
    flex-wrap: nowrap;
    gap: 8px;
    padding: 4px max(10px, env(safe-area-inset-right))
      max(4px, env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left));
    min-height: 32px;
    margin: 0;
    border: 0;
    border-top: 1px solid var(--line);
    border-radius: 0;
    background: #151f29;
  }
  .fullscreen-library .footer-summary {
    flex: 1;
    min-width: 0;
    flex-wrap: nowrap;
    white-space: nowrap;
    align-items: baseline;
    overflow: hidden;
  }
  .fullscreen-library .footer-summary > span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .fullscreen-library .footer-sync {
    margin-inline-start: auto;
  }
  .fullscreen-library .footer-actions {
    flex: none;
    flex-wrap: nowrap;
    margin: 0;
  }
  .fullscreen-library .library-footer button {
    min-width: 44px;
    min-height: 44px;
  }
  .fullscreen-library .results-pending {
    color: var(--accent);
  }
  .fullscreen-library .library-notifications {
    top: calc(
      max(58px, env(safe-area-inset-top) + 52px) +
        var(--companion-viewport-top, 0px)
    );
  }
  .library-initial-state {
    padding: 12px 16px;
  }
  .library-status > span {
    display: block;
    margin-block: 10px;
  }
  .filter-actions {
    position: sticky;
    bottom: calc(-1 * var(--dialog-gutter));
    background: var(--dialog-background);
    border-top: 1px solid var(--line);
    padding-block: 6px;
    justify-content: flex-end;
    margin-top: 16px;
  }
  .filter-actions button {
    min-height: 44px;
  }
  @container (max-width: 700px) {
    .fullscreen-library .footer-summary .footer-desktop-summary,
    .fullscreen-library .footer-summary .footer-sync,
    .fullscreen-library .footer-summary .footer-cost,
    .fullscreen-library .paging-label {
      display: none;
    }
    .fullscreen-library .footer-summary .footer-mobile-summary,
    .fullscreen-library .paging-icon {
      display: inline-flex;
    }
    .fullscreen-library .paging-icon svg {
      width: 20px;
      height: 20px;
    }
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
    .fullscreen-library .cover-tile:hover {
      transform: none;
    }
  }
`;
