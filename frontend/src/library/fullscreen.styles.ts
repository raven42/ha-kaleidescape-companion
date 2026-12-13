import { browseToolbarStyles } from "../ui/browse-toolbar";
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
  ${browseToolbarStyles}
  .library-criteria {
    flex: none;
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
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
    padding: 4px 10px;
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
  }
  @media (prefers-reduced-motion: reduce) {
    .fullscreen-library .cover-tile:hover {
      transform: none;
    }
  }
`;
