/** Now Playing for the Companion marquee and its embedded dashboard card. */
import { counted } from "../core/text";
import { formatBadgeStyles, renderFormatBadges } from "../library/badges";
import { LitElement, html, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { marqueeStyles } from "./now-playing.styles";
import { marqueeState, showsMovie, stateLabel } from "./marquee-state";
import type { MarqueeState } from "./marquee-state";
import { MarqueeArtwork } from "./marquee-artwork";
import { PAGES } from "../ui/navigation";
import type { PropertyValues } from "lit";
import { errorCode, JournalClient } from "../core/api";
import type { JournalInfo, NowPlayingPlayer } from "../core/api";
import { styles } from "../ui/styles";
import "./controls";
import type { DeviceControls } from "./controls";
import { actionIcon } from "../ui/action-icons";
import { PreferenceStore } from "../ui/preference-store";
import { closeButton, dismissBackdrop } from "../ui/dialog";
import {
  DEFAULT_REMOTE_VISIBILITY,
  directionalPad,
  directionalPadStyles,
  REMOTE_VISIBILITY_OPTIONS,
  icon,
} from "./remote";
import type { RemoteVisibility } from "./remote";

const LOCATION: Record<string, string> = {
  content: "Main content",
  credits: "Credits",
  intermission: "Intermission",
  disc_menu: "Disc menu",
  none: "No active content",
};

export class KaleidescapeNowPlaying extends LitElement {
  static properties = {
    client: { attribute: false },
    scope: { attribute: false },
    playerId: {},
    compact: { type: Boolean, reflect: true },
    showControls: { type: Boolean },
    marquee: { type: Boolean, reflect: true },
    navigationLocked: { type: Boolean },
    sidebarAvailable: { type: Boolean },
    menuOpen: { state: true },
  };
  static styles = [
    styles,
    formatBadgeStyles,
    directionalPadStyles,
    marqueeStyles,
  ];
  client?: JournalClient;
  scope?: JournalInfo;
  playerId = "";
  compact = false;
  marquee = false;
  navigationLocked = false;
  sidebarAvailable = false;
  private menuOpen = false;
  private get controls() {
    return this.renderRoot.querySelector<DeviceControls>(
      "kaleidescape-device-controls",
    );
  }
  private get state(): MarqueeState {
    const id = this.player?.control_player_id;
    return marqueeState(
      this.player,
      !!id && this.controls?.startingPlayerId === id,
    );
  }
  showControls = true;
  private liveTyping = false;
  private movieTab: "overview" | "cast" | "details" = "overview";
  private remoteVisibility: RemoteVisibility = { ...DEFAULT_REMOTE_VISIBILITY };
  private preferences?: PreferenceStore;
  private preferenceError = "";
  private async loadPreferences() {
    this.preferences?.dispose();
    this.preferences = undefined;
    this.liveTyping = false;
    this.remoteVisibility = { ...DEFAULT_REMOTE_VISIBILITY };
    if (!this.client || !this.scope?.permissions.read) return;
    const store = new PreferenceStore(
      this.client,
      this.scope,
      false,
      (error) => {
        if (store !== this.preferences) return;
        this.preferenceError = error
          ? "Could not save Now Playing options."
          : "";
        this.requestUpdate();
      },
      "interface",
    );
    this.preferences = store;
    try {
      const values = await store.load();
      if (store === this.preferences) {
        this.liveTyping = values.live_search_input === true;
        this.remoteVisibility = Object.fromEntries(
          REMOTE_VISIBILITY_OPTIONS.map(([key]) => [
            key,
            values[key] !== false,
          ]),
        ) as RemoteVisibility;
      }
    } catch {
      if (store === this.preferences)
        this.preferenceError = "Could not load Now Playing options.";
    }
    this.requestUpdate();
  }
  private boundClient?: JournalClient;
  private boundScope = "";
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private clockTimer?: ReturnType<typeof setInterval>;
  private poster = new MarqueeArtwork();
  private backdrop = new MarqueeArtwork();
  private command?: {
    operation: string;
    state: MarqueeState;
    target: string;
    movie: string;
    until: number;
  };
  private commandMessage = "";
  private player: NowPlayingPlayer | null = null;
  private previousMoviePosition?: { seconds: number; updated?: string | null };
  private loading = false;
  private refreshAfterSeek = false;
  private observed = false;
  private denied = false;
  private error = "";

  private readonly visibility = () => {
    this.reset();
    if (!document.hidden) void this.refresh();
  };

  connectedCallback() {
    super.connectedCallback();
    document.addEventListener("visibilitychange", this.visibility);
    this.requestUpdate("client");
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener("visibilitychange", this.visibility);
    this.preferences?.dispose();
    this.preferences = undefined;
    this.reset();
  }
  protected willUpdate(changed: PropertyValues) {
    if (!["client", "scope", "playerId"].some((name) => changed.has(name)))
      return;
    const key = this.scope?.permissions.read
      ? `${this.scope.entry_id}:${this.scope.dataset_id}:${!!this.scope.permissions.edit}:${!!this.scope.library_enabled}:${this.playerId}`
      : "";
    if (this.boundClient !== this.client || this.boundScope !== key) {
      this.reset();
      this.boundClient = this.client;
      this.boundScope = key;
      void this.loadPreferences();
      void this.refresh();
    } else if (changed.has("client") && !this.timer && !this.loading) {
      void this.refresh();
    }
  }
  private reset() {
    this.generation++;
    this.closeMenu();
    this.controls?.closeSearch();
    this.command = undefined;
    this.commandMessage = "";
    this.renderRoot
      .querySelector<HTMLDialogElement>("#confirm-standby")
      ?.close();
    clearTimeout(this.timer);
    clearInterval(this.clockTimer);
    this.clockTimer = undefined;
    this.timer = undefined;
    this.poster.clear();
    this.backdrop.clear();
    this.player = null;
    this.previousMoviePosition = undefined;
    this.observed = false;
    this.refreshAfterSeek = false;
    this.loading = this.denied = false;
    this.error = "";
    this.requestUpdate();
  }
  private async refresh(explicit = false) {
    if (
      !this.isConnected ||
      document.hidden ||
      !this.client ||
      !this.boundScope ||
      this.loading
    )
      return;
    clearTimeout(this.timer);
    const client = this.client,
      scope = this.scope!,
      generation = ++this.generation;
    this.loading = true;
    this.denied = false;
    this.requestUpdate();
    try {
      const { players } = await client.nowPlaying(
        scope,
        this.playerId || undefined,
      );
      if (generation !== this.generation) return;
      const previous = this.player;
      this.observed = true;
      this.error = "";
      this.player = this.playbackSample(players[0] ?? null, previous);
      if (
        this.state !== "ready" ||
        previous?.control_player_id !== this.player?.control_player_id
      )
        this.controls?.closeSearch();
      if (
        this.confirmTarget &&
        (!showsMovie(this.state) ||
          this.confirmTarget.player !== this.player?.control_player_id ||
          this.confirmTarget.movie !== this.movieIdentity(this.player))
      ) {
        this.renderRoot
          .querySelector<HTMLDialogElement>("#confirm-standby")
          ?.close();
      }
      this.observeCommand(explicit);
      if (this.movieIdentity(previous) !== this.movieIdentity(this.player))
        this.movieTab = "overview";
      clearInterval(this.clockTimer);
      this.clockTimer =
        this.state === "playing" && this.player?.position_updated_at
          ? setInterval(() => this.requestUpdate(), 1000)
          : undefined;
      this.updateArtwork();
      // A physical power change can make the remote's earlier readiness read stale.
      if (
        previous &&
        this.player?.control_player_id &&
        (previous.power_state !== this.player.power_state ||
          previous.available !== this.player.available) &&
        !this.controls?.startingPlayerId
      )
        void this.controls?.refresh();
    } catch (error) {
      if (generation !== this.generation) return;
      this.observed = true;
      this.player = null;
      this.controls?.closeSearch();
      this.renderRoot
        .querySelector<HTMLDialogElement>("#confirm-standby")
        ?.close();
      this.command = undefined;
      this.commandMessage = "";
      clearInterval(this.clockTimer);
      this.clockTimer = undefined;
      this.poster.clear();
      this.backdrop.clear();
      this.denied = errorCode(error) === "unauthorized";
      this.error = this.denied
        ? "Now Playing access is unavailable. Check your account and source permissions."
        : "Now Playing could not refresh. Check the connection or refresh again.";
    } finally {
      if (generation === this.generation) {
        this.loading = false;
        this.requestUpdate();
        if (!this.denied && this.isConnected && !document.hidden)
          this.timer = setTimeout(
            () => void this.refresh(),
            this.refreshAfterSeek ? 0 : 5000,
          );
        this.refreshAfterSeek = false;
      }
    }
  }
  private movieIdentity(player: NowPlayingPlayer | null) {
    return player?.content_key ?? player?.raw_content_id ?? player?.title ?? "";
  }
  private playbackSample(
    current: NowPlayingPlayer | null,
    previous: NowPlayingPlayer | null,
  ) {
    const state = marqueeState(current, false);
    if (!current || !showsMovie(state)) {
      this.previousMoviePosition = undefined;
      return current;
    }
    const samePlayer = previous && previous.entity_id === current.entity_id;
    const identity = this.movieIdentity(current);
    if (
      samePlayer &&
      identity &&
      this.movieIdentity(previous) !== identity &&
      previous.position_seconds != null
    ) {
      this.previousMoviePosition = {
        seconds: previous.position_seconds,
        updated: previous.position_updated_at,
      };
    }
    if (this.previousMoviePosition && current.position_seconds == null)
      return current;
    if (
      this.previousMoviePosition &&
      this.previousMoviePosition.seconds === current.position_seconds &&
      this.previousMoviePosition.updated === current.position_updated_at
    ) {
      // HA can announce a new title before it publishes that title's first position.
      return { ...current, position_seconds: null };
    }
    this.previousMoviePosition = undefined;
    if (
      samePlayer &&
      current.content_key &&
      current.content_key === previous.content_key &&
      (state === "intermission" || state === "paused")
    ) {
      return {
        ...current,
        title: current.title ?? previous.title,
        duration_seconds: current.duration_seconds ?? previous.duration_seconds,
        position_seconds: current.position_seconds ?? previous.position_seconds,
      };
    }
    return current;
  }
  private updateArtwork() {
    const player = this.player;
    const client = this.client!;
    const scope = this.scope!;
    if (!player || !showsMovie(this.state)) {
      this.poster.clear();
      this.backdrop.clear();
      return;
    }
    const identity = [player.entity_id, this.movieIdentity(player)];
    const libraryPoster = scope.library_enabled && player.movie?.artwork_key;
    const backdrop = scope.library_enabled && player.movie?.backdrop_key;
    const entity = player.artwork_key && player.entity_id;
    const changed = () => this.requestUpdate();
    const denied = () => {
      this.reset();
      this.denied = true;
      this.error =
        "Now Playing access is unavailable. Check your account and source permissions.";
    };
    const reads = [];
    if (libraryPoster)
      reads.push((signal: AbortSignal) =>
        client.libraryArtwork(scope, libraryPoster, signal),
      );
    if (entity)
      reads.push((signal: AbortSignal) => client.artwork(entity, signal));
    void this.poster.update(
      JSON.stringify([...identity, libraryPoster, player.artwork_key]),
      reads,
      changed,
      denied,
    );
    void this.backdrop.update(
      JSON.stringify([...identity, backdrop]),
      backdrop
        ? [(signal) => client.libraryArtwork(scope, backdrop, signal)]
        : [],
      changed,
      denied,
    );
  }
  private artworkImage(artwork: MarqueeArtwork, kind: "poster" | "backdrop") {
    const url = artwork.url;
    return url
      ? keyed(
          url,
          html`<img
            class=${kind}
            src=${url}
            alt=${kind === "poster" ? "Current movie cover" : ""}
            @error=${() => {
              if (artwork.url === url) {
                artwork.failed();
                this.requestUpdate();
              }
            }}
          />`,
        )
      : nothing;
  }
  private refreshAll() {
    if (!this.poster.url) this.poster.clear();
    if (!this.backdrop.url) this.backdrop.clear();
    if (!this.command) this.commandMessage = "";
    void this.refresh(true);
    void this.controls?.refresh();
  }
  private canSend(operation: string) {
    return (
      !this.command &&
      !!this.controls?.canTransport(operation, this.player?.control_player_id)
    );
  }
  private observeCommand(explicit: boolean) {
    const command = this.command;
    if (!command) return;
    const state = this.state;
    if (
      this.player?.control_player_id !== command.target ||
      state !== command.state ||
      this.movieIdentity(this.player) !== command.movie
    ) {
      this.command = undefined;
      this.commandMessage = "";
    } else if (Date.now() >= command.until) {
      if (explicit) {
        this.command = undefined;
        this.commandMessage = `The player still reports ${stateLabel[state].toLowerCase()}.`;
      } else {
        this.commandMessage =
          "The player has not reported a change. Refresh to check its state.";
      }
    }
  }
  private async send(
    operation: string,
    label = operation,
    standbyConfirmed = false,
  ) {
    const player = this.player,
      controls = this.controls;
    if (!player?.control_player_id || !controls || !this.canSend(operation))
      return;
    const command = (this.command = {
      operation,
      state: this.state,
      target: player.control_player_id,
      movie: this.movieIdentity(player),
      until: Infinity,
    });
    this.commandMessage = `Sending ${label.toLowerCase()}…`;
    this.requestUpdate();
    const outcome = await controls.transport(
      operation,
      command.target,
      standbyConfirmed,
    );
    if (command !== this.command) return;
    const waitForChange = [
      "power_on",
      "power_off",
      "pause",
      "resume",
      "stop",
      "intermission",
    ].includes(operation);
    if (
      waitForChange &&
      (outcome === "acknowledged" || outcome === "state_observed")
    ) {
      command.until = Date.now() + (operation === "power_on" ? 120000 : 15000);
      this.commandMessage = "Waiting for the player…";
      void this.refresh();
    } else {
      this.command = undefined;
      this.commandMessage = "";
    }
    this.requestUpdate();
  }
  private get powerOperation() {
    return this.state === "standby" ? "power_on" : "power_off";
  }
  private confirmTarget?: { player: string; movie: string };
  private power() {
    const operation = this.powerOperation;
    if (
      !this.canSend(operation) ||
      ["unavailable", "transitioning"].includes(this.state)
    )
      return;
    if (operation === "power_off" && showsMovie(this.state)) {
      this.confirmTarget = {
        player: this.player!.control_player_id!,
        movie: this.movieIdentity(this.player),
      };
      this.renderRoot
        .querySelector<HTMLDialogElement>("#confirm-standby")
        ?.showModal();
    } else
      void this.send(
        operation,
        operation === "power_on" ? "Power on" : "Standby",
      );
  }
  private standbyDialog() {
    return html`<dialog
      id="confirm-standby"
      class="database-dialog"
      aria-labelledby="standby-title"
      @click=${dismissBackdrop}
      @close=${() => {
        this.confirmTarget = undefined;
      }}
    >
      <h2 id="standby-title">Put the theater in standby?</h2>
      <p>
        This will interrupt playback on
        ${this.player?.name || "the selected player"}.
      </p>
      <div class="dialog-footer">
        <button
          autofocus
          @click=${() => this.renderRoot.querySelector<HTMLDialogElement>("#confirm-standby")?.close()}
        >
          Cancel
        </button>
        <button
          class="primary"
          @click=${() => {
            const target = this.confirmTarget;
            this.renderRoot
              .querySelector<HTMLDialogElement>("#confirm-standby")
              ?.close();
            if (
              target &&
              showsMovie(this.state) &&
              target.player === this.player?.control_player_id &&
              target.movie === this.movieIdentity(this.player)
            )
              void this.send("power_off", "Standby", true);
          }}
        >
          Enter standby
        </button>
      </div>
    </dialog>`;
  }
  private closeMenu(focus = false) {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    document.removeEventListener("pointerdown", this.outsideMenu, true);
    document.removeEventListener("keydown", this.menuEscape);
    if (focus)
      this.renderRoot
        .querySelector<HTMLButtonElement>("#app-menu-button")
        ?.focus();
  }
  private outsideMenu = (event: Event) => {
    const menu = this.renderRoot.querySelector(".app-menu");
    if (menu && !event.composedPath().includes(menu)) this.closeMenu();
  };
  private menuEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape" && this.menuOpen) {
      event.preventDefault();
      this.closeMenu(true);
    }
  };
  private toggleMenu() {
    if (this.menuOpen) return this.closeMenu(true);
    this.menuOpen = true;
    document.addEventListener("pointerdown", this.outsideMenu, true);
    document.addEventListener("keydown", this.menuEscape);
    void this.updateComplete.then(() =>
      this.renderRoot
        .querySelector<HTMLButtonElement>('[aria-current="page"]')
        ?.focus(),
    );
  }
  focusNavigation() {
    this.renderRoot
      .querySelector<HTMLButtonElement>("#app-menu-button")
      ?.focus();
  }
  private optionsButton(inMenu: boolean) {
    return html`<button
      type="button"
      class=${inMenu ? "" : "toolbar-button has-label"}
      aria-label="Now Playing options"
      title="Now Playing options"
      aria-haspopup="dialog"
      aria-controls="now-playing-options"
      @click=${() => {
        this.closeMenu(true);
        this.renderRoot
          .querySelector<HTMLDialogElement>("#now-playing-options")
          ?.showModal();
      }}
    >
      ${inMenu ? "Now Playing options" : html`<span class="now-options-icon" aria-hidden="true">${actionIcon("options")}</span><span class="now-options-label">Options</span>`}
    </button>`;
  }
  private applicationMenu() {
    return html`<div class="app-menu">
      <button
        type="button"
        class="toolbar-button"
        id="app-menu-button"
        aria-label="Application menu"
        aria-controls="marquee-navigation"
        aria-expanded=${this.menuOpen}
        @click=${this.toggleMenu}
      >
        ${icon("menu")}
      </button>
      <nav
        id="marquee-navigation"
        class="menu-popover"
        aria-label="Companion pages"
        ?hidden=${!this.menuOpen}
      >
        ${PAGES.filter(
          ({ id }) =>
            (id !== "library" || this.scope?.library_enabled) &&
            (this.scope?.permissions.edit ||
              (id !== "settings" && id !== "database")),
        ).map(
          ({ id, label }) =>
            html`<button
              type="button"
              aria-current=${id === "now-playing" ? "page" : nothing}
              ?disabled=${this.navigationLocked}
              @click=${() => {
                this.closeMenu(true);
                if (id !== "now-playing")
                  this.dispatchEvent(
                    new CustomEvent("marquee-navigate", { detail: id }),
                  );
              }}
            >
              ${label}
            </button>`,
        )}
        ${
          this.controls?.hasPlayerChoices
            ? html`<button
                type="button"
                ?disabled=${!this.controls.canChoosePlayer}
                @click=${() => {
                  this.closeMenu(true);
                  void this.controls?.choosePlayer();
                }}
              >
                Choose Player
              </button>`
            : nothing
        }
        ${this.showControls ? this.optionsButton(true) : nothing}
        <slot name="view-mode"></slot>
        ${
          this.sidebarAvailable
            ? html`<button
                @click=${() => {
                  this.closeMenu(true);
                  this.dispatchEvent(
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
    </div>`;
  }
  private toolbar() {
    const state = this.state;
    const powerLabel =
      state === "unavailable" || state === "transitioning"
        ? "Power unavailable"
        : state === "standby"
          ? "Power on"
          : "Enter standby";
    return html`<header class="marquee-toolbar">
      <div class="toolbar-title">
        ${this.marquee ? this.applicationMenu() : nothing}
        <h2>Now Playing</h2>
        ${this.player?.name ? html`<span class="target-name">${this.player.name}</span>` : nothing}
      </div>
      <div class="player-actions">
        ${
          this.showControls
            ? html`<button
                type="button"
                class="toolbar-button has-label"
                aria-label="Open remote"
                title="Open remote"
                ?disabled=${!this.scope?.permissions.read}
                @click=${() => void this.controls?.openRemote()}
              >
                ${icon("remote")}<span class="button-label">Remote</span>
              </button>`
            : nothing
        }
        <button
          type="button"
          class="toolbar-button"
          aria-label="Refresh playback and player state"
          title="Refresh playback and player state"
          ?disabled=${this.loading || !this.boundScope}
          @click=${() => this.refreshAll()}
        >
          ${actionIcon("refresh")}
        </button>
        ${this.showControls && !this.marquee ? this.optionsButton(false) : nothing}
        ${
          this.showControls
            ? html`<button
                type="button"
                class="toolbar-button power"
                title=${powerLabel}
                aria-label=${powerLabel}
                aria-busy=${!!this.command?.operation.startsWith("power_") || !!this.controls?.startingPlayerId}
                ?disabled=${!this.canSend(this.powerOperation) || state === "unavailable" || state === "transitioning"}
                @click=${this.power}
              >
                ${actionIcon("power")}
              </button>`
            : nothing
        }
      </div>
    </header>`;
  }
  private commandButton(
    operation: string,
    label: string,
    image: unknown,
    text = false,
    primary = false,
  ) {
    return html`<button
      type="button"
      data-command=${operation}
      class=${primary ? "primary" : ""}
      aria-label=${label}
      title=${label}
      ?disabled=${!this.canSend(operation)}
      @click=${() => void this.send(operation, label)}
    >
      ${image}${text ? label : nothing}
    </button>`;
  }
  private transport(state: MarqueeState) {
    if (!this.showControls) return nothing;
    const resume = state === "paused" || state === "intermission";
    const operation =
      state === "intermission" ? "intermission" : resume ? "resume" : "pause";
    const label =
      state === "intermission"
        ? "Resume from intermission"
        : resume
          ? "Resume playback"
          : "Pause";
    return html`<div
      class="transport"
      role="group"
      aria-label="Playback controls"
    >
      ${this.commandButton("replay", "Replay 15 seconds", icon("replay"))}
      ${this.commandButton("previous", "Previous chapter", icon("previous"))}
      ${this.commandButton(operation, label, resume ? actionIcon("play") : icon("pause"), false, true)}
      ${this.commandButton("next", "Next chapter", icon("next"))}
      ${this.commandButton("stop", "Stop", icon("stop"))}
    </div>`;
  }
  private readyNavigation() {
    if (!this.showControls) return nothing;
    return html`<div class="navigation-cluster">
        ${directionalPad(!this.canSend("select"), (operation) => void this.send(operation))}
        ${this.commandButton("menu", "Menu", icon("menu"), true)}
        ${this.commandButton("back", "Back", icon("back"), true)}
      </div>
      <div class="shortcuts" role="group" aria-label="Player shortcuts">
        ${this.commandButton("movies", "Covers", icon("covers"), true)}
        ${this.commandButton("movie_list", "Movie List", icon("movies"), true)}
        ${this.commandButton("movie_collections", "Collections", icon("collections"), true)}
        ${this.commandButton("search", "Search", actionIcon("search"), true)}
      </div>`;
  }
  private stateScreen(state: MarqueeState) {
    const standby = state === "standby",
      ready = state === "ready";
    const starting =
      state === "transitioning" ||
      (!this.observed && this.loading && !this.error);
    return html`<div class="stage state-screen">
      ${ready ? nothing : html`<div class="state-symbol" aria-hidden="true">${standby ? actionIcon("power") : starting ? actionIcon("refresh") : icon("offline")}</div>`}
      <h2>
        ${standby ? "Theater in Standby" : ready ? "Ready to Play" : starting ? (this.player ? "Player is starting" : "Connecting to player") : "Player unavailable"}
      </h2>
      <p role=${this.error ? "alert" : "status"}>
        ${
          standby
            ? "Power on the theater to begin."
            : ready
              ? "Select a movie to begin."
              : this.error ||
                (starting
                  ? "Waiting for player status…"
                  : "Current player status is unavailable.")
        }
      </p>
      ${
        standby && this.showControls
          ? html`<button
              class="state-action primary"
              aria-busy=${this.command?.operation === "power_on" || !!this.controls?.startingPlayerId}
              ?disabled=${!this.canSend("power_on")}
              @click=${this.power}
            >
              ${actionIcon("power")} Power On
            </button>`
          : nothing
      }
      ${ready ? this.readyNavigation() : nothing}
    </div>`;
  }
  private movieMarquee(player: NowPlayingPlayer, state: MarqueeState) {
    const movie = player.movie;
    const duration = player.duration_seconds || movie?.duration_seconds;
    const facts = [
      movie?.year,
      movie?.rating,
      duration && duration > 0 ? this.runtime(duration) : null,
    ].filter(Boolean);
    return html`<div class="stage movie">
      <div class="movie-hero">
        ${this.artworkImage(this.poster, "poster")}
        <div class="movie-copy">
          <h1 class="movie-title">${player.title || "Unknown title"}</h1>
          ${facts.length ? html`<p>${facts.join(" · ")}</p>` : nothing}
          ${movie?.genres?.length ? html`<p>${movie.genres.join(" · ")}</p>` : nothing}
          ${movie ? html`<div class="movie-formats">${renderFormatBadges(movie)}</div>` : nothing}
          <div class="state-label" role="status">${stateLabel[state]}</div>
          ${movie?.synopsis ? html`<p class="synopsis">${movie.synopsis}</p>` : nothing}
        </div>
      </div>
      ${this.timeline(player, state)}
      <details class="more-movie">
        <summary>Movie information</summary>
        ${this.movieDetails(player)}
      </details>
    </div>`;
  }
  private recordingStatus(player: NowPlayingPlayer, active: boolean): string {
    if (player.recording_error)
      return "Journaling needs attention. Check HA diagnostics.";
    if (player.recording_paused) return "Journaling paused for backup.";
    if (!player.available) return "Journaling waiting for source entities.";
    if (active && player.recording_exclusion === "below_minimum_runtime")
      return `Not journaling: runtime is below the minimum of ${counted(player.minimum_runtime_minutes!, "minute")}.`;
    if (active && player.recording_exclusion === "runtime_unknown")
      return "Waiting for a known runtime before journaling.";
    return "Journaling enabled.";
  }
  private time(seconds: number): string {
    const whole = Math.floor(Math.max(0, seconds));
    const h = Math.floor(whole / 3600),
      m = Math.floor((whole % 3600) / 60),
      s = whole % 60;
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  private runtime(seconds: number): string {
    const minutes = Math.round(seconds / 60);
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  }
  private timeline(player: NowPlayingPlayer, state: MarqueeState) {
    const duration = player.duration_seconds,
      initial = player.position_seconds;
    if (
      duration == null ||
      duration <= 0 ||
      !Number.isFinite(duration) ||
      initial == null ||
      !Number.isFinite(initial)
    )
      return html`<div class="timeline">
        <p class="muted">Playback progress unavailable.</p>
        ${this.transport(state)}
      </div>`;
    const updated = player.position_updated_at
      ? Date.parse(player.position_updated_at)
      : NaN;
    const delta =
      state === "playing" && Number.isFinite(updated)
        ? Math.max(0, (Date.now() - updated) / 1000)
        : 0;
    const elapsed = Math.min(duration, Math.max(0, initial + delta));
    const remaining = duration - elapsed;
    const finish =
      state === "playing" && Number.isFinite(updated)
        ? new Date(Date.now() + remaining * 1000).toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          })
        : null;
    return html`<div class="timeline">
      <div class="timeline-times">
        <span aria-label="Elapsed time">${this.time(elapsed)}</span
        ><span aria-label="Remaining time">−${this.time(remaining)}</span>
      </div>
      <progress
        max=${duration}
        value=${elapsed}
        aria-label="Movie progress"
        aria-valuetext=${`${this.time(elapsed)} of ${this.time(duration)}`}
      ></progress>
      <div class="timeline-meta">
        <span>${Math.round((elapsed / duration) * 100)}% completed</span>
        <span>${finish ? `Ends at ${finish}` : ""}</span>
        <span>${this.time(duration)} total</span>
      </div>
      ${this.transport(state)}
    </div>`;
  }
  private movieDetails(player: NowPlayingPlayer) {
    const movie = player.movie;
    const tabs = [
      ["overview", "Overview"],
      ["cast", "Cast & Crew"],
      ["details", "Details"],
    ] as const;
    const list = (label: string, values?: string[] | null) =>
      values?.length
        ? html`<div>
            <dt>${label}</dt>
            <dd>${values.join(", ")}</dd>
          </div>`
        : nothing;
    return html`<section class="movie-tabs" aria-label="Movie information">
      <div class="tab-list" role="tablist" aria-label="Movie information">
        ${tabs.map(
          ([id, label]) =>
            html`<button
              role="tab"
              id=${`movie-tab-${id}`}
              aria-controls="movie-tab-content"
              tabindex=${this.movieTab === id ? 0 : -1}
              aria-selected=${this.movieTab === id}
              @keydown=${(event: KeyboardEvent) => {
                const index = tabs.findIndex(([key]) => key === this.movieTab);
                const next =
                  event.key === "ArrowRight"
                    ? (index + 1) % tabs.length
                    : event.key === "ArrowLeft"
                      ? (index + tabs.length - 1) % tabs.length
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? tabs.length - 1
                          : -1;
                if (next < 0) return;
                event.preventDefault();
                this.movieTab = tabs[next][0];
                this.requestUpdate();
                void this.updateComplete.then(() =>
                  this.renderRoot
                    .querySelector<HTMLButtonElement>(
                      `#movie-tab-${this.movieTab}`,
                    )
                    ?.focus(),
                );
              }}
              @click=${() => {
                this.movieTab = id;
                this.requestUpdate();
              }}
            >
              ${label}
            </button>`,
        )}
      </div>
      <div
        role="tabpanel"
        id="movie-tab-content"
        aria-labelledby=${`movie-tab-${this.movieTab}`}
      >
        ${
          this.movieTab === "overview"
            ? html`<p>${movie?.synopsis || "Movie overview unavailable."}</p>
                <dl>
                  ${list("Director", movie?.directors)}${list("Genres", movie?.genres)}
                </dl>`
            : nothing
        }
        ${this.movieTab === "cast" ? (movie ? html`<dl>${list("Starring", movie.actors)}${list("Directors", movie.directors)}${list("Writers", movie.writers)}${list("Producers", movie.producers)}${list("Studios", movie.studios)}</dl>` : html`<p>Cast and crew unavailable.</p>`) : nothing}
        ${
          this.movieTab === "details"
            ? html`<dl>
                <div>
                  <dt>Player</dt>
                  <dd>${player.name ?? "Configured player"}</dd>
                </div>
                <div>
                  <dt>Location</dt>
                  <dd>${LOCATION[player.location] ?? "Unknown location"}</dd>
                </div>
                ${
                  this.scope?.permissions.edit &&
                  player.recording_paused !== undefined
                    ? html`<div>
                        <dt>Journal</dt>
                        <dd>
                          ${this.recordingStatus(player, player.available && !["stopped", "none"].includes(player.play_status))}
                          ${player.buffered_observations ? counted(player.buffered_observations, "update") + " buffered." : ""}
                        </dd>
                      </div>`
                    : nothing
                }${
                  this.scope?.permissions.edit && player.session
                    ? html`<div>
                        <dt>This session</dt>
                        <dd>
                          ${(player.session.watched_seconds / 60).toFixed(2)}
                          min counted;
                          ${player.session.credits_confirmed ? "credits confirmed" : "credits not yet confirmed"}.
                          Pauses and scans are excluded.
                        </dd>
                      </div>`
                    : nothing
                }
              </dl>`
            : nothing
        }
      </div>
    </section>`;
  }
  protected render() {
    const state = this.state;
    const player = this.player;
    const movie = showsMovie(state) && player;
    return html`<section
      class="now-playing"
      data-state=${state}
      aria-label="Now Playing"
    >
      ${
        movie && this.backdrop.url
          ? html`${this.artworkImage(this.backdrop, "backdrop")}
              <div class="shade"></div>`
          : nothing
      }
      ${this.toolbar()}
      ${movie ? this.movieMarquee(movie, state) : keyed(state, this.stateScreen(state))}
      ${
        this.showControls
          ? html` <kaleidescape-device-controls
              .client=${this.client}
              .scope=${this.scope}
              .playerId=${this.playerId}
              .hideRefresh=${true}
              .hideRemote=${true}
              .hidePlayerPicker=${this.marquee}
              .liveTyping=${this.liveTyping}
              .remoteVisibility=${this.remoteVisibility}
              @controls-updated=${() => this.requestUpdate()}
              @playback-position-changed=${() => {
                if (this.loading) this.refreshAfterSeek = true;
                else void this.refresh();
              }}
              @player-changed=${(event: CustomEvent<string>) => {
                this.playerId = event.detail;
              }}
            >
              <p
                slot="command-status"
                class="command-feedback"
                role="status"
                aria-atomic="true"
                .textContent=${this.commandMessage}
              ></p>
            </kaleidescape-device-controls>`
          : nothing
      }
      ${
        this.showControls
          ? html`<dialog
              id="now-playing-options"
              class="database-dialog"
              aria-labelledby="now-playing-options-title"
              @click=${dismissBackdrop}
            >
              <div class="card-head">
                <h2 id="now-playing-options-title">Now Playing options</h2>
                ${closeButton(() => this.renderRoot.querySelector<HTMLDialogElement>("#now-playing-options")?.close())}
              </div>
              <p class="muted">
                Changes save automatically for your HA user’s
                ${this.preferences?.profile || "current"} layout.
              </p>
              <label class="check"
                ><input
                  type="checkbox"
                  .checked=${this.liveTyping}
                  @change=${(event: Event) => {
                    this.liveTyping = (
                      event.target as HTMLInputElement
                    ).checked;
                    void this.preferences?.set({
                      live_search_input: this.liveTyping,
                    });
                    this.requestUpdate();
                  }}
                />
                Send search text while typing</label
              >
              <fieldset>
                <legend>Remote controls</legend>
                ${REMOTE_VISIBILITY_OPTIONS.map(
                  ([key, label]) =>
                    html`<label class="check">
                      <input
                        type="checkbox"
                        name=${key}
                        .checked=${this.remoteVisibility[key]}
                        @change=${(event: Event) => {
                          const enabled = (event.target as HTMLInputElement)
                            .checked;
                          this.remoteVisibility = {
                            ...this.remoteVisibility,
                            [key]: enabled,
                          };
                          void this.preferences?.set({ [key]: enabled });
                          this.requestUpdate();
                        }}
                      />${label}
                    </label>`,
                )}
              </fieldset>
              ${this.preferenceError ? html`<p role="alert">${this.preferenceError} <button @click=${() => this.preferences?.retry()}>Retry</button></p>` : nothing}
            </dialog>`
          : nothing
      }
      ${this.standbyDialog()}
    </section>`;
  }
}
if (!customElements.get("kaleidescape-now-playing"))
  customElements.define("kaleidescape-now-playing", KaleidescapeNowPlaying);
