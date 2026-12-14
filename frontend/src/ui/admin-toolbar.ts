import { css, html, nothing, type LitElement, type TemplateResult } from "lit";
import {
  applicationNavigation,
  appToolbarStyles,
  ToolbarPopovers,
} from "./app-navigation";
import { browseToolbarStyles } from "./browse-toolbar";
import { actionIcon } from "./action-icons";
import type { JournalInfo } from "../core/api";

export const adminStyles = [
  appToolbarStyles,
  browseToolbarStyles,
  css`
    :host {
      display: block;
      height: 100%;
      min-height: 0;
    }
    .fullscreen-admin {
      height: 100%;
      min-height: 0;
      display: flex;
      flex-direction: column;
      container-type: inline-size;
      background: #0d151d;
      --primary-background-color: #0d151d;
    }
    .library-topbar {
      position: relative;
      z-index: 20;
      flex: none;
    }
    .admin-body {
      /* Anchor absolute field descriptions inside the scrolling Settings body. */
      position: relative;
      min-height: 0;
      flex: 1;
      overflow: auto;
      overscroll-behavior: contain;
    }
    .menu-popover button {
      width: 100%;
    }
    .toolbar-disclosure .menu-popover {
      min-width: min(220px, 90cqi);
    }
    ::slotted(.mode-control) {
      display: flex;
      justify-content: flex-end;
      margin: 0;
      padding: 6px;
      border-top: 1px solid var(--line);
    }
  `,
];

export function adminToolbar(
  host: LitElement,
  menus: ToolbarPopovers,
  page: "database" | "settings",
  scope: JournalInfo | undefined,
  sidebar: boolean,
  locked: boolean,
  actions?: TemplateResult,
  tools?: TemplateResult,
) {
  const title = page === "database" ? "Database" : "Settings";
  const id = page + "-more";
  return html`<div class="library-topbar" role="toolbar" aria-label=${title}>
    ${applicationNavigation(host, menus, page, { admin: !!scope?.permissions.edit, library: !!scope?.library_enabled, locked, sidebar })}
    <h1>${title}</h1>
    <div class="library-context-actions">
      ${actions ?? nothing}
      <div class="toolbar-disclosure">
        <button
          type="button"
          class="toolbar-button"
          aria-label=${"More " + title + " options"}
          title="More options"
          aria-controls=${id}
          aria-expanded=${menus.open === id}
          @click=${() => menus.toggle(id)}
        >
          ${actionIcon("more")}
        </button>
        <div id=${id} class="menu-popover" ?hidden=${menus.open !== id}>
          ${tools ?? nothing}<slot name="view-mode"></slot>
        </div>
      </div>
    </div>
  </div>`;
}
