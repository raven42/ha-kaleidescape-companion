import { css } from "lit";
import { appToolbarStyles } from "./app-navigation";
import { browseToolbarStyles } from "./browse-toolbar";
import { calendarTotalsStyles } from "./journal-view";

export const journalStyles = css`
  ${appToolbarStyles}
  ${browseToolbarStyles}
  ${calendarTotalsStyles}
  kaleidescape-journal {
    display: block;
    height: 100%;
    min-height: 0;
  }
  .fullscreen-journal {
    container: journal / inline-size;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    color-scheme: dark;
    background: #0d141c;
  }
  .fullscreen-journal [hidden] {
    display: none;
  }
  .journal .entries-header {
    flex: none;
    border-radius: 0;
    z-index: 15;
    background: #151f29;
  }
  .journal .toolbar-button.add-viewing {
    color: var(--accent);
  }
  .journal .menu-popover label {
    min-width: 0;
  }
  #journal-more .view-segments span {
    flex-direction: column;
    gap: 2px;
  }
  #journal-filters,
  #journal-sort {
    padding: 12px;
  }
  .journal .mode-control {
    justify-self: end;
    padding: 0 4px;
  }
  .journal .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .journal > kaleidescape-journal-calendar:not([hidden]),
  .journal[data-mode="year"] > kaleidescape-journal-activity {
    flex: 1;
    min-height: 0;
  }
  .journal > kaleidescape-journal-activity {
    overflow: auto;
    overscroll-behavior: contain;
  }
  .journal .entries-layout {
    height: auto;
    flex: 1;
    min-height: 0;
    grid-template-columns: minmax(225px, 35%) minmax(0, 1fr);
  }
  .journal .entries-list {
    padding: 8px clamp(8px, 1.2cqi, 18px);
  }
  .journal .entries-list .card-head {
    padding: 0 4px;
    margin-bottom: 4px;
    justify-content: space-between;
  }
  .journal
    :is(
      .sort-trigger,
      .back-viewings,
      .journal-detail-actions button,
      .entries-footer button
    ) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: 44px;
  }
  .journal svg {
    width: 20px;
    height: 20px;
  }
  .journal .sort-trigger {
    border: 0;
    background: transparent;
  }
  .journal .entries-detail {
    padding: clamp(12px, 2.5cqi, 34px);
  }
  .journal .entry-list {
    padding: 2px;
  }
  .journal .journal-row {
    padding: 0;
    border: 0;
    margin: 2px 0;
  }
  .journal .journal-row button {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 4px 8px;
    width: 100%;
    padding: 9px 12px;
    border: 1px solid transparent;
    border-inline-start: 3px solid transparent;
    border-radius: 7px;
    background: var(--surface);
    text-align: start;
    transition: background-color 140ms;
  }
  .journal .journal-row button:hover {
    background: #20313d;
  }
  .journal .journal-row.selected {
    background: transparent;
  }
  .journal .journal-row.selected button {
    background: #233b48;
    border-inline-start-color: var(--accent);
  }
  .journal-row.selected strong {
    color: var(--accent);
  }
  .journal-row strong {
    grid-column: 1/-1;
    overflow-wrap: anywhere;
  }
  .journal-row time,
  .journal-row-status {
    font-size: 12px;
    color: var(--muted);
  }
  .journal [data-status="partial"] {
    color: #f0bd70;
  }
  .journal .completion[data-status="completed"] {
    color: #8bd9b0;
  }
  .journal .pinned-label {
    color: var(--muted);
    font-size: 12px;
    border: 0;
  }
  .viewing-header {
    display: flex;
    align-items: center;
    gap: clamp(10px, 2cqi, 24px);
  }
  .viewing-header kaleidescape-viewing-library {
    flex: none;
    max-width: 35%;
  }
  .viewing-header time {
    color: var(--muted);
  }
  .journal-title {
    font-size: clamp(19px, 3cqi, 32px);
    margin: 0 0 5px;
    overflow-wrap: anywhere;
  }
  .journal-title button {
    font: inherit;
  }
  .completion {
    margin: 4px 0;
  }
  .journal-summary {
    display: grid;
    gap: 8px;
    margin: 16px 0;
    padding: 14px 0;
    border-block: 1px solid var(--line);
  }
  .journal-summary div {
    display: grid;
    grid-template-columns: minmax(70px, 1fr) 2fr;
    gap: 12px;
  }
  .journal-summary dt,
  .timeline small {
    color: var(--muted);
  }
  .journal-summary dd {
    margin: 0;
    text-align: end;
  }
  .journal-detail-actions {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .journal-detail-actions button {
    background: transparent;
  }
  .journal .timeline ol {
    list-style: none;
    padding: 0;
  }
  .timeline li {
    border-inline-start: 2px solid var(--accent);
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 4px 12px;
    padding: 4px 10px;
    margin-block: 8px;
  }
  .timeline small {
    grid-column: 2;
  }
  .journal details {
    margin: 16px 0;
  }
  .journal-notes {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .journal .entries-footer {
    flex: none;
    position: static;
    display: flex;
    flex-wrap: wrap;
    border-radius: 0;
    gap: 4px 12px;
    padding: 4px 10px;
  }
  .fullscreen-journal .calendar-empty-notice {
    display: inline;
  }
  .journal .entries-footer .pagination {
    margin-inline-start: auto;
    display: flex;
  }
  .journal .movie-filter,
  .journal > .error {
    margin: 0;
    padding: 6px 12px;
  }
  .journal .movie-filter button {
    min-height: 36px;
  }
  .journal-dialog {
    width: min(860px, calc(100% - 32px));
  }
  .journal-dialog .editor {
    padding: 0;
  }
  .journal-dialog .delete-viewing {
    margin-inline-end: auto;
    order: 0;
  }
  .journal .back-viewings {
    background: transparent;
    color: var(--accent);
    border: 0;
  }
  @container journal (max-width: 700px) {
    .journal .entries-layout {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
    }
    .journal .entries-footer .pagination button span {
      display: none;
    }
    .journal .journal-detail-dialog:modal {
      width: min(100%, 540px);
      max-height: calc(var(--companion-viewport-height, 100dvh) - 24px);
      border: 1px solid var(--line);
      padding: var(--dialog-gutter);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .journal .journal-row button {
      transition: none;
    }
  }
`;
