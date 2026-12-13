import { focusPageNavigation } from "./app-navigation";
import { CoverSession } from "../library/cover";
import { responsiveViewport } from "./viewport";
import { JournalContext } from "./journal";
import { journalStyles } from "./journal.styles";
/** Household journal/library browsing; no management or export requests. */
import { LitElement, html, nothing } from "lit";
import type { PropertyValues } from "lit";
import { ApiError, JournalClient, errorCode, errorMessage } from "../core/api";
import type { Hass, JournalInfo } from "../core/api";
import { styles } from "./styles";
import { entryLayoutStyles } from "./entry-layout.styles";
import { landingPage, rememberPage } from "./navigation";
import { NavigationScroll } from "./navigation-scroll";
import { isLibraryLocation, readLibraryFilters } from "../library/url-filters";
import "../library/library";
import "../playback/now-playing";
import type { LibraryCriterion } from "../library/criteria";
import type { KaleidescapeLibrary } from "../library/library";

export class KaleidescapeReader extends LitElement {
  constructor() {
    super();
    responsiveViewport(this, () => this.requestUpdate());
  }

  static properties = {
    hass: { attribute: false },
    client: { attribute: false },
    narrow: { type: Boolean },
  };
  static styles = [styles, entryLayoutStyles, journalStyles];
  hass?: Hass;
  client?: JournalClient;
  narrow = false;
  private api: JournalClient | null = null;
  private coverSession = new CoverSession();
  private navigationScroll = new NavigationScroll(
    this,
    () =>
      `${this.hass?.user?.id ?? "preview"}:${this.scope?.entry_id ?? ""}:${this.scope?.dataset_id ?? ""}`,
  );
  private connection?: Hass["connection"];
  private userKey = "";
  private generation = 0;
  private scope: JournalInfo | null = null;
  private journal = new JournalContext();
  private loading = false;
  private error = "";
  private journalMovie?: { id: string; title: string };
  private libraryTitleId?: string;
  private libraryCriterion?: LibraryCriterion;
  private playbackPlayer = "";
  private activePage: "now-playing" | "journal" | "library" = "journal";
  private navigationReady = false;
  private controlLocked = false;
  private locationChanged = (event: Event) => {
    if (event.type === "popstate" && this.navigationReady && this.scope) {
      const page = landingPage(
        this.scope.ui_defaults?.default_landing_page,
        false,
        !!this.scope.library_enabled,
      );
      if (page !== this.activePage) {
        this.selectPage(
          page as "now-playing" | "journal" | "library",
          undefined,
          true,
        );
        if (this.activePage !== page) rememberPage(this.activePage);
      }
      return;
    }
    if (
      this.navigationReady &&
      this.scope?.library_enabled &&
      this.activePage !== "library" &&
      isLibraryLocation() &&
      readLibraryFilters()
    )
      this.selectPage("library");
  };

  confirmNavigation() {
    return (
      !this.controlLocked &&
      (this.renderRoot
        .querySelector<KaleidescapeLibrary>("kaleidescape-library")
        ?.confirmNavigation() ??
        true)
    );
  }
  private announcePage() {
    this.dispatchEvent(
      new CustomEvent("page-changed", {
        detail: this.activePage,
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected willUpdate(changed: PropertyValues) {
    if (!changed.has("hass") && !changed.has("client")) return;
    if (this.hass) {
      const key = `${this.hass.user?.id}:${this.hass.user?.is_admin}`;
      if (!this.hass.user || !this.hass.connection.connected) this.bind(null);
      else if (
        this.connection !== this.hass.connection ||
        this.userKey !== key ||
        !this.api
      ) {
        this.connection = this.hass.connection;
        this.userKey = key;
        this.bind(
          new JournalClient({
            callWS: (message) => this.hass!.callWS(message),
            fetchWithAuth: (path, init) => this.hass!.fetchWithAuth(path, init),
          }),
        );
      }
    } else this.bind(this.client ?? null);
  }
  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("location-changed", this.locationChanged);
    window.addEventListener("popstate", this.locationChanged);
    this.requestUpdate("hass");
    this.requestUpdate("client");
  }
  disconnectedCallback() {
    this.navigationScroll.stop();
    super.disconnectedCallback();
    window.removeEventListener("location-changed", this.locationChanged);
    window.removeEventListener("popstate", this.locationChanged);
    this.bind(null);
  }
  private clear() {
    this.coverSession.reset();
    this.controlLocked = false;
    this.generation++;
    this.scope = null;
    this.playbackPlayer = "";
    this.activePage = "journal";
    this.navigationReady = false;
    this.journal = new JournalContext();
    this.journalMovie = undefined;
    this.libraryTitleId = undefined;
    this.libraryCriterion = undefined;
    this.loading = false;
    this.error = "";
  }
  private bind(api: JournalClient | null) {
    if (api === this.api) return;
    this.clear();
    this.api = api;
    this.requestUpdate();
    if (api) void this.refresh();
  }
  private fail(error: unknown) {
    if (errorCode(error) === "unauthorized") this.clear();
    this.error = errorMessage(error);
    this.requestUpdate();
  }
  private async refresh() {
    if (!this.api) return;
    const generation = ++this.generation;
    this.scope = null;
    this.loading = true;
    this.error = "";
    this.requestUpdate();
    try {
      const { entries } = await this.api.info();
      if (generation !== this.generation) return;
      if (!entries[0]?.permissions.read || entries[0].api_version !== 1)
        throw new ApiError("not_ready");
      this.coverSession.bind(entries[0]);
      this.scope = {
        ...entries[0],
        permissions: { read: true, edit: false, export: false },
      };
      if (!this.navigationReady) {
        const page = landingPage(
          this.scope.ui_defaults?.default_landing_page,
          false,
          !!this.scope.library_enabled,
        );
        this.activePage =
          page === "library" || page === "now-playing" ? page : "journal";
        this.navigationReady = true;
      }
      if (this.activePage === "library" && !this.scope.library_enabled)
        this.activePage = "journal";
      rememberPage(this.activePage);
      this.announcePage();
    } catch (error) {
      if (generation === this.generation) this.fail(error);
    } finally {
      if (generation === this.generation) {
        this.loading = false;
        this.requestUpdate();
      }
    }
  }
  private selectPage(
    page: "now-playing" | "journal" | "library",
    target?: {
      movie?: { id: string; title: string };
      libraryTitleId?: string;
      libraryCriterion?: LibraryCriterion;
    },
    fromHistory = false,
  ) {
    if (
      !this.confirmNavigation() ||
      (page === "library" && !this.scope?.library_enabled)
    )
      return;
    this.navigationScroll.save(this.activePage);
    this.libraryTitleId = target?.libraryTitleId;
    this.libraryCriterion = target?.libraryCriterion;
    this.activePage = page;
    if (page === "journal") {
      this.journalMovie = target?.movie;
      if (target?.movie) this.journal = new JournalContext();
    }
    if (!fromHistory) rememberPage(page, true);
    this.announcePage();
    this.requestUpdate();
    void this.updateComplete.then(() => this.navigationScroll.restore(page));
  }
  private navigateFromMenu = (event: CustomEvent<string>) => {
    const page = event.detail;
    if (page === "now-playing" || page === "library" || page === "journal")
      this.navigateAndFocus(page);
  };
  private navigateAndFocus(page: "now-playing" | "library" | "journal") {
    this.selectPage(page);
    if (this.activePage === page)
      void focusPageNavigation(this, page, `reader-${page}`);
  }
  protected render() {
    if (!this.scope)
      return html`<main>
        ${this.error ? html`<p role="alert" class="error">${this.error}</p>` : nothing}
        ${!this.api ? "Sign in to Home Assistant to view the household journal." : this.loading ? "Loading journal…" : html`<button @click=${() => this.refresh()}>Retry connection</button>`}
      </main>`;
    const marquee = this.activePage === "now-playing" && !!this.scope;
    const library = this.activePage === "library" && !!this.scope;
    return html`<main
      class=${marquee ? "marquee-shell" : "marquee-shell library-shell"}
    >
      ${this.error ? html`<p role="alert" class="error">${this.error}</p>` : nothing}
      <section
        id="reader-content"
        @control-lock=${(event: CustomEvent<boolean>) => {
          if (this.controlLocked === event.detail) return;
          this.controlLocked = event.detail;
          this.requestUpdate();
        }}
        role="region"
        aria-label=${library ? "Library" : marquee ? "Now Playing" : "Journal"}
        @playback-started=${(event: CustomEvent<string>) => {
          this.playbackPlayer = event.detail;
          if (this.activePage !== "now-playing") this.selectPage("now-playing");
        }}
      >
        ${
          marquee
            ? html`<kaleidescape-now-playing
                marquee
                .client=${this.api}
                .scope=${this.scope}
                .sidebarAvailable=${!!this.hass && this.narrow}
                .navigationLocked=${this.controlLocked}
                .playerId=${this.playbackPlayer}
                @marquee-navigate=${this.navigateFromMenu}
                @player-changed=${(event: CustomEvent<string>) => {
                  this.playbackPlayer = event.detail;
                }}
                @access-denied=${() => this.fail(new ApiError("unauthorized"))}
                ><slot name="view-mode" slot="view-mode"></slot
              ></kaleidescape-now-playing>`
            : this.activePage === "library" && this.scope
              ? html`<kaleidescape-library
                  .client=${this.api ?? undefined}
                  .scope=${this.scope}
                  .sidebarAvailable=${!!this.hass && this.narrow}
                  .navigationLocked=${this.controlLocked}
                  @marquee-navigate=${this.navigateFromMenu}
                  .coverQueue=${this.coverSession.queue}
                  .pageCache=${this.coverSession.pages}
                  .cacheUser=${this.hass?.user?.id}
                  .openTitleId=${this.libraryTitleId}
                  .openCriterion=${this.libraryCriterion}
                  @access-denied=${() => this.fail(new ApiError("unauthorized"))}
                  @library-disabled=${() => {
                    this.activePage = "journal";
                    void this.refresh();
                  }}
                  ><slot name="view-mode" slot="view-mode"></slot
                ></kaleidescape-library>`
              : html`<kaleidescape-journal
                  .client=${this.api}
                  .scope=${this.scope}
                  .context=${this.journal}
                  .movie=${this.journalMovie}
                  .sidebar=${!!this.hass && this.narrow}
                  .locked=${this.controlLocked}
                  .narrow=${window.innerWidth <= 700}
                  .modeControl=${this.querySelector('[slot="view-mode"]') ? html`<slot name="view-mode"></slot>` : undefined}
                  @marquee-navigate=${this.navigateFromMenu}
                  @journal-refresh=${() => this.refresh()}
                  @access-denied=${() => this.fail(new ApiError("unauthorized"))}
                  @journal-clear-movie=${() => this.selectPage("journal")}
                  @browse-library=${(e: CustomEvent<LibraryCriterion>) => this.selectPage("library", { libraryCriterion: e.detail })}
                ></kaleidescape-journal>`
        }
      </section>
    </main>`;
  }
}
if (!customElements.get("kaleidescape-reader"))
  customElements.define("kaleidescape-reader", KaleidescapeReader);
