import { css, html, nothing } from "lit";
import type { LitElement, ReactiveController, TemplateResult } from "lit";
import { actionIcon } from "./action-icons";
import companionIcon from "./assets/companion-icon.png?inline";
import { PAGES } from "./navigation";
import type { Page } from "./navigation";

/** One open toolbar disclosure per view. Dialogs use native modal focus. */
export class ToolbarPopovers implements ReactiveController {
  open = "";
  constructor(private host: LitElement) {
    host.addController(this);
  }
  private trigger(id: string) {
    return this.host.renderRoot?.querySelector<HTMLButtonElement>(
      `button[aria-controls="${id}"]`,
    );
  }
  private outside = (event: Event) => {
    const disclosure = this.trigger(this.open)?.parentElement;
    const path = event.composedPath();
    if (!disclosure) return this.close();
    if (path.includes(disclosure)) return;
    // A switch supplied by the panel belongs to this menu through its slot.
    const insideSlot = [...disclosure.querySelectorAll("slot")].some((slot) =>
      slot
        .assignedElements({ flatten: true })
        .some((element) => path.includes(element)),
    );
    if (!insideSlot) this.close();
  };
  private escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    this.close(true);
  };
  toggle(id: string) {
    if (this.open === id) return this.close(true);
    this.close();
    this.open = id;
    document.addEventListener("pointerdown", this.outside, true);
    document.addEventListener("focusin", this.outside, true);
    document.addEventListener("keydown", this.escape);
    this.host.requestUpdate();
    void this.host.updateComplete.then(() => {
      if (this.open !== id) return;
      const panel = this.host.renderRoot.querySelector(`#${id}`);
      const target =
        panel?.querySelector<HTMLElement>(
          '[aria-current="page"]:not(:disabled), input:checked:not(:disabled), select',
        ) ?? panel?.querySelector<HTMLElement>("button:not(:disabled)");
      target?.focus({ preventScroll: true });
    });
  }
  close(focus = false) {
    if (!this.open) return;
    const trigger = this.trigger(this.open);
    this.open = "";
    document.removeEventListener("pointerdown", this.outside, true);
    document.removeEventListener("focusin", this.outside, true);
    document.removeEventListener("keydown", this.escape);
    this.host.requestUpdate();
    if (focus) trigger?.focus({ preventScroll: true });
  }
  hostDisconnected() {
    this.close();
  }
}

export async function focusPageNavigation(
  host: LitElement,
  page: Page,
  tabId: string,
) {
  await host.updateComplete;
  if (page === "library" || page === "now-playing" || page === "journal") {
    const view = host.renderRoot.querySelector<
      LitElement & { focusNavigation(): void }
    >(`kaleidescape-${page}`);
    await view?.updateComplete;
    if (view?.isConnected) view.focusNavigation();
  } else
    host.renderRoot
      .querySelector<HTMLButtonElement>(`#${tabId}`)
      ?.focus({ preventScroll: true });
}

export function applicationNavigation(
  host: LitElement,
  menus: ToolbarPopovers,
  current: Page,
  options: {
    library: boolean;
    admin: boolean;
    locked: boolean;
    sidebar: boolean;
    extras?: TemplateResult;
  },
) {
  const id = "marquee-navigation";
  return html`<div class="app-menu">
      <button
        type="button"
        class="toolbar-button"
        id="app-menu-button"
        aria-label="Application menu"
        title="Application menu"
        aria-controls=${id}
        aria-expanded=${menus.open === id}
        @click=${() => menus.toggle(id)}
      >
        ${actionIcon("menu")}
      </button>
      <nav
        id=${id}
        class="menu-popover"
        aria-label="Companion pages"
        ?hidden=${menus.open !== id}
      >
        ${PAGES.filter(
          ({ id }) =>
            (id !== "library" || options.library) &&
            (options.admin || (id !== "database" && id !== "settings")),
        ).map(
          ({ id, label }) =>
            html`<button
              type="button"
              aria-current=${id === current ? "page" : nothing}
              ?disabled=${options.locked}
              @click=${() => {
                menus.close(true);
                if (id !== current)
                  host.dispatchEvent(
                    new CustomEvent("marquee-navigate", {
                      detail: id,
                      bubbles: true,
                      composed: true,
                    }),
                  );
              }}
            >
              ${label}
            </button>`,
        )}
        ${options.extras}
        ${
          options.sidebar
            ? html`<button
                type="button"
                @click=${() => {
                  menus.close(true);
                  host.dispatchEvent(
                    new CustomEvent("hass-toggle-menu", {
                      bubbles: true,
                      composed: true,
                    }),
                  );
                }}
              >
                Home Assistant sidebar
              </button>`
            : nothing
        }
      </nav>
    </div>
    <img class="app-brand" src=${companionIcon} alt="" />`;
}

export const appToolbarStyles = css`
  .now-playing,
  .fullscreen-library,
  .fullscreen-journal {
    --accent: #80d5ed;
    --surface: #18232d;
    --line: #ffffff2e;
    --muted: #b5c3cd;
    --primary-text-color: #f3f7fa;
    --secondary-text-color: var(--muted);
    --primary-color: var(--accent);
    --card-background-color: #18232d;
    --secondary-background-color: #223341;
    --divider-color: #ffffff2e;
    --text-primary-color: #092029;
    color: var(--primary-text-color);
    color-scheme: dark;
  }
  .app-brand {
    width: 32px;
    height: 32px;
    object-fit: contain;
    flex: none;
  }
  .app-menu,
  .toolbar-disclosure {
    position: relative;
    flex: none;
  }
  .menu-popover {
    position: absolute;
    z-index: 10;
    inset-inline-start: 0;
    inset-block-start: calc(100% + 6px);
    width: min(260px, calc(100cqi - 24px));
    max-height: min(70dvh, 32rem);
    overflow-y: auto;
    overscroll-behavior: contain;
    display: grid;
    gap: 2px;
    padding: 8px;
    border: 1px solid var(--line);
    background: #141f29;
    color: #f3f7fa;
    border-radius: 14px;
    box-shadow: 0 18px 48px #0008;
    animation: reveal-menu 140ms ease-out;
  }
  .menu-popover[hidden] {
    display: none;
  }
  .menu-popover button {
    min-height: 44px;
    text-align: start;
    border: 0;
    background: transparent;
    color: inherit;
  }
  .menu-popover [aria-current="page"] {
    color: var(--accent);
    background: #223442;
  }
  .menu-popover button:focus-visible,
  .toolbar-button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  @keyframes reveal-menu {
    from {
      opacity: 0;
      transform: translateY(-3px);
    }
  }
  @container (max-width: 480px) {
    .app-brand {
      width: 28px;
      height: 28px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .menu-popover {
      animation: none;
    }
  }
`;
