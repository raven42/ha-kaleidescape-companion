/** Library browsing, metadata badges, covers and filters. */
import { css } from "lit";
import { formatBadgeStyles } from "./badges";

export const libraryStyles = css`
  .library-notifications {
    position: fixed;
    z-index: 100;
    top: max(
      16px,
      var(--companion-viewport-top, 0px),
      env(safe-area-inset-top, 0px)
    );
    right: max(16px, env(safe-area-inset-right, 0px));
    width: min(380px, calc(100vw - 32px));
    max-height: min(70vh, 600px);
    overflow-y: auto;
    display: grid;
    gap: 8px;
    pointer-events: none;
  }
  .library-notification {
    position: relative;
    margin: 0;
    padding: 12px 48px 12px 14px;
    border: 1px solid var(--line);
    border-inline-start: 4px solid var(--library-notification-edge, #8b949e);
    border-radius: 10px;
    background: var(--surface);
    box-shadow: 0 5px 24px #0004;
    pointer-events: auto;
  }
  .library-notification.notification-success {
    --library-notification-edge: #2e9b57;
  }
  .library-notification.notification-warning {
    --library-notification-edge: #d9a900;
  }
  .library-notification.notification-progress {
    --library-notification-edge: #168bd2;
  }
  .library-notification.notification-error {
    --library-notification-edge: #df4646;
  }
  .library-notification.notification-info {
    --library-notification-edge: #8b949e;
  }
  .library-notification .notification-actions {
    margin-top: 8px;
  }
  .library-notification .notification-close {
    position: absolute;
    top: 5px;
    right: 5px;
    padding: 7px;
    min-height: 36px;
    width: 36px;
    height: 36px;
    border: 0;
    background: transparent;
  }
  .notification-close svg {
    width: 18px;
    height: 18px;
  }
  .collection-pending .collection-badge,
  .collection-pending .status-badge,
  .collection-pending .cover-flag {
    opacity: 0.45;
  }
  .collection-spinner {
    display: inline-block;
    width: 16px;
    height: 16px;
    margin: 4px;
    border: 2px solid var(--line);
    border-top-color: var(--accent);
    border-radius: 50%;
    animation: collection-spin 0.8s linear infinite;
  }
  .pending-collection-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 6px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface);
    opacity: 0.65;
    font-size: 11px;
  }
  .pending-collection-badge svg {
    width: 14px;
    height: 14px;
  }
  .cover-flags .pending-collection-badge {
    position: absolute;
    bottom: 6px;
    left: 6px;
    max-width: calc(100% - 12px);
  }
  @keyframes collection-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .collection-spinner {
      animation: none;
      border-color: var(--accent);
    }
  }
  .library-toolbar [hidden],
  .library-toolbar[hidden],
  .library-footer [hidden],
  .library-footer[hidden] {
    display: none;
  }
  .library-results {
    display: flex;
    flex-direction: column;
  }
  .library-toolbar.toolbar-bottom {
    order: 10;
    position: static;
  }

  .match-count {
    color: var(--primary-color, #03a9f4);
    font-weight: 700;
  }
  .mobile-library-search {
    display: none;
  }
  .mobile-library-tools,
  .paging-icon {
    display: none;
  }
  .library-page {
    margin-top: 24px;
  }
  .library-toolbar,
  .library-toolbar form {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 12px;
  }
  .library-toolbar {
    padding: 12px 16px;
  }
  .library-tools {
    display: contents;
  }
  .library-toolbar form {
    flex: 1;
  }
  .library-toolbar form label {
    flex: 1;
    min-width: 150px;
  }
  .library-options {
    width: min(400px, calc(100% - 32px));
    padding: 0;
    overflow: hidden;
  }
  .library-options[open] {
    display: flex;
    flex-direction: column;
  }
  .library-options > .card-head {
    flex: none;
    position: static;
    align-items: center;
    margin: 0;
    padding: var(--dialog-gutter);
    border-bottom: 1px solid var(--line);
  }
  .library-options > .card-head h2 {
    min-width: 0;
  }
  .library-options .options-body {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--dialog-gutter);
  }
  .options-section {
    display: grid;
    gap: 12px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--line);
  }
  .options-section:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }
  .options-section h3 {
    margin: 0;
    color: var(--muted);
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .options-section .check {
    margin: 0;
    min-height: 44px;
  }
  .options-fields {
    display: grid;
    gap: 14px;
  }
  .purchase-details {
    margin-top: 16px;
  }
  .purchase-summary {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 10px 16px;
  }
  .purchase-summary dd {
    margin: 0;
    text-align: end;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .view-options {
    display: flex;
    gap: 24px;
    border: 0;
    padding: 0;
    margin: 0;
  }
  .view-options .check {
    margin: 0;
  }
  input[type="range"] {
    padding: 0;
  }
  .cover-grid {
    display: grid;
    grid-template-columns: repeat(var(--cover-columns, 1), minmax(0, 1fr));
    gap: 2px;
  }
  .cover-tile {
    position: relative;
    padding: 0;
    border: 0;
    border-radius: 0;
    min-width: 0;
    overflow: hidden;
  }
  @media (hover: hover) {
    .cover-tile:hover,
    .cover-tile:focus-visible {
      z-index: 10;
      transform: scale(1.05);
      outline: 2px solid var(--accent);
      box-shadow: 0 2px 8px #000c;
    }
  }
  .cover-tile {
    transition: transform 120ms ease;
  }
  @media (prefers-reduced-motion: reduce) {
    .cover-tile {
      transition: none;
    }
  }
  .cover-tile > .cover-caption {
    position: absolute;
    bottom: 0;
    inset-inline: 0;
    color: white;
    background: rgb(0 0 0 / 65%);
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 3px 2px;
  }
  .scraper-conflict-icon {
    color: #f5bb35;
    text-shadow: 0 1px 3px #000;
    margin-inline-start: 5px;
  }
  .cover-tile > .scraper-conflict-icon {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 4;
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    margin: 0;
    border-radius: 50%;
    background: #101316dd;
    font-size: 32px;
    pointer-events: none;
  }
  .cover-image {
    aspect-ratio: 2 / 3;
  }
  .cover-flags {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .cover-text-badges {
    position: absolute;
    inset: 6px 6px auto;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 4px;
  }
  .cover-text-stack {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    min-width: 0;
    max-width: 100%;
  }
  .cover-text-flag {
    display: block;
    box-sizing: border-box;
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    padding: 3px 5px;
    border-radius: 3px;
    font-size: 9px;
    font-weight: 800;
    line-height: 1.2;
    box-shadow: 0 1px 4px #0008;
  }
  .cover-flag {
    position: absolute;
    top: 0;
    left: 0;
  }
  .cover-recent-edge {
    position: absolute;
    top: 0;
    left: 0;
    width: 64px;
    height: 64px;
    clip-path: polygon(0 0, 100% 0, 0 100%);
    background: linear-gradient(135deg, #bb4eec, #6b1eb9);
  }
  .cover-flag.flag-watched,
  .cover-flag.flag-progress,
  .cover-flag.flag-watch-soon,
  .cover-flag.flag-recent {
    width: 52px;
    height: 52px;
    clip-path: polygon(0 0, 100% 0, 0 100%);
  }
  .cover-flag.flag-watched .badge-symbol,
  .cover-flag.flag-progress .badge-symbol,
  .cover-flag.flag-watch-soon .badge-symbol {
    position: absolute;
    top: 6px;
    left: 6px;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    box-sizing: border-box;
    border-radius: 50%;
    font-size: 17px;
    font-weight: 900;
  }
  .cover-flag.flag-watched .badge-symbol {
    background: #fff;
    color: #19854a;
  }
  .cover-flag.flag-progress .badge-symbol {
    font-size: 0;
    border: 4px solid #ffde8a;
    border-top-color: #fff;
    box-shadow: 0 1px 3px #9a5c00;
  }
  .cover-flag.flag-watch-soon .badge-symbol svg {
    width: 25px;
    height: 25px;
  }
  .cover-flag.flag-recent .badge-symbol {
    position: absolute;
    top: 4px;
    left: 4px;
    width: 30px;
    height: 30px;
  }
  .cover-flag.flag-recent svg {
    width: 100%;
    height: 100%;
  }
  .cover-flag.flag-favorite {
    left: auto;
    right: 6px;
    width: 30px;
    height: 43px;
    display: grid;
    justify-items: center;
    padding-top: 4px;
    font-size: 24px;
    box-sizing: border-box;
    clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 82%, 0 100%);
  }
  .flag-watched {
    background: #19854a;
    color: #fff;
  }
  .flag-progress {
    background: #d98c06;
    color: #fff;
  }
  .flag-watch-soon {
    background: linear-gradient(135deg, #008bef, #005499);
    color: #fff;
  }
  .flag-recent {
    background: linear-gradient(135deg, #bb4eec, #6b1eb9);
    color: #fff;
  }
  .flag-favorite {
    background: #ffc329;
    color: #241600;
  }
  .cover-text-flag.flag-progress {
    background: #ffbd4a;
    color: #241600;
  }
  .cover-text-flag.flag-watch-soon {
    background: #005e9c;
  }
  .cover-text-flag.flag-recent {
    background: #7130a1;
  }
  .cover-formats {
    position: absolute;
    inset-inline: 3px;
    bottom: 6px;
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
  }
  .has-title .cover-formats {
    bottom: 28px;
  }
  .library-summary-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    margin-top: 5px;
  }
  ${formatBadgeStyles}
  .status-badge {
    display: inline-flex;
    align-items: center;
    white-space: nowrap;
    border-radius: 4px;
    padding: 2px 5px;
    font-size: 11px;
    font-weight: 750;
    line-height: 1.3;
  }
  .cover-formats .format-badge {
    font-size: 9px;
    padding: 1px 3px;
  }

  .library-table {
    table-layout: fixed;
    width: var(--library-width);
    min-width: 100%;
  }
  .library-table td:first-child {
    min-width: 0;
    max-width: none;
  }
  .library-table th {
    position: relative;
    padding: 0;
  }
  .library-table td {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .library-table tbody tr {
    cursor: pointer;
  }
  @media (hover: hover) and (pointer: fine) {
    .library-table tbody tr:hover {
      background: color-mix(in srgb, #1c303e 75%, var(--surface));
    }
  }
  .library-table tbody tr:focus-within {
    background: color-mix(in srgb, var(--accent) 18%, var(--surface));
  }
  .library-table tbody tr:active {
    background: color-mix(in srgb, var(--accent) 28%, var(--surface));
  }
  .list-preview {
    width: min(420px, calc(100vw - 24px));
    pointer-events: none;
    overflow: hidden;
    animation: list-preview-in 150ms ease-out;
  }
  .list-preview .preview-heading {
    display: flex;
    gap: 14px;
    align-items: flex-start;
  }
  .list-preview .preview-poster {
    flex: 0 0 110px;
    aspect-ratio: 2 / 3;
    overflow: hidden;
    border-radius: 5px;
  }
  .list-preview .preview-metadata {
    min-width: 0;
  }
  .list-preview .preview-cast,
  .list-preview .preview-synopsis {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .list-preview .preview-cast {
    -webkit-line-clamp: 3;
  }
  .list-preview .preview-synopsis {
    -webkit-line-clamp: 5;
  }
  @keyframes list-preview-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .list-preview {
      animation: none;
    }
  }
  .library-table .link,
  .library-table td small {
    display: block;
    width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .library-table .sort-heading {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 54px;
    padding: 12px 16px;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: inherit;
    text-align: left;
    white-space: nowrap;
  }
  .sort-heading > span:first-child {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sort-icon {
    flex-shrink: 0;
  }
  .column-resize {
    position: absolute;
    top: 0;
    right: 0;
    height: 100%;
    width: 8px;
    cursor: col-resize;
    touch-action: none;
    border-right: 1px solid var(--line);
  }
  .column-resize:hover {
    background: var(--line);
  }
  .library-table .collection-cell {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    overflow: hidden;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .version-tabs {
    margin-bottom: 16px;
  }
  .library-dialog {
    width: min(850px, calc(100% - 32px));
    overflow-wrap: anywhere;
  }
  .library-dialog .playback-layout {
    padding: 16px 0 0;
  }
  .movie-dialog {
    width: min(920px, calc(100% - 32px));
    --dialog-gutter: clamp(12px, 2vw, 24px);
    padding: var(--dialog-gutter);
    border-radius: 22px;
    --dialog-background: var(--primary-background-color, #f5f7f6);
    container: movie-modal / inline-size;
  }
  .movie-intro {
    position: relative;
    isolation: isolate;
  }
  .has-backdrop .movie-intro {
    padding-top: clamp(64px, 9cqw, 90px);
  }
  .movie-hero {
    position: absolute;
    inset: calc(-1 * var(--dialog-gutter)) calc(-1 * var(--dialog-gutter)) 0;
    height: auto;
    overflow: hidden;
    pointer-events: none;
    z-index: -1;
  }
  .movie-hero::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(
      180deg,
      #0001 20%,
      #0007 50%,
      var(--dialog-background) 100%
    );
  }
  .movie-dialog.has-backdrop {
    --dialog-background: #111416;
    --surface: #1b2023;
    --muted: #bec5c9;
    --line: #ffffff25;
    --primary-text-color: #f4f6f7;
    color: #f4f6f7;
    background: var(--dialog-background);
  }
  .movie-close {
    position: sticky;
    top: 0;
    height: 0;
    z-index: 30;
    display: flex;
    justify-content: flex-end;
    overflow: visible;
  }
  .movie-close .dialog-close {
    background: #111b;
    color: white;
    border-radius: 50%;
  }
  .has-backdrop .movie-intro > .movie-heading {
    position: relative;
    top: auto;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
  }
  .has-backdrop .movie-heading,
  .has-backdrop .movie-summary,
  .has-backdrop .movie-heading-badges {
    position: relative;
    z-index: 1;
  }
  .has-backdrop .movie-heading {
    color: var(--primary-text-color);
  }
  .has-backdrop .movie-intro .detail-link {
    text-shadow:
      0 1px 3px #000c,
      0 0 6px #0009;
  }
  @media (max-width: 600px) {
    .movie-dialog {
      width: calc(100% - 16px);
      --dialog-gutter: 12px;
      border-radius: 16px;
    }
  }
  .movie-heading {
    display: flex;
    align-items: start;
    gap: 20px;
  }
  .movie-heading h2 {
    flex: 1;
    margin: 0;
    font-size: clamp(22px, 2.6vw, 32px);
    line-height: 1.2;
    letter-spacing: -0.025em;
  }
  .movie-heading .detail-link {
    font: inherit;
    text-align: left;
    color: inherit;
    padding: 0;
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .movie-ratings {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    margin-inline-start: auto;
    padding-block: 2px;
    color: inherit;
  }
  .score-chip {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-weight: 600;
    white-space: nowrap;
  }
  .score-chip img {
    width: 30px;
    height: 30px;
    object-fit: contain;
  }
  .score-ring {
    width: 44px;
    height: 44px;
  }
  .score-ring text {
    font-size: 13px;
    font-weight: 700;
    fill: white;
  }
  .movie-summary {
    margin: 10px 0 12px;
    color: var(--muted);
  }
  .movie-heading-badges {
    margin-bottom: 12px;
  }
  .collection-badge {
    --badge-color: #9aafc1;
    --badge-tint: #334453;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
    font-size: 11px;
    font-weight: 700;
    line-height: 1.3;
    padding: 2px 6px;
    min-height: 0;
    border-radius: 999px;
    border: 1px solid var(--badge-color);
    background: linear-gradient(150deg, var(--badge-tint), #101820);
    color: #fff;
    box-shadow: inset 0 1px 3px #ffffff18;
  }
  .collection-badge svg {
    width: 14px;
    height: 14px;
    flex: none;
  }
  .status-badge.status-text {
    border-radius: 3px;
    box-shadow: none;
  }
  .collection-new {
    --badge-color: #27c4f2;
    --badge-tint: #086f95;
  }
  .status-recent {
    --badge-color: #d8acfa;
    --badge-tint: #6b318f;
  }
  .collection-unwatched {
    --badge-color: #ffc107;
    --badge-tint: #795b00;
  }
  .collection-watched {
    --badge-color: #4ee16a;
    --badge-tint: #176d30;
  }
  .collection-favorite {
    --badge-color: #c585f4;
    --badge-tint: #64338b;
  }
  .collection-progress {
    --badge-color: #ffa94d;
    --badge-tint: #86501b;
  }
  .collection-watch-soon {
    --badge-color: #39baff;
    --badge-tint: #075793;
  }
  .movie-dialog .movie-body {
    grid-template-columns: minmax(130px, 190px) minmax(0, 1fr);
    align-items: start;
    padding: clamp(12px, 2vw, 20px);
    gap: clamp(12px, 2vw, 24px);
    background: var(--surface);
    border-radius: 18px;
  }
  .movie-poster {
    width: 100%;
    border-radius: 14px;
  }
  .movie-description {
    min-width: 0;
  }
  .movie-description h3 {
    margin: 0;
    font-size: 20px;
    font-weight: 550;
  }
  .movie-synopsis {
    margin: 10px 0 12px;
  }
  .movie-description hr {
    border: 0;
    border-top: 1px solid var(--line);
    margin: 16px 0;
  }
  .movie-credits {
    margin: 0;
    display: grid;
    gap: 12px;
  }
  .movie-credits dt {
    color: var(--muted);
    font-size: 11px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    margin-bottom: 6px;
  }
  .movie-credits dd {
    margin: 0;
    line-height: 1.7;
  }
  .movie-credits .credit-name {
    display: inline-block;
    white-space: nowrap;
    max-width: 100%;
  }
  .movie-purchases {
    margin-top: 12px;
    font-size: 10.5px;
    overflow-wrap: anywhere;
  }
  .movie-record-details {
    margin-top: 12px;
    font-size: 10.5px;
  }
  .movie-record-details > summary,
  .movie-purchases > summary {
    font-size: 12px;
  }
  .movie-purchases .purchase-edit-link {
    font-size: inherit;
  }
  .movie-purchases .summary-edit {
    display: none;
    margin-left: 0.5rem;
    font-size: inherit;
    min-height: 0;
    padding: 0;
    line-height: inherit;
  }
  .movie-purchases[open] .summary-edit {
    display: inline;
  }
  .version-format-badges {
    margin-top: 10px;
  }
  .detail-badges.version-format-badges .format-badge {
    min-height: 22px;
    font-size: 10px;
    padding: 1px 4px;
  }
  .version-format-badges .dolby-symbol {
    width: 14px;
    height: 10px;
  }
  .version-format-badges .hdr-symbol {
    width: 16px;
    height: 10px;
  }
  @container movie-modal (max-width: 600px) {
    .movie-ratings {
      gap: 5px;
    }
    .score-chip {
      gap: 4px;
      font-size: 12px;
    }
    .score-chip img {
      width: 25px;
      height: 25px;
    }
    .score-ring {
      width: 38px;
      height: 38px;
    }
    .has-backdrop .movie-intro {
      padding-top: clamp(100px, 42cqw, 180px);
    }
    .movie-heading {
      gap: 8px;
    }
    .movie-heading h2 {
      font-size: 22px;
    }
    .movie-hero {
      display: block;
      height: clamp(150px, 56cqw, 240px);
      inset-block-end: auto;
      border-radius: 0;
      overflow: hidden;
    }
    .movie-dialog .movie-body {
      display: grid;
      grid-template-columns: 76px minmax(0, 1fr);
      gap: 8px 12px;
      padding: 0;
      background: transparent;
    }
    .movie-aside {
      display: contents;
    }
    .movie-description {
      display: contents;
    }
    .movie-description > * {
      grid-column: 1 / -1;
    }
    .movie-poster {
      grid-column: 1;
      grid-row: 1 / span 2;
      width: 76px;
      height: 114px;
      border-radius: 8px;
    }
    .movie-description h3 {
      font-size: 16px;
      grid-column: 2;
      grid-row: 1;
    }
    .movie-synopsis {
      grid-column: 2;
      grid-row: 2;
      margin: 0 0 4px;
      font-size: 13px;
      line-height: 1.5;
    }
    .has-backdrop .movie-poster {
      display: none;
    }
    .has-backdrop .movie-description h3,
    .has-backdrop .movie-synopsis {
      grid-column: 1 / -1;
    }
    .movie-description > .detail-badges {
      display: none;
    }
    .movie-record-details {
      grid-column: 1 / -1;
      order: 10;
      margin-top: 0;
      border-top: 0;
      padding-top: 8px;
    }
    .movie-journal {
      grid-column: 1 / -1;
      order: 11;
    }
    .movie-purchases {
      grid-column: 1 / -1;
      order: 12;
    }
    .version-format-badges {
      grid-column: 1 / -1;
      order: 9;
    }
    .movie-credits {
      gap: 10px;
    }
    .movie-credits > div {
      display: grid;
      grid-template-columns: 76px minmax(0, 1fr);
      gap: 8px;
    }
    .movie-credits dt {
      margin: 0;
      font-size: 10px;
      line-height: 1.5;
    }
    .movie-summary,
    .movie-description {
      font-size: 13px;
    }
    .movie-credits dd {
      line-height: 1.5;
      font-size: 13px;
    }
    .movie-summary {
      margin-block: 8px;
      line-height: 1.4;
    }
    .movie-heading-badges {
      gap: 6px;
      margin-bottom: 10px;
    }
  }
  .system-filter-option {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .system-filter-option .check {
    flex: 1;
    min-width: 0;
    margin: 3px 0;
  }
  .facet-groups {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
    gap: 20px;
    margin-top: 20px;
  }
  .filter-intro {
    margin: 12px 0 0;
    color: var(--muted);
    font-size: 13px;
  }
  .facet-groups fieldset {
    position: relative;
    min-width: 0;
    border: 0;
    padding: 16px;
    border-radius: 10px;
    background: var(--secondary-background-color, #f7f9f8);
  }
  .facet-groups legend,
  .people-filters legend {
    font-weight: 600;
    float: left;
    width: 100%;
    margin: 0 0 10px;
    padding: 0;
  }
  .facet-groups legend + *,
  .people-filters legend + * {
    clear: both;
  }
  .facet-heading {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .facet-count {
    flex: 0 0 32px;
    width: 32px;
    text-align: center;
    border-radius: 999px;
    padding: 3px 7px;
    background: var(--surface);
    color: var(--muted);
    font-size: 11px;
    font-weight: 600;
  }
  .facet-clear {
    display: block;
    margin: 0 0 0 auto;
    min-height: 30px;
    padding: 2px 5px;
    border: 0;
    background: transparent;
    color: var(--accent);
    font-size: 12px;
  }
  .facet-options {
    clear: both;
    max-height: 220px;
    overflow: auto;
  }
  .facet-options .check {
    margin: 2px 0;
    min-height: 32px;
  }

  .library-results {
    overflow: visible;
  }
  .library-toolbar {
    position: sticky;
    top: var(--companion-sticky-top, 0px);
    z-index: 8;
    background: var(--surface);
    border-bottom: 1px solid var(--line);
    border-radius: 12px 12px 0 0;
  }
  .library-toolbar form {
    min-width: 0;
  }
  .library-toolbar form label {
    min-width: min(180px, 100%);
  }
  .library-footer {
    position: sticky;
    bottom: 0;
    z-index: 7;
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    align-items: center;
    padding: 7px 12px max(7px, env(safe-area-inset-bottom));
    margin-top: 8px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 8px;
    font-size: 11px;
  }
  .footer-mobile-summary {
    display: none;
  }
  .footer-summary {
    flex: 1 1 360px;
    display: flex;
    flex-wrap: wrap;
    gap: 2px 12px;
    color: var(--muted);
    min-width: 0;
  }
  .footer-actions {
    margin-inline-start: auto;
    gap: 6px;
  }
  .library-footer button {
    min-height: 34px;
    padding: 4px 8px;
    font-size: 11px;
  }
  .library-toolbar > label {
    min-width: 110px;
  }
  .detail-link {
    font: inherit;
    display: inline;
    min-height: 0;
    padding: 2px;
    border-radius: 3px;
    vertical-align: baseline;
  }
  .detail-badges button,
  .detail-badges .collection-badge {
    min-height: 28px;
  }
  .detail-link:hover:not(:disabled) {
    text-decoration: underline;
  }
  .detail-badges {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    align-items: center;
  }
  .rating-badge {
    display: inline-flex;
    align-items: center;
    border-radius: 4px;
    padding: 2px 6px;
    border: 1px solid currentColor;
    font-weight: 800;
    font-size: 12px;
    background: #e8edf2;
    color: #45535f;
    white-space: nowrap;
  }
  .rating-general {
    background: #d5efdd;
    color: #18572c;
  }
  .rating-parental {
    background: #d9eaf8;
    color: #174e78;
  }
  .rating-teen {
    background: #ffebbd;
    color: #704600;
  }
  .rating-restricted,
  .rating-adult {
    background: #f6d6d8;
    color: #8a2330;
  }
  .cover-rating {
    position: absolute;
    bottom: 6px;
    right: 6px;
    max-width: 45%;
    overflow: hidden;
  }
  .cover-rating .rating-badge {
    max-width: 100%;
    font-size: 10px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .has-title .cover-rating {
    bottom: 28px;
  }
  .cover-formats {
    inset-inline-end: auto;
    max-width: 64%;
  }
  .people-filters {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
    margin-top: 16px;
  }
  .people-filters fieldset {
    min-width: 0;
    border: 0;
    padding: 16px;
    border-radius: 10px;
    background: var(--secondary-background-color, #f7f9f8);
  }
  .selected-people {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin: 8px 0;
  }
  .person-chip {
    padding: 3px 8px;
    min-height: 28px;
    font-size: 12px;
  }
  @media (max-width: 480px) {
    #filter-dialog .facet-groups {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media (max-width: 700px) {
    .library-page {
      margin-top: 12px;
    }
    .library-toolbar {
      display: block;
      top: max(
        var(--companion-sticky-top, 0px),
        var(--companion-viewport-top, 0px),
        env(safe-area-inset-top, 0px)
      );
      padding: 6px 8px;
      border-radius: 8px 8px 0 0;
    }
    .library-toolbar .desktop-library-search,
    .library-tools {
      display: none;
    }
    .mobile-library-tools {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      gap: 6px;
    }
    .mobile-library-tools button {
      display: grid;
      place-items: center;
      flex: none;
      width: 44px;
      height: 44px;
      min-height: 44px;
      padding: 10px;
      border-radius: 7px;
    }
    .mobile-library-tools svg,
    .paging-icon svg {
      width: 22px;
      height: 22px;
    }
    .active-shortcut {
      color: var(--primary-color, #03a9f4);
      border-color: currentColor;
    }
    .library-footer.has-mobile-search {
      bottom: calc(38px + max(4px, env(safe-area-inset-bottom, 0px)));
      padding-bottom: 4px;
    }
    .mobile-library-search {
      position: sticky;
      bottom: 0;
      z-index: 8;
      display: flex;
      gap: 4px;
      padding: 4px 8px max(4px, env(safe-area-inset-bottom));
      background: var(--surface);
    }
    .mobile-library-search[hidden] {
      display: none;
    }
    .mobile-library-search input {
      min-width: 0;
      flex: 1;
      height: 34px;
      min-height: 34px;
      padding: 4px 8px;
    }
    .mobile-library-search button {
      width: 34px;
      height: 34px;
      min-height: 34px;
      padding: 6px;
      display: grid;
      place-items: center;
    }
    .mobile-library-search svg {
      width: 18px;
      height: 18px;
    }
    .library-footer {
      flex-wrap: nowrap;
      padding: 4px 8px max(4px, env(safe-area-inset-bottom));
      gap: 4px;
      margin-top: 0;
      border-radius: 6px;
      line-height: 16px;
    }
    .footer-summary {
      flex: 0 1 auto;
      flex-wrap: nowrap;
      overflow: hidden;
      font-size: 10px;
    }
    .footer-summary > span {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .footer-summary .footer-desktop-summary,
    .footer-summary .footer-admin,
    .paging-label {
      display: none;
    }
    .footer-summary .footer-mobile-summary {
      display: inline;
    }
    .library-footer .footer-actions {
      margin-inline-start: 0;
      flex: none;
      flex-wrap: nowrap;
      gap: 2px;
    }
    .library-footer button {
      display: grid;
      place-items: center;
      min-height: 32px;
      width: 32px;
      padding: 4px;
    }
    .paging-icon {
      display: inline-flex;
    }
    .people-filters {
      grid-template-columns: 1fr;
    }
    .facet-groups {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin-top: 12px;
    }
    .facet-groups fieldset,
    .people-filters fieldset {
      padding: 10px;
    }
    .movie-description hr {
      display: none;
    }
    .movie-record-details,
    .movie-purchases,
    .purchase-details,
    .extra-credits,
    .metadata-scores {
      margin-block: 0;
      padding-top: 0;
    }
    .facet-options {
      max-height: min(220px, 35dvh);
    }
  }
  .has-rating .cover-formats {
    max-width: calc(100% - 48px);
  }
  .cover-formats .format-badge {
    max-width: 100%;
    overflow: hidden;
  }
  .cover-formats .cinematic-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
`;
