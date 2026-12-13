import type { LibraryPageCache } from "./page-cache";
import { renderRatings } from "../enrichment/ratings";
import { metadataDetails } from "../enrichment/details";
import { conflictDescription } from "../enrichment/warnings";
import "../enrichment/title-scrape";
/** Read-only, locally cached library browsing; networking to devices stays in HA. */
import { counted } from "../core/text";
import { LitElement, html, nothing } from "lit";
import { guard } from "lit/directives/guard.js";
import { live } from "lit/directives/live.js";
import type { PropertyValues } from "lit";
import { ApiError, errorCode, errorMessage, randomId } from "../core/api";
import type {
  JournalClient,
  JournalInfo,
  LibraryInfo,
  LibraryPurchaseTotals,
  LibraryPage,
  LibraryTitle,
  LibrarySummary,
  LibraryVersionPage,
  CollectionJob,
} from "../core/api";
import { styles } from "../ui/styles";
import { libraryStyles } from "./styles";
import { LibraryToolbar, SORTS } from "./toolbar";
import { appToolbarStyles } from "../ui/app-navigation";
import { libraryFullscreenStyles } from "./fullscreen.styles";
import { closeButton, dismissBackdrop } from "../ui/dialog";
import { actionIcon } from "../ui/action-icons";
import { settingHint } from "../ui/settings-hint";
import { SYSTEM_FILTERS } from "./system-filters";
import {
  HoverGate,
  moviePreviewStyles,
  placePreview,
  previewContent,
} from "../ui/movie-preview";
import "../playback/controls";
import { CoverQueue } from "./cover";
import { responsivePreferences } from "../ui/profile-controller";
import { readNavigationValue, writeNavigationValue } from "../ui/navigation";
import { PreferenceStore } from "../ui/preference-store";
import {
  formatBadges,
  renderFormatBadges,
  renderStatusBadges,
  renderRatingBadge,
  collectionLabel,
  collectionKind,
  collectionSymbol,
  renderCollectionBadge,
  movieStatusLabel,
  movieStatuses,
} from "./badges";
import type { LibraryBadgeStyle, MovieStatusLabels } from "./badges";
import "./collections";
import "./library-journal";
import "./title-edit";
import "./purchase-edit";
import type { GroupPurchaseEditor } from "./purchase-edit";
import { purchaseValues, storeLink } from "./purchase-details";
import type { TitleEdit } from "./title-edit";
import type { LibraryCriterion } from "./criteria";
import {
  emptyLibraryFilters,
  isLibraryLocation,
  readLibraryFilters,
  writeLibraryFilters,
} from "./url-filters";

const FILTERS = [
  ["collection", "Collection", "collections"],
  ["actor", "Actor", "actors"],
  ["director", "Director", "directors"],
  ["rating", "Rating", "rating"],
  ["genre", "Genre", "genres"],
  ["year", "Year", "year"],
  ["format", "Viewing format", "format"],
] as const;
type Filters = Record<string, string | string[] | boolean>;
interface ActiveCriterion {
  key: string;
  value: string;
  label: string;
}
const DISPLAY_OPTIONS = [
  ["show_titles", "Show titles on covers"],
  ["show_format", "Show video format badges"],
  ["show_audio_format", "Show audio format badges"],
  ["show_badges", "Show library badges"],
  ["show_rating", "Show rating badges"],
  ["show_library_cost", "Show total library cost in footer"],
] as const;
const MOVIE_FILTERS = [
  "watched",
  "unwatched",
  "in_progress",
  "favorite",
  "watch_soon",
  "recently_added",
] as const;
const statusFilterLabel = (value: string, style: MovieStatusLabels) =>
  (
    ({
      favorite: "Favorites",
      watch_soon: "Watch Soon",
      recently_added: "Recently Added",
    }) as Record<string, string>
  )[value] ?? movieStatusLabel(value, style);
const collectionStatus = (value: string) => {
  const name = value.toLowerCase().trim();
  if (name.replace(/[\s_-]+/g, "") === "watchsoon") return "watch_soon";
  return (
    {
      new: "unwatched",
      played: "watched",
      paused: "in_progress",
      favorites: "favorite",
    } as Record<string, string>
  )[name];
};
const hiddenFilterCollection = (value: string) =>
  value.toLowerCase().trim() === "all" || !!collectionStatus(value);
const statusCollection = (value: string) =>
  ["new", "played", "paused"].includes(value.trim().toLowerCase());
function normalizeUrlFilters(filters: Filters): Filters {
  const collections = Array.isArray(filters.collection)
    ? filters.collection
    : [];
  const mapped = collections
    .map(collectionStatus)
    .filter((value): value is string => !!value);
  const statuses = Array.isArray(filters.status) ? filters.status : [];
  return {
    ...filters,
    collection: collections.filter((name) => !hiddenFilterCollection(name)),
    status: [...new Set([...statuses, ...mapped])],
    genre: Array.isArray(filters.genre)
      ? [
          ...new Set(
            filters.genre.map((value) =>
              ["sci-fi", "sci fi", "science fiction"].includes(
                value.trim().toLowerCase(),
              )
                ? "Science Fiction"
                : value,
            ),
          ),
        ]
      : [],
  };
}

/** Dashboard layout is local to the card, never written to user preferences. */
export interface DashboardLibrary {
  columns: number;
  page_size: number;
  view: "covers" | "list";
  search_position: "top" | "bottom" | "off";
  show_filters: boolean;
  show_sort: boolean;
  show_stats: boolean;
  show_titles: boolean;
  show_format: boolean;
  show_audio_format: boolean;
  show_badges: boolean;
  show_rating: boolean;
}

export class KaleidescapeLibrary extends LitElement {
  constructor() {
    super();
    responsivePreferences(this, () => {
      if (
        !this.preferencesReady ||
        this.preferences?.unsettled ||
        this.loading ||
        this.detailsLocked ||
        this.resize ||
        this.renderRoot.querySelector("dialog[open]")
      )
        return false;
      this.clear();
      void this.initializePreferences();
      void this.refreshStatus();
      return true;
    });
  }
  static properties = {
    client: { attribute: false },
    scope: { attribute: false },
    openTitleId: { attribute: false },
    openCriterion: { attribute: false },
    dashboard: { attribute: false },
    dialogOnly: { type: Boolean },
    advanced: { type: Boolean },
    sidebarAvailable: { type: Boolean },
    navigationLocked: { type: Boolean },
    coverQueue: { attribute: false },
    pageCache: { attribute: false },
    cacheUser: { attribute: false },
  };
  static styles = [
    styles,
    libraryStyles,
    moviePreviewStyles,
    appToolbarStyles,
    libraryFullscreenStyles,
  ];
  client?: JournalClient;
  scope?: JournalInfo;
  openTitleId?: string;
  openCriterion?: LibraryCriterion;
  dashboard?: DashboardLibrary;
  dialogOnly = false;
  // Standalone cards use the account’s controls when no panel mode is supplied.
  advanced?: boolean;
  private get showManagement() {
    return this.advanced !== false && !!this.scope?.permissions.edit;
  }
  sidebarAvailable = false;
  navigationLocked = false;
  coverQueue?: CoverQueue;
  pageCache?: LibraryPageCache;
  private initialStatus?: Promise<void>;
  private cachedUnverified = false;
  cacheUser?: string;
  private coverCacheMode: "balanced" | "session" | "persistent" =
    this.readCoverCacheMode();
  private clearingCovers = false;
  private coverCacheMessage = "";
  private boundClient?: JournalClient;
  private bound = "";
  private generation = 0;
  private listRequest = 0;
  private statusRequest = 0;
  private page?: LibraryPage;
  private acceptedResults = "";
  private initialFilterSelection: Filters = {};
  private info?: LibraryInfo;
  private purchaseTotals?: LibraryPurchaseTotals;
  private purchaseLoading = false;
  private purchaseReload = false;
  private purchaseError = "";
  private selected?: LibrarySummary;
  private versions?: LibraryVersionPage;
  private activeVersion?: LibraryTitle;
  private versionRequest = 0;
  private versionsLoading = false;
  private versionsError = "";
  private widths = [360, 90, 260, 150, 140, 210];
  private resize?: { index: number; start: number; width: number };
  private collectionLocked = false;
  private controlLocked = false;
  private scrapeLocked = false;
  private artworkLocked = false;
  private editLocked = false;
  private purchaseRepairBusy = false;
  private purchaseManagerOpen = false;
  private castLimit = 8;
  private get detailsLocked() {
    return (
      this.collectionLocked ||
      this.controlLocked ||
      this.scrapeLocked ||
      this.artworkLocked ||
      this.editLocked ||
      this.purchaseManagerOpen
    );
  }
  private checkingCollection = false;
  private collectionRecoveryNotice = "";
  confirmNavigation() {
    if (
      this.controlLocked ||
      this.collectionLocked ||
      this.scrapeLocked ||
      this.artworkLocked ||
      this.checkingCollection ||
      this.purchaseRepairBusy
    )
      return false;
    return (
      [
        ...this.renderRoot.querySelectorAll<TitleEdit>(
          "kaleidescape-title-edit",
        ),
      ].every((editor) => editor.confirmNavigation()) &&
      (this.renderRoot
        .querySelector<GroupPurchaseEditor>("kaleidescape-group-purchase-edit")
        ?.confirmNavigation() ??
        true)
    );
  }

  private filters: Filters = {
    query: "",
    sort: "name",
    descending: false,
  };
  private applied: Filters = { ...this.filters };
  private loading = false;
  private requesting = false;
  private error = "";
  private notice = "";
  private noticeSeverity: "success" | "warning" | "progress" | "info" = "info";
  private dismissedPending = new Set<string>();
  private dismissedLibraryErrors = new Set<string>();
  private collectionToast = "";
  private collectionToastSeverity:
    "success" | "warning" | "progress" | "error" = "progress";
  private collectionToastTimer?: ReturnType<typeof setTimeout>;
  private observedCollectionJobs = new Set<string>();
  private notifiedCollectionJobs = new Set<string>();
  private timer?: ReturnType<typeof setTimeout>;
  private covers = new CoverQueue();
  private coverPrefetch?: AbortController;
  private coverPrefetchTimer?: ReturnType<typeof setTimeout>;
  private fuzzySearch = true;
  private mode: "list" | "covers" = "list";
  private coverSize = 150;
  private movieStatusLabels: MovieStatusLabels = "modern";
  private libraryBadgeStyle: LibraryBadgeStyle = "icons";
  private display = {
    show_titles: true,
    show_format: true,
    show_audio_format: true,
    show_badges: true,
    show_rating: false,
    show_library_cost: false,
  };
  private entriesPerPage: number | "all" = 100;
  private preferences?: PreferenceStore;
  private preferencesReady = false;
  private preferenceError = "";
  private searchTimer?: ReturnType<typeof setTimeout>;
  private coverColumns = 1;
  private gridWidth = 0;
  private grid?: HTMLElement;
  private gridObserver?: ResizeObserver;
  private layoutTimer?: ReturnType<typeof setTimeout>;
  private pendingLimit?: number;
  private requestLimit = 50;
  private requestedOffset = 0;
  private previewGate = new HoverGate<LibraryTitle | null>();
  private previewCache = new Map<string, LibraryTitle | null>();
  private previewItem?: LibrarySummary;
  private previewMovie?: LibraryTitle | null;
  private previewError = "";
  private previewAnchor?: HTMLElement;
  private pendingPreviewAnchor?: HTMLElement;
  private previewPointerAnchor?: HTMLElement;
  private previewHovered = false;
  private previewFocused = false;
  private popupHovered = false;
  private previewCloseTimer?: ReturnType<typeof setTimeout>;
  private positionPreview = () => {
    const popup = this.renderRoot.querySelector<HTMLElement>(".movie-preview");
    if (popup && this.previewAnchor && this.previewItem)
      placePreview(popup, this.previewAnchor);
  };
  private previewScroll = () => {
    if (this.mode === "list") {
      if (this.previewItem || this.pendingPreviewAnchor) this.closePreview();
    } else this.positionPreview();
  };
  private previewKeydown = (event: KeyboardEvent) => {
    if (event.key === "Tab") this.previewPointerAnchor = undefined;
    if (
      event.key === "Escape" &&
      (this.previewItem || this.pendingPreviewAnchor)
    ) {
      if (this.previewItem) event.stopPropagation();
      this.closePreview();
    }
  };
  private closePreview() {
    this.previewGate.cancel();
    clearTimeout(this.previewCloseTimer);
    this.pendingPreviewAnchor = this.previewAnchor = undefined;
    this.previewItem = undefined;
    this.previewMovie = undefined;
    this.previewError = "";
    this.previewHovered = this.previewFocused = this.popupHovered = false;
    this.requestUpdate();
  }
  private closePreviewWhenIdle() {
    clearTimeout(this.previewCloseTimer);
    if (!this.previewHovered && !this.previewFocused && !this.popupHovered)
      this.previewCloseTimer = setTimeout(() => this.closePreview(), 150);
  }
  private startPreview(
    item: LibrarySummary,
    anchor: HTMLElement,
    hover: boolean,
  ) {
    if (
      !this.client ||
      !this.scope?.library_enabled ||
      this.loading ||
      this.selected ||
      !this.isConnected
    )
      return;
    clearTimeout(this.previewCloseTimer);
    if (this.previewItem?.id === item.id && this.previewAnchor === anchor)
      return;
    this.pendingPreviewAnchor = anchor;
    const client = this.client,
      scope = this.scope;
    const show = (movie: LibraryTitle | null, error = "") => {
      if (
        !this.isConnected ||
        !anchor.isConnected ||
        this.loading ||
        this.selected ||
        this.pendingPreviewAnchor !== anchor
      )
        return;
      this.pendingPreviewAnchor = undefined;
      this.previewItem = item;
      this.previewAnchor = anchor;
      this.previewMovie = movie;
      this.previewError = error;
      if (!error) {
        if (this.previewCache.size >= 100 && !this.previewCache.has(item.id))
          this.previewCache.delete(this.previewCache.keys().next().value!);
        this.previewCache.set(item.id, movie);
      }
      this.requestUpdate();
      void this.updateComplete.then(() => this.positionPreview());
    };
    this.previewGate.start(
      async () =>
        this.previewCache.has(item.id)
          ? this.previewCache.get(item.id)!
          : ((await client.libraryVersions(scope, item.id)).items[0] ?? null),
      (movie) => show(movie),
      (error) => {
        if (["unauthorized", "library_disabled"].includes(errorCode(error)))
          this.fail(error);
        else show(null, "Movie details are unavailable.");
      },
      hover,
      this.mode === "list" ? 350 : 500,
    );
  }
  private renderPreview() {
    if (!this.previewItem) return nothing;
    return html`<div
      id="library-movie-preview"
      class=${this.mode === "list" ? "movie-preview list-preview" : "movie-preview"}
      role="tooltip"
      @pointerenter=${() => {
        this.popupHovered = true;
        clearTimeout(this.previewCloseTimer);
      }}
      @pointerleave=${() => {
        this.popupHovered = false;
        this.closePreviewWhenIdle();
      }}
    >
      ${previewContent(
        this.previewItem.title,
        this.previewMovie ?? null,
        this.previewError,
        this.previewItem.duration_seconds,
        this.mode === "list" ? "list" : "grid",
        this.previewMovie?.year ?? this.previewItem.year,
        this.mode === "list"
          ? this.cover(
              this.previewItem,
              this.previewMovie?.artwork_key ?? this.previewItem.artwork_key,
            )
          : undefined,
      )}
    </div>`;
  }
  private draft: Filters = {};
  private facetChoices: Record<string, string[]> = {};
  private visibility = () => {
    clearTimeout(this.timer);
    if (document.hidden) {
      this.stopCoverPrefetch();
      this.closePreview();
      clearTimeout(this.layoutTimer);
      this.layoutTimer = undefined;
      this.pendingLimit = undefined;
    } else {
      void this.refreshStatus();
      this.scheduleLayoutPage();
      this.startCoverPrefetch();
    }
  };
  private readViewFilters() {
    return readLibraryFilters(
      undefined,
      this.advanced && !!this.scope?.permissions.edit,
    );
  }
  private clearHiddenMaintenanceFilter(filters: Filters) {
    if (
      !(this.advanced && this.scope?.permissions.edit) &&
      [
        "library_missing_metadata_artwork",
        "library_missing_purchase_information",
        "library_system_filters",
      ].some((key) => new URL(location.href).searchParams.has(key))
    )
      writeLibraryFilters(filters);
  }
  private locationChanged = () => {
    if (
      this.dashboard ||
      this.dialogOnly ||
      !this.preferencesReady ||
      !isLibraryLocation()
    )
      return;
    const filters = normalizeUrlFilters(
      this.readViewFilters() ?? emptyLibraryFilters(),
    );
    const next = { ...this.applied, ...filters };
    if (JSON.stringify(next) === JSON.stringify(this.applied)) {
      this.clearHiddenMaintenanceFilter(filters);
      return;
    }
    if (!this.confirmNavigation()) return;
    this.clearHiddenMaintenanceFilter(filters);
    clearTimeout(this.searchTimer);
    this.applied = next;
    this.filters = structuredClone(this.applied);
    this.draft = structuredClone(this.applied);
    if (this.selected) this.closeDialog("title-dialog");
    void this.load();
  };
  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("keydown", this.previewKeydown);
    window.addEventListener("scroll", this.previewScroll, true);
    window.addEventListener("resize", this.positionPreview);
    window.visualViewport?.addEventListener("scroll", this.positionPreview);
    window.visualViewport?.addEventListener("resize", this.positionPreview);
    document.addEventListener("visibilitychange", this.visibility);
    window.addEventListener("location-changed", this.locationChanged);
    window.addEventListener("popstate", this.locationChanged);
    this.requestUpdate("client");
    this.requestUpdate("scope");
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.previewKeydown);
    window.removeEventListener("scroll", this.previewScroll, true);
    window.removeEventListener("resize", this.positionPreview);
    window.visualViewport?.removeEventListener("scroll", this.positionPreview);
    window.visualViewport?.removeEventListener("resize", this.positionPreview);
    document.removeEventListener("visibilitychange", this.visibility);
    window.removeEventListener("location-changed", this.locationChanged);
    window.removeEventListener("popstate", this.locationChanged);
    this.clear();
    this.boundClient = undefined;
    this.bound = "";
  }
  protected willUpdate(changed: PropertyValues) {
    if (!this.isConnected) return;
    const key = `${this.scope?.entry_id}:${this.scope?.dataset_id}:${this.scope?.library_enabled}:${this.scope?.permissions.edit}`;
    if (this.boundClient !== this.client || this.bound !== key) {
      this.clear();
      this.boundClient = this.client;
      this.bound = key;
      this.fuzzySearch = this.scope?.ui_defaults?.fuzzy_search !== false;
      if (this.client && this.scope?.library_enabled) {
        if (this.dialogOnly) {
          this.preferencesReady = true;
          const generation = this.generation;
          this.preferences = new PreferenceStore(
            this.client,
            this.scope,
            false,
            (error) => {
              if (
                generation === this.generation &&
                error &&
                errorCode(error) === "unauthorized"
              )
                this.fail(error);
            },
          );
          void this.preferences
            .load()
            .then((saved) => {
              if (generation !== this.generation) return;
              this.movieStatusLabels =
                saved.movie_status_labels === "kaleidescape"
                  ? "kaleidescape"
                  : "modern";
              this.requestUpdate();
            })
            .catch((error) => {
              if (
                generation === this.generation &&
                errorCode(error) === "unauthorized"
              )
                this.fail(error);
            });
          if (this.openTitleId) void this.openLinkedTitle(this.openTitleId);
        } else {
          this.initialStatus = this.refreshStatus();
          void this.initializePreferences();
        }
      }
      return;
    }
    if (
      (changed.has("coverQueue") || changed.has("cacheUser")) &&
      this.preferencesReady
    )
      this.configureCoverCache();
    if (changed.has("dashboard") && this.preferencesReady) {
      void this.initializePreferences();
      return;
    }
    if (changed.has("advanced") && this.advanced === false) {
      this.editLocked = this.purchaseManagerOpen = false;
    }
    if (!this.preferencesReady) return;
    if (
      changed.has("advanced") &&
      this.showManagement &&
      this.display.show_library_cost
    )
      void this.loadPurchaseTotals();
    if (
      changed.has("advanced") &&
      !this.advanced &&
      (this.applied.missing_metadata_artwork ||
        this.applied.missing_purchase_information ||
        (this.applied.system_filters as string[] | undefined)?.length)
    ) {
      this.applied = {
        ...this.applied,
        missing_metadata_artwork: false,
        missing_purchase_information: false,
        system_filters: [],
      };
      this.filters = {
        ...this.filters,
        missing_metadata_artwork: false,
        missing_purchase_information: false,
        system_filters: [],
      };
      this.draft = {
        ...this.draft,
        missing_metadata_artwork: false,
        missing_purchase_information: false,
        system_filters: [],
      };
      if (!this.dashboard) this.clearHiddenMaintenanceFilter(this.applied);
      void this.load();
    }
    if (changed.has("scope")) {
      const fuzzy = this.scope?.ui_defaults?.fuzzy_search !== false;
      if (this.fuzzySearch !== fuzzy) {
        this.fuzzySearch = fuzzy;
        void this.load();
      }
    }
    if (changed.has("openCriterion") && this.openCriterion)
      this.fromDetails(this.openCriterion.key, this.openCriterion.value);
    if (changed.has("openTitleId") && this.openTitleId)
      void this.openLinkedTitle(this.openTitleId);
  }
  private async initializePreferences() {
    if (!this.client || !this.scope) return;
    const generation = this.generation;
    this.preferences = new PreferenceStore(
      this.client,
      this.scope,
      false,
      (error) => {
        if (generation !== this.generation) return;
        if (error && errorCode(error) === "unauthorized") this.fail(error);
        else {
          this.preferenceError = error ? errorMessage(error) : "";
          this.requestUpdate();
        }
      },
    );
    try {
      const saved = await this.preferences.load();
      if (generation !== this.generation) return;
      const values = this.dashboard
        ? {
            ...saved,
            ...this.dashboard,
            view: this.dashboard.view,
            page_size: this.dashboard.page_size,
            query: "",
            sort: "name",
            descending: false,
            ...Object.fromEntries(
              [...FILTERS.map(([key]) => key), "status"].map((key) => [
                key,
                [],
              ]),
            ),
            missing_metadata_artwork: false,
            missing_purchase_information: false,
            recently_added: false,
          }
        : saved;
      if (this.dashboard) {
        this.preferences?.dispose();
        this.preferences = undefined;
        this.coverColumns = this.dashboard.columns;
      }
      this.fuzzySearch = this.scope.ui_defaults?.fuzzy_search !== false;
      this.mode = values.view as "list" | "covers";
      this.entriesPerPage = values.page_size as number | "all";
      this.coverSize = values.cover_size as number;
      this.configureCoverCache();
      this.movieStatusLabels =
        values.movie_status_labels === "kaleidescape"
          ? "kaleidescape"
          : "modern";
      this.libraryBadgeStyle =
        values.library_badge_style === "text" ? "text" : "icons";
      this.castLimit = Number.isInteger(values.cast_limit)
        ? (values.cast_limit as number)
        : 8;
      this.display = Object.fromEntries(
        DISPLAY_OPTIONS.map(([key]) => [
          key,
          key === "show_audio_format" && typeof values[key] !== "boolean"
            ? values.show_format
            : values[key],
        ]),
      ) as typeof this.display;
      if (this.showManagement && this.display.show_library_cost)
        void this.loadPurchaseTotals();
      this.widths = [...(values.widths as number[])];
      this.applied = Object.fromEntries(
        [
          "query",
          "sort",
          "random_seed",
          "descending",
          ...FILTERS.map(([key]) => key),
          "status",
          "missing_metadata_artwork",
          "missing_purchase_information",
          "recently_added",
        ].map((key) => [key, values[key]]),
      ) as Filters;
      const urlFilters = this.dashboard ? null : this.readViewFilters();
      this.applied = {
        ...this.applied,
        ...normalizeUrlFilters(urlFilters ?? emptyLibraryFilters()),
      };
      if (!this.showManagement)
        this.applied.missing_purchase_information = false;
      if (urlFilters) this.clearHiddenMaintenanceFilter(urlFilters);
      this.filters = structuredClone(this.applied);
      this.preferencesReady = true;
      if (this.openCriterion)
        this.fromDetails(this.openCriterion.key, this.openCriterion.value);
      else await this.load(this.readNavigationOffset());
      if (this.openTitleId && generation === this.generation)
        void this.openLinkedTitle(this.openTitleId);
    } catch (error) {
      if (generation === this.generation) this.fail(error);
    }
  }
  private stopCoverPrefetch() {
    clearTimeout(this.coverPrefetchTimer);
    this.coverPrefetchTimer = undefined;
    this.coverPrefetch?.abort();
    this.coverPrefetch = undefined;
  }
  private startCoverPrefetch() {
    this.stopCoverPrefetch();
    if (
      !this.client ||
      !this.scope?.library_enabled ||
      !this.page ||
      this.mode !== "covers" ||
      document.hidden ||
      !this.isConnected
    )
      return;
    const client = this.client,
      scope = this.scope,
      queue = this.coverQueue ?? this.covers;
    const keys = this.page.items
      .map((item) => item.artwork_key)
      .filter((key): key is string => !!key);
    const controller = (this.coverPrefetch = new AbortController());
    this.coverPrefetchTimer = setTimeout(() => {
      void queue.prefetch(client, scope, keys, controller.signal, () =>
        this.fail(new ApiError("unauthorized")),
      );
    }, 250);
  }
  private coverNamespace() {
    return this.cacheUser && this.scope
      ? JSON.stringify([
          this.cacheUser,
          this.scope.entry_id,
          this.scope.dataset_id,
        ])
      : undefined;
  }
  private readCoverCacheMode(): "balanced" | "session" | "persistent" {
    try {
      const mode = localStorage.getItem(
        "kaleidescape-companion:cover-cache-mode",
      );
      return mode === "session" || mode === "persistent" ? mode : "balanced";
    } catch {
      return "balanced";
    }
  }
  private configureCoverCache() {
    const cache = (this.coverQueue ?? this.covers).cache;
    cache.setUnlimited(this.coverCacheMode === "session");
    const namespace =
      this.coverCacheMode === "persistent" ? this.coverNamespace() : undefined;
    cache.setPersistent(namespace);
    this.pageCache?.setPersistent(namespace);
  }
  private async clearCoverCache() {
    if (this.clearingCovers) return;
    this.clearingCovers = true;
    this.stopCoverPrefetch();
    this.coverCacheMessage = "";
    this.requestUpdate();
    try {
      const results = await Promise.allSettled([
        (this.coverQueue ?? this.covers).cache.clear(this.coverNamespace()),
        this.pageCache?.clear(this.coverNamespace()) ?? Promise.resolve(),
      ]);
      if (results.some((result) => result.status === "rejected"))
        throw new Error("Cache clear failed");
      this.coverCacheMessage =
        "Library and cover caches cleared. Covers reload as needed.";
    } catch {
      this.coverCacheMessage =
        "Memory cleared, but saved Library data could not be cleared from this browser.";
    } finally {
      this.clearingCovers = false;
      this.startCoverPrefetch();
      this.requestUpdate();
    }
  }
  private saveFilters() {
    if (!this.dashboard && !this.dialogOnly) writeLibraryFilters(this.applied);
  }
  private finishColumnResize() {
    if (!this.resize) return;
    this.resize = undefined;
    this.preferences?.set({ widths: [...this.widths] });
  }
  private clear() {
    this.stopCoverPrefetch();
    this.closePreview();
    this.initialStatus = undefined;
    this.cachedUnverified = false;
    this.previewPointerAnchor = undefined;
    this.previewCache.clear();
    clearTimeout(this.collectionToastTimer);
    this.collectionToast = "";
    this.observedCollectionJobs.clear();
    this.notifiedCollectionJobs.clear();
    this.purchaseTotals = undefined;
    this.purchaseLoading = false;
    this.purchaseReload = false;
    this.purchaseError = "";
    if (this.purchaseManagerOpen) this.repairLock(false);
    this.purchaseManagerOpen = false;
    this.purchaseRepairBusy = false;
    const details =
      this.renderRoot.querySelector<HTMLDetailsElement>(".purchase-details");
    if (details) details.open = false;
    clearTimeout(this.searchTimer);
    this.preferences?.dispose();
    this.preferences = undefined;
    this.preferencesReady = false;
    this.preferenceError = "";
    this.generation++;
    this.listRequest++;
    clearTimeout(this.timer);
    clearTimeout(this.layoutTimer);
    this.layoutTimer = undefined;
    this.pendingLimit = undefined;
    this.gridObserver?.disconnect();
    this.gridObserver = undefined;
    this.grid = undefined;
    this.gridWidth = 0;
    this.coverColumns = 1;
    this.entriesPerPage = this.requestLimit = 100;
    this.requestedOffset = 0;
    for (const dialog of this.renderRoot.querySelectorAll("dialog"))
      dialog.close();
    this.covers.cache.dispose();
    this.covers = new CoverQueue();
    this.fuzzySearch = true;
    this.movieStatusLabels = "modern";
    this.libraryBadgeStyle = "icons";
    this.castLimit = 8;
    this.display = {
      show_titles: true,
      show_format: true,
      show_audio_format: true,
      show_badges: true,
      show_rating: false,
      show_library_cost: false,
    };
    this.draft = {};
    this.facetChoices = {};
    this.page = this.info = this.selected = undefined;
    this.acceptedResults = "";
    this.initialFilterSelection = {};
    this.collectionLocked = this.checkingCollection = false;
    this.collectionRecoveryNotice = "";
    this.clearVersions();
    this.widths = [360, 90, 260, 150, 140, 210];
    this.resize = undefined;
    this.filters = { query: "", sort: "name", descending: false };
    this.applied = { ...this.filters };
    this.loading = this.requesting = false;
    this.error = this.notice = "";
    this.dismissedPending.clear();
    this.dismissedLibraryErrors.clear();
    this.requestUpdate();
  }
  protected updated() {
    // Select options are child parts; synchronize after they exist on first render.
    for (const [name, value] of [
      ["library_page_size", String(this.entriesPerPage)],
      ...(this.dashboard ? [["library_sort", String(this.applied.sort)]] : []),
      ["library_badge_style", this.libraryBadgeStyle],
    ]) {
      const select = this.renderRoot.querySelector<HTMLSelectElement>(
        `[name="${name}"]`,
      );
      if (select && select.value !== value) select.value = value;
    }
    const grid =
      this.isConnected &&
      this.mode === "covers" &&
      this.scope?.library_enabled &&
      this.client
        ? (this.renderRoot.querySelector<HTMLElement>(".cover-grid") ??
          undefined)
        : undefined;
    if (grid !== this.grid) {
      this.gridObserver?.disconnect();
      this.grid = grid;
      if (grid) {
        this.gridObserver = new ResizeObserver((entries) => {
          const entry = entries.find((entry) => entry.target === this.grid);
          if (entry && this.isConnected) this.fitGrid(entry.contentRect.width);
        });
        this.gridObserver.observe(grid);
      }
    }
    if (grid)
      this.fitGrid(grid.getBoundingClientRect().width || this.gridWidth);
  }
  private get pageSize() {
    if (this.entriesPerPage === "all") return 1000;
    if (this.mode === "list" || this.dashboard) return this.entriesPerPage;
    return Math.max(
      this.coverColumns,
      Math.floor(this.entriesPerPage / this.coverColumns) * this.coverColumns,
    );
  }
  private fitGrid(width: number) {
    if (
      !this.isConnected ||
      !Number.isFinite(width) ||
      width <= 0 ||
      this.mode !== "covers"
    )
      return;
    this.gridWidth = width;
    // The fullscreen grid has a 4px gutter; card columns are configured explicitly.
    const gap = 4;
    const columns =
      this.dashboard?.columns ??
      Math.min(
        1000,
        Math.max(
          width >= 240 ? 2 : 1,
          Math.floor((width + gap) / (this.coverSize + gap)),
        ),
      );
    if (columns !== this.coverColumns) {
      this.coverColumns = columns;
      this.requestUpdate();
    }
    this.scheduleLayoutPage();
  }
  private scheduleLayoutPage() {
    if (
      !this.client ||
      !this.scope?.library_enabled ||
      !this.isConnected ||
      document.hidden
    )
      return;
    if (this.pageSize === this.requestLimit) {
      clearTimeout(this.layoutTimer);
      this.layoutTimer = undefined;
      this.pendingLimit = undefined;
      return;
    }
    if (this.layoutTimer && this.pendingLimit === this.pageSize) return;
    clearTimeout(this.layoutTimer);
    this.pendingLimit = this.pageSize;
    this.layoutTimer = setTimeout(() => {
      this.layoutTimer = undefined;
      this.pendingLimit = undefined;
      const anchor = this.loading
        ? this.requestedOffset
        : (this.page?.offset ?? 0);
      void this.load(Math.floor(anchor / this.pageSize) * this.pageSize, true);
    }, 100);
    this.requestUpdate();
  }
  private async setMode(mode: "list" | "covers") {
    if (this.mode === mode) return;
    this.closePreview();
    this.mode = mode;
    this.startCoverPrefetch();
    this.preferences?.set({ view: mode });
    this.requestUpdate();
    await this.updateComplete;
    this.scheduleLayoutPage();
  }
  private changePageSize(event: Event) {
    const raw = (event.target as HTMLSelectElement).value;
    const value = raw === "all" ? "all" : Number(raw);
    if (value !== "all" && ![25, 100, 1000].includes(value)) return;
    this.entriesPerPage = value;
    this.preferences?.set({ page_size: value });
    this.requestUpdate();
    this.scheduleLayoutPage();
  }
  private fail(error: unknown) {
    const code = errorCode(error);
    if (code === "unauthorized" || code === "library_disabled") {
      this.clear();
      this.dispatchEvent(
        new CustomEvent(
          code === "unauthorized" ? "access-denied" : "library-disabled",
          { bubbles: true, composed: true },
        ),
      );
    }
    this.error = errorMessage(error);
    if (this.dialogOnly && !this.selected)
      this.dispatchEvent(
        new CustomEvent("title-dialog-error", {
          detail: this.error,
          bubbles: true,
          composed: true,
        }),
      );
    this.requestUpdate();
  }
  private navigationOffsetKey() {
    if (!this.cacheUser || !this.scope || this.dashboard || this.dialogOnly)
      return undefined;
    const input = JSON.stringify([
      this.scope.entry_id,
      this.scope.dataset_id,
      this.cacheUser,
      this.applied,
      this.mode,
      this.entriesPerPage,
      this.pageSize,
    ]);
    let hash = 2166136261;
    for (let index = 0; index < input.length; index++)
      hash = Math.imul(hash ^ input.charCodeAt(index), 16777619);
    return `library-offset:${(hash >>> 0).toString(36)}`;
  }
  private readNavigationOffset() {
    const key = this.navigationOffsetKey();
    const value = key ? readNavigationValue(key) : null;
    const offset = value === null ? 0 : Number(value);
    return Number.isSafeInteger(offset) && offset >= 0 && offset <= 1000000
      ? offset
      : 0;
  }
  private acceptPage(
    page: LibraryPage,
    key: string,
    preserveSelection: boolean,
  ) {
    if (
      this.acceptedResults &&
      !preserveSelection &&
      (key !== this.acceptedResults || page.offset !== this.page?.offset)
    ) {
      const results = this.renderRoot.querySelector<HTMLElement>(
        ".fullscreen-library .library-results",
      );
      if (results) results.scrollTop = 0;
    }
    this.page = page;
    this.acceptedResults = key;
    this.cachedUnverified = false;
  }
  private async load(offset = 0, preserveSelection = false) {
    if (this.detailsLocked) return;
    this.closePreview();
    if (!this.client || !this.scope?.library_enabled) return;
    this.stopCoverPrefetch();
    this.saveFilters();
    clearTimeout(this.layoutTimer);
    this.layoutTimer = undefined;
    this.pendingLimit = undefined;
    const generation = this.generation,
      request = ++this.listRequest,
      limit = this.pageSize;
    const keyFor = (filters: Filters) =>
      JSON.stringify([
        this.scope!.entry_id,
        this.scope!.dataset_id,
        this.scope!.permissions.edit,
        filters,
        this.fuzzySearch,
        this.mode,
        this.entriesPerPage,
        limit,
      ]);
    const cacheKey = keyFor(this.applied);
    const cacheable = offset === 0 && !this.dashboard && !this.dialogOnly;
    const restore = cacheable && (!this.page || this.cachedUnverified);
    let cached = restore ? this.pageCache?.get(cacheKey) : undefined;
    if (cached) {
      this.page = cached;
      this.cachedUnverified = true;
    }
    this.requestLimit = limit;
    this.requestedOffset = offset;
    this.loading = true;
    this.error = "";
    this.requestUpdate();
    try {
      if (!cached && restore && this.pageCache) {
        cached = await this.pageCache.restore(cacheKey);
        if (
          generation !== this.generation ||
          request !== this.listRequest ||
          limit !== this.pageSize
        )
          return;
        if (cached) {
          this.page = cached;
          this.cachedUnverified = true;
          this.requestUpdate();
        }
      }
      if (cached) {
        await this.initialStatus;
        if (
          generation !== this.generation ||
          request !== this.listRequest ||
          limit !== this.pageSize
        )
          return;
        if (
          this.info &&
          this.info.revision === cached.revision &&
          typeof cached.cache_revision === "number" &&
          this.info.cache_revision === cached.cache_revision &&
          typeof cached.cache_context === "string" &&
          JSON.stringify(this.info.cache_context) ===
            JSON.stringify(cached.cache_context) &&
          this.info.preferences_key === cached.preferences_key &&
          (this.applied.sort !== "random" ||
            (typeof cached.random_seed === "string" &&
              cached.random_seed === this.applied.random_seed &&
              cached.random_seed === this.info.random_seed))
        ) {
          this.acceptPage(cached, cacheKey, preserveSelection);
          this.startCoverPrefetch();
          return;
        }
      }
      const page =
        this.entriesPerPage === "all"
          ? await this.client.libraryAll(
              this.scope,
              { ...this.applied, fuzzy: this.fuzzySearch },
              () =>
                generation === this.generation && request === this.listRequest,
            )
          : await this.client.libraryList(this.scope, {
              ...this.applied,
              fuzzy: this.fuzzySearch,
              grouped: true,
              limit,
              offset,
              ...(offset && this.page && !preserveSelection
                ? {
                    revision: this.page.revision,
                    ...(this.page.preferences_key
                      ? { preferences_key: this.page.preferences_key }
                      : {}),
                  }
                : {}),
            });
      if (
        generation !== this.generation ||
        request !== this.listRequest ||
        limit !== this.pageSize
      )
        return;
      if (offset && !page.items.length && page.total) {
        void this.load(0, preserveSelection);
        return;
      }
      if (
        this.page &&
        (this.page.revision !== page.revision ||
          this.page.preferences_key !== page.preferences_key)
      )
        this.previewCache.clear();
      if (page.random_seed !== undefined && this.applied.sort === "random") {
        this.applied.random_seed = page.random_seed;
        this.filters.random_seed = page.random_seed;
      }
      const confirmedKey =
        this.applied.sort === "random" ? keyFor(this.applied) : cacheKey;
      this.acceptPage(page, confirmedKey, preserveSelection);
      const navigationKey = this.navigationOffsetKey();
      if (navigationKey)
        writeNavigationValue(navigationKey, String(page.offset));
      if (
        cacheable &&
        typeof page.cache_revision === "number" &&
        typeof page.cache_context === "string" &&
        (this.applied.sort !== "random" || typeof page.random_seed === "string")
      ) {
        this.pageCache?.put(confirmedKey, page);
      }
      this.startCoverPrefetch();
      if (this.selected) {
        this.selected =
          page.items.find((row) => row.id === this.selected?.id) ??
          (preserveSelection ? this.selected : undefined);
        if (!this.selected) this.closeDialog("title-dialog");
        else if (
          this.versions &&
          (this.versions.revision !== page.revision ||
            this.versions.preferences_key !== page.preferences_key)
        )
          void this.loadVersions();
      }
    } catch (error) {
      if (generation === this.generation && request === this.listRequest)
        this.fail(error);
    } finally {
      if (generation === this.generation && request === this.listRequest) {
        this.loading = false;
        this.requestUpdate();
      }
    }
  }
  private async refreshStatus() {
    if (
      !this.client ||
      !this.scope?.library_enabled ||
      document.hidden ||
      !this.isConnected
    )
      return;
    clearTimeout(this.timer);
    const generation = this.generation,
      request = ++this.statusRequest;
    let denied = false;
    try {
      const info = await this.client.libraryInfo(this.scope);
      if (generation !== this.generation || request !== this.statusRequest)
        return;
      if (this.showManagement) {
        for (const job of info.collection_jobs ?? []) {
          if (["queued", "working", "syncing"].includes(job.status))
            this.observedCollectionJobs.add(job.request_id);
          else if (
            this.observedCollectionJobs.has(job.request_id) &&
            !this.notifiedCollectionJobs.has(job.request_id)
          ) {
            this.notifiedCollectionJobs.add(job.request_id);
            this.collectionToastSeverity =
              job.status === "confirmed"
                ? "success"
                : job.status === "uncertain" || job.status === "interrupted"
                  ? "warning"
                  : "error";
            this.collectionToast =
              job.status === "confirmed"
                ? `${job.title}: collection change verified and Library refreshed.`
                : `${job.title}: ${job.status === "uncertain" ? "collection result is unconfirmed; review it below." : job.error === "scan_unconfirmed" ? "device change was verified, but Library sync needs review." : "collection change did not complete; review the status below."}`;
            clearTimeout(this.collectionToastTimer);
            this.collectionToastTimer = setTimeout(() => {
              this.collectionToast = "";
              this.requestUpdate();
            }, 10000);
          }
        }
      }
      this.info = this.scope.permissions.edit
        ? info
        : {
            title_count: info.title_count,
            group_count: info.group_count,
            status_counts: info.status_counts,
            collection_count: info.collection_count,
            name_count: info.name_count,
            revision: info.revision,
            cache_revision: info.cache_revision,
            cache_context: info.cache_context,
            random_seed: info.random_seed,
            preferences_key: info.preferences_key,
            last_synced_at: info.last_synced_at,
            collections_synced_at: info.collections_synced_at,
          };
      if (this.display.show_library_cost) void this.loadPurchaseTotals();
      if (
        this.page &&
        this.applied.sort === "random" &&
        typeof info.random_seed === "string" &&
        this.page.random_seed !== info.random_seed &&
        !this.loading &&
        !this.preferences?.unsettled &&
        !this.detailsLocked
      ) {
        this.applied.random_seed = info.random_seed;
        this.filters.random_seed = info.random_seed;
        void this.load(0, true);
      } else if (
        this.page &&
        (this.page.revision !== info.revision ||
          this.page.preferences_key !== info.preferences_key ||
          (typeof this.page.cache_revision === "number" &&
            typeof info.cache_revision === "number" &&
            this.page.cache_revision !== info.cache_revision) ||
          (typeof this.page.cache_context === "string" &&
            typeof info.cache_context === "string" &&
            this.page.cache_context !== info.cache_context)) &&
        !this.loading
      )
        if (this.selected) {
          if (
            !this.detailsLocked &&
            (this.versions?.revision !== info.revision ||
              this.versions?.preferences_key !== info.preferences_key)
          )
            void this.loadVersions();
        } else void this.load(this.page.offset, true);
    } catch (error) {
      denied = errorCode(error) === "unauthorized";
      if (generation === this.generation && request === this.statusRequest)
        this.fail(error);
    } finally {
      if (
        generation === this.generation &&
        request === this.statusRequest &&
        this.isConnected &&
        !denied &&
        !document.hidden
      ) {
        this.timer = setTimeout(
          () => void this.refreshStatus(),
          (this.info?.collection_jobs ?? []).some((job) =>
            ["queued", "working", "syncing"].includes(job.status),
          )
            ? 2000
            : this.info?.metadata?.running ||
                this.info?.metadata?.active ||
                (this.info?.phase && this.info.phase !== "idle")
              ? 5000
              : 30000,
        );
        this.requestUpdate();
      }
    }
  }
  private scraperSummary() {
    const status = this.info?.metadata;
    if (!status) return "";
    return `Scrapers ${status.enabled === false ? "off" : status.running || status.active ? `running · ${status.processed}/${status.total}` : status.failed || status.error ? "error · check integration status" : "idle"} · ${status.cached_groups ?? 0} scraped`;
  }
  private async sync() {
    if (!this.client || !this.scope || !this.showManagement || this.requesting)
      return;
    const generation = this.generation;
    this.requesting = true;
    this.error = this.notice = "";
    this.requestUpdate();
    try {
      await this.client.librarySync(this.scope);
      if (generation !== this.generation) return;
      this.notice =
        "Library sync requested. Cached titles remain available while it runs.";
      this.noticeSeverity = "progress";
      void this.refreshStatus();
    } catch (error) {
      if (generation === this.generation) this.fail(error);
    } finally {
      if (generation === this.generation) {
        this.requesting = false;
        this.requestUpdate();
      }
    }
  }
  private async openDialog(id: string) {
    this.closePreview();
    this.requestUpdate();
    await this.updateComplete;
    if (this.isConnected)
      this.renderRoot.querySelector<HTMLDialogElement>(`#${id}`)?.showModal();
  }
  private closeDialog(id: string) {
    this.renderRoot.querySelector<HTMLDialogElement>(`#${id}`)?.close();
    if (id === "title-dialog") {
      this.selected = undefined;
      this.clearVersions();
    }
    this.requestUpdate();
  }
  private async openLinkedTitle(id: string) {
    if (!this.client || !this.scope?.library_enabled) return;
    const generation = this.generation,
      request = ++this.versionRequest;
    try {
      const result = await this.client.libraryVersions(this.scope, id);
      if (generation !== this.generation || request !== this.versionRequest)
        return;
      const row =
        result.items.find((item) => item.id === id) ?? result.items[0];
      if (!row) throw new Error("Library title is unavailable.");
      this.selected = row;
      this.versions = result;
      this.activeVersion = row;
      this.requestUpdate();
      await this.openDialog("title-dialog");
      if (this.dialogOnly) void this.refreshStatus();
    } catch (error) {
      if (generation === this.generation && request === this.versionRequest)
        this.fail(error);
    }
  }
  private select(row: LibrarySummary) {
    if (this.cachedUnverified) return;
    this.closePreview();
    this.clearVersions();
    this.selected = row;
    void this.openDialog("title-dialog");
    void this.loadVersions();
  }
  private clearVersions() {
    this.controlLocked =
      this.collectionLocked =
      this.scrapeLocked =
      this.artworkLocked =
      this.editLocked =
        false;
    this.versionRequest++;
    this.versions = undefined;
    this.activeVersion = undefined;
    this.versionsError = "";
    this.versionsLoading = false;
  }
  private async loadVersions(offset = 0) {
    if (this.detailsLocked) return;
    if (!this.client || !this.scope || !this.selected) return;
    const generation = this.generation,
      request = ++this.versionRequest,
      id = this.selected.id,
      activeId = this.activeVersion?.id;
    this.versionsLoading = true;
    this.versionsError = "";
    this.requestUpdate();
    try {
      const result = await this.client.libraryVersions(
        this.scope,
        id,
        offset,
        offset ? this.versions?.revision : undefined,
      );
      if (
        generation !== this.generation ||
        request !== this.versionRequest ||
        this.selected?.id !== id
      )
        return;
      this.versions = result;
      this.activeVersion =
        result.items.find((item) => item.id === activeId) ?? result.items[0];
      if (this.activeVersion)
        this.selected = { ...this.selected, title: this.activeVersion.title };
    } catch (error) {
      if (generation === this.generation && request === this.versionRequest) {
        if (["unauthorized", "library_disabled"].includes(errorCode(error)))
          this.fail(error);
        else if (errorCode(error) === "refresh_required" && offset) {
          void this.loadVersions();
        } else this.versionsError = errorMessage(error);
      }
    } finally {
      if (generation === this.generation && request === this.versionRequest) {
        this.versionsLoading = false;
        this.requestUpdate();
      }
    }
  }
  private format(row: LibrarySummary) {
    const formats =
      row.formats ??
      (row.edition && row.edition.toLowerCase() !== "multiple"
        ? [row.edition]
        : []);
    return formats.length
      ? formats.join(", ") + (row.formats_truncated ? "…" : "")
      : "Formats unavailable · sync library to refresh";
  }
  private years(row: LibrarySummary) {
    return row.years?.join(", ") || String(row.year ?? "—");
  }
  private runtime(row: LibrarySummary) {
    if (row.duration_seconds === null) return "Unknown";
    const minimum = (row.duration_seconds / 60).toFixed(2);
    const maximum = row.maximum_duration_seconds;
    return `${minimum}${maximum != null && maximum !== row.duration_seconds ? `–${(maximum / 60).toFixed(2)}` : ""} min`;
  }
  private resizeColumn(event: KeyboardEvent, index: number) {
    if (!["ArrowLeft", "ArrowRight", "Home"].includes(event.key)) return;
    event.preventDefault();
    this.widths[index] =
      event.key === "Home"
        ? [360, 90, 260, 150, 140, 210][index]
        : Math.max(
            80,
            Math.min(
              800,
              this.widths[index] + (event.key === "ArrowLeft" ? -20 : 20),
            ),
          );
    this.preferences?.set({ widths: [...this.widths] });
    this.requestUpdate();
  }
  private versionKey(event: KeyboardEvent) {
    if (this.detailsLocked) return;
    if (
      !this.versions?.items.length ||
      !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
    )
      return;
    event.preventDefault();
    const items = this.versions.items;
    const current = items.findIndex(
      (item) => item.id === this.activeVersion?.id,
    );
    const index =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (current + (event.key === "ArrowLeft" ? -1 : 1) + items.length) %
            items.length;
    this.activeVersion = items[index];
    this.requestUpdate();
    void this.updateComplete.then(() =>
      this.renderRoot
        .querySelector<HTMLButtonElement>(`#version-${index}`)
        ?.focus(),
    );
  }
  private sort(key: string) {
    let seed = String(this.applied.random_seed ?? "");
    if (key === "random") {
      let fresh: string;
      try {
        fresh = randomId().replaceAll("-", "");
      } catch (error) {
        this.fail(error);
        return;
      }
      seed =
        fresh !== seed
          ? fresh
          : (fresh[0] === "0" ? "1" : "0") + fresh.slice(1);
    }
    this.applied = {
      ...this.applied,
      sort: key,
      descending:
        key !== "random" && this.applied.sort === key
          ? !this.applied.descending
          : false,
      random_seed: seed,
    };
    this.preferences?.set({
      sort: this.applied.sort,
      descending: this.applied.descending,
      ...(key === "random" ? { random_seed: seed } : {}),
    });
    void this.load();
  }
  private openFilters() {
    this.initialFilterSelection = structuredClone(this.applied);
    this.draft = this.initialFilterSelection;
    this.facetChoices = structuredClone(this.page?.facets ?? {});
    void this.openDialog("filter-dialog");
  }
  private applyFilterChanges(recentlyAdded = false) {
    const next = { ...this.applied };
    for (const key of [...FILTERS.map(([key]) => key), "status"])
      next[key] = this.draft[key] ?? [];
    next.system_filters =
      this.advanced && this.scope?.permissions.edit
        ? (this.draft.system_filters ?? [])
        : [];
    next.missing_metadata_artwork = !!(
      this.advanced &&
      this.scope?.permissions.edit &&
      this.draft.missing_metadata_artwork
    );
    next.missing_purchase_information = !!(
      this.showManagement && this.draft.missing_purchase_information
    );
    next.recently_added = recentlyAdded;
    this.applied = next;
    void this.load();
  }
  private clearFilters() {
    clearTimeout(this.searchTimer);
    this.filters = {
      query: "",
      sort: this.applied.sort,
      descending: this.applied.descending,
      random_seed: this.applied.random_seed,
    };
    this.applied = { ...this.filters };
    this.draft = {};
    this.saveFilters();
    void this.load();
  }
  private fromDetails(key: string, value: string) {
    if (this.detailsLocked || this.checkingCollection) return;
    const allMovies =
      key === "collection" && value.toLowerCase().trim() === "all";
    if (key === "collection") {
      const mapped = collectionStatus(value);
      if (mapped) {
        key = "status";
        value = mapped;
      }
    }
    if (
      key === "status" &&
      !(MOVIE_FILTERS as readonly string[]).includes(value)
    )
      return;
    if (this.dialogOnly) {
      this.dispatchEvent(
        new CustomEvent("browse-library", {
          detail: { key, value },
          bubbles: true,
          composed: true,
        }),
      );
      this.closeDialog("title-dialog");
      return;
    }
    if (allMovies) {
      this.clearFilters();
      this.closeDialog("title-dialog");
      return;
    }
    clearTimeout(this.searchTimer);
    this.filters = {
      query: key === "query" ? value : "",
      sort: this.applied.sort,
      descending: this.applied.descending,
      random_seed: this.applied.random_seed,
      ...(key === "query" ? {} : { [key]: [value] }),
    };
    this.applied = structuredClone(this.filters);
    this.draft = {};
    this.saveFilters();
    this.closeDialog("title-dialog");
    void this.load();
    void this.updateComplete.then(() =>
      this.renderRoot
        .querySelector<HTMLElement>(
          this.dashboard ? '[name="library_query"]' : "#library-search-button",
        )
        ?.focus({ preventScroll: true }),
    );
  }
  private detailLink(key: string, value: string, label = value) {
    if (key === "collection" && value.toLowerCase().trim() === "all")
      return html`${label}`;
    return html`<button
      type="button"
      class="link detail-link"
      ?disabled=${this.detailsLocked || this.checkingCollection}
      @click=${() => this.fromDetails(key, key === "query" ? JSON.stringify(value) : value)}
    >
      ${label}
    </button>`;
  }
  private refreshCached() {
    void this.load();
    void this.refreshStatus();
  }
  private updateSearch(query: string, immediate: boolean) {
    this.filters.query = query;
    clearTimeout(this.searchTimer);
    if (immediate) this.applySearch();
    else {
      // A reply to the previous query can arrive during the debounce window.
      if (this.loading) this.listRequest++;
      this.searchTimer = setTimeout(
        () => this.applySearch(),
        this.dashboard ? 300 : 250,
      );
    }
  }
  private applySearch() {
    clearTimeout(this.searchTimer);
    this.searchTimer = undefined;
    this.applied = { ...this.applied, query: this.filters.query };
    void this.load();
  }
  private choices(key: string, facet: string) {
    const values =
      key === "status" ? [...MOVIE_FILTERS] : (this.page?.facets[facet] ?? []);
    // Keep the initial options visible while the filtered results are reloaded.
    const choices = [
      ...new Set([
        ...(this.facetChoices[facet] ?? []),
        ...values,
        ...((this.draft[key] ?? []) as string[]),
      ]),
    ];
    this.facetChoices[facet] = choices;
    if (key === "rating") {
      const rank: Record<string, number> = {
        "NC-17": 8,
        "NR-R": 7,
        R: 7,
        "NR-PG-13": 6,
        "PG-13": 6,
        "NR-PG": 5,
        PG: 5,
        "NR-G": 1,
        G: 1,
      };
      choices.sort(
        (a, b) =>
          (rank[a.toUpperCase()] ?? 3) - (rank[b.toUpperCase()] ?? 3) ||
          a.localeCompare(b),
      );
    }
    return choices.filter(
      (value) =>
        (key !== "collection" || !hiddenFilterCollection(value)) &&
        (key !== "status" ||
          (MOVIE_FILTERS as readonly string[]).includes(value)),
    );
  }

  private cover(row: LibrarySummary, artworkKey = row.artwork_key) {
    return html`<kaleidescape-library-cover
      .client=${this.client}
      .scope=${this.scope}
      .queue=${this.coverQueue ?? this.covers}
      .artworkKey=${artworkKey}
      .title=${row.title}
    ></kaleidescape-library-cover>`;
  }
  private date(value: string | null | undefined) {
    return value
      ? new Date(
          value.length === 10 ? `${value}T00:00:00` : value,
        ).toLocaleString(undefined, {
          dateStyle: "medium",
          ...(value.length === 10 ? {} : { timeStyle: "short" as const }),
        })
      : "Not yet synced";
  }
  private async checkCollection(request: string, acknowledge = false) {
    if (!this.client || !this.scope || this.checkingCollection) return;
    if (
      acknowledge &&
      !window.confirm(
        "Inspect the collection on the device first. Acknowledging does not undo a change or send another one; it allows a new request even if the previous change already applied. Continue?",
      )
    )
      return;
    const generation = this.generation;
    this.checkingCollection = true;
    this.collectionRecoveryNotice = "";
    this.error = "";
    this.requestUpdate();
    try {
      const result = await (acknowledge
        ? this.client.collectionAcknowledge(this.scope, request)
        : this.client.collectionCheck(this.scope, request));
      if (generation !== this.generation) return;
      this.notice =
        result.status === "confirmed"
          ? "Collection membership confirmed on the device."
          : result.status === "abandoned"
            ? "Request acknowledged. Acknowledging did not send a device change."
            : "The requested membership is not confirmed. Inspect the device before acknowledging this request.";
      this.noticeSeverity =
        result.status === "confirmed"
          ? "success"
          : result.status === "abandoned"
            ? "info"
            : "warning";
      this.collectionRecoveryNotice = this.notice;
      void this.load();
      void this.refreshStatus();
    } catch (error) {
      if (generation === this.generation) {
        this.collectionRecoveryNotice = errorMessage(error);
        this.fail(error);
      }
    } finally {
      if (generation === this.generation) {
        this.checkingCollection = false;
        this.requestUpdate();
      }
    }
  }
  private async dismissCollectionJob(request: string) {
    if (!this.client || !this.scope) return;
    const generation = this.generation;
    try {
      await this.client.dismissCollectionJob(this.scope, request);
      if (generation === this.generation) void this.refreshStatus();
    } catch (error) {
      if (generation === this.generation) this.fail(error);
    }
  }
  private async loadPurchaseTotals(force = false) {
    if (
      !this.client ||
      !this.scope?.library_enabled ||
      !this.showManagement ||
      (!force &&
        this.purchaseTotals &&
        this.purchaseTotals.revision === this.info?.revision)
    )
      return;
    if (this.purchaseLoading) {
      this.purchaseReload = true;
      return;
    }
    const generation = this.generation;
    this.purchaseLoading = true;
    this.purchaseError = "";
    this.requestUpdate();
    try {
      const result = await this.client.libraryPurchaseTotals(this.scope);
      if (generation === this.generation) this.purchaseTotals = result;
    } catch (error) {
      if (generation !== this.generation) return;
      this.purchaseTotals = undefined;
      this.purchaseError = errorMessage(error);
      if (["unauthorized", "library_disabled"].includes(errorCode(error)))
        this.fail(error);
    } finally {
      if (generation === this.generation) {
        this.purchaseLoading = false;
        if (this.purchaseReload) {
          this.purchaseReload = false;
          void this.loadPurchaseTotals(true);
        }
        this.requestUpdate();
      }
    }
  }
  private purchaseAmount(field: "library_cost" | "retail_price" | "savings") {
    if (!this.purchaseTotals)
      return this.purchaseError ? "Unavailable" : "Loading…";
    if (!this.purchaseTotals.purchase_count) return "No recorded purchases";
    return (
      this.purchaseTotals.currencies
        .map((row) => row[field])
        .filter((value) => value !== null)
        .join(" · ") || "Not available"
    );
  }
  private renderDisplayOptions(keys: string[]) {
    return DISPLAY_OPTIONS.filter(([key]) => keys.includes(key)).map(
      ([key, label]) =>
        html`<label class="check"
          ><input
            type="checkbox"
            name=${key}
            .checked=${this.display[key]}
            @change=${(event: Event) => {
              const value = (event.target as HTMLInputElement).checked;
              this.display = { ...this.display, [key]: value };
              this.preferences?.set({ [key]: value });
              if (key === "show_library_cost" && value)
                void this.loadPurchaseTotals();
              this.requestUpdate();
            }}
          />${label}</label
        >`,
    );
  }
  private renderOptionsDialog() {
    return html`<dialog
      id="library-options"
      class="database-dialog library-options"
      aria-labelledby="library-options-title"
      @click=${dismissBackdrop}
    >
      <div class="card-head">
        <h2 id="library-options-title">Library display options</h2>
        ${closeButton(() => this.closeDialog("library-options"))}
      </div>
      <div class="options-body">
        <p class="muted">
          Changes save automatically for your HA user’s
          ${this.preferences?.profile} layout.
        </p>
        <div class="options-fields">
          <section class="options-section" aria-labelledby="options-general">
            <h3 id="options-general">General</h3>
            <label
              >Library badge style<select
                name="library_badge_style"
                .value=${this.libraryBadgeStyle}
                @change=${(event: Event) => {
                  this.libraryBadgeStyle =
                    (event.target as HTMLSelectElement).value === "text"
                      ? "text"
                      : "icons";
                  this.preferences?.set({
                    library_badge_style: this.libraryBadgeStyle,
                  });
                  this.requestUpdate();
                }}
              >
                <option
                  value="icons"
                  ?selected=${this.libraryBadgeStyle === "icons"}
                >
                  Icons
                </option>
                <option
                  value="text"
                  ?selected=${this.libraryBadgeStyle === "text"}
                >
                  Text
                </option>
              </select></label
            >
            <label
              >Movie status labels<select
                name="movie_status_labels"
                .value=${this.movieStatusLabels}
                @change=${(event: Event) => {
                  this.movieStatusLabels =
                    (event.target as HTMLSelectElement).value === "kaleidescape"
                      ? "kaleidescape"
                      : "modern";
                  this.preferences?.set({
                    movie_status_labels: this.movieStatusLabels,
                  });
                  this.requestUpdate();
                }}
              >
                <option value="modern">Modern format</option>
                <option value="kaleidescape">Kaleidescape format</option>
              </select></label
            >
            <label
              >Visible cast members<input
                type="number"
                name="cast_limit"
                min="1"
                max="30"
                step="1"
                .value=${String(this.castLimit)}
                @change=${(event: Event) => {
                  const value = Number(
                    (event.target as HTMLInputElement).value,
                  );
                  if (Number.isInteger(value) && value >= 1 && value <= 30) {
                    this.castLimit = value;
                    this.preferences?.set({ cast_limit: value });
                    this.requestUpdate();
                  }
                }} /></label
            ><small
              >Billing order, when available. The full cast remains under More
              credits.</small
            >
            ${this.renderDisplayOptions(["show_format", "show_audio_format", "show_badges"])}
          </section>
          ${
            this.mode === "covers"
              ? html`<section
                  class="options-section"
                  aria-labelledby="options-cover"
                >
                  <h3 id="options-cover">Cover View</h3>
                  <label
                    >Cover-art size<input
                      type="range"
                      name="cover_size"
                      min="90"
                      max="300"
                      step="10"
                      .value=${String(this.coverSize)}
                      @change=${() => this.preferences?.set({ cover_size: this.coverSize })}
                      @input=${(event: Event) => {
                        this.coverSize = Number(
                          (event.target as HTMLInputElement).value,
                        );
                        this.fitGrid(this.gridWidth);
                        this.requestUpdate();
                      }}
                  /></label>
                  ${this.renderDisplayOptions(["show_titles", "show_rating"])}
                </section>`
              : nothing
          }
          <section class="options-section" aria-labelledby="options-data">
            <h3 id="options-data">Data and Cache</h3>
            <label
              >Entries per page<select
                name="library_page_size"
                .value=${String(this.entriesPerPage)}
                @change=${this.changePageSize}
              >
                ${[25, 100, 1000, "all"].map((value) => html`<option value=${value} ?selected=${value === this.entriesPerPage}>${value === "all" ? "All" : value}</option>`)}
              </select></label
            >
            <label
              >Library and cover cache<select
                name="cover_cache"
                .value=${this.coverCacheMode}
                @change=${(event: Event) => {
                  const mode = (event.target as HTMLSelectElement).value;
                  if (
                    mode !== "balanced" &&
                    mode !== "session" &&
                    mode !== "persistent"
                  )
                    return;
                  this.coverCacheMode = mode;
                  this.configureCoverCache();
                  try {
                    localStorage.setItem(
                      "kaleidescape-companion:cover-cache-mode",
                      mode,
                    );
                    this.coverCacheMessage = "";
                  } catch {
                    this.coverCacheMessage =
                      "This browser could not save the cache choice; it applies until the panel closes.";
                  }
                  this.requestUpdate();
                }}
              >
                <option value="balanced">Balanced</option>
                <option value="session">Keep for session</option>
                <option value="persistent" ?disabled=${!this.cacheUser}>
                  Keep across restarts
                </option>
              </select></label
            >
            <small
              >Balanced limits memory. Keep for session retains loaded covers in
              memory until the panel closes and can use substantial memory. Keep
              across restarts saves Library results and covers in this browser.
              Changing modes does not clear saved data. The server artwork cache
              has a separate limit.</small
            >
            <button
              type="button"
              ?disabled=${this.clearingCovers}
              @click=${this.clearCoverCache}
            >
              Clear Library and cover cache
            </button>
            ${this.coverCacheMessage ? html`<small role="status">${this.coverCacheMessage}</small>` : nothing}
            ${this.showManagement ? this.renderDisplayOptions(["show_library_cost"]) : nothing}
          </section>
        </div>
      </div>
    </dialog>`;
  }
  private renderSystemFilterSection() {
    return this.advanced && this.scope?.permissions.edit
      ? html`<fieldset class="system-filter-section">
          <legend>
            <span class="facet-heading"
              ><span>System Filters</span
              ><button
                type="button"
                class="facet-clear"
                aria-label="Clear System Filters"
                ?disabled=${!(this.draft.system_filters as string[] | undefined)?.length && !this.draft.missing_metadata_artwork && !this.draft.missing_purchase_information}
                @click=${() => {
                  this.draft = {
                    ...this.draft,
                    system_filters: [],
                    missing_metadata_artwork: false,
                    missing_purchase_information: false,
                  };
                  this.applyFilterChanges();
                }}
              >
                Clear</button
              ><span class="facet-count"
                >${(this.draft.system_filters as string[] | undefined)?.length ?? 0}</span
              ></span
            >
          </legend>
          <div class="facet-options">
            ${(
              [
                [
                  "missing_metadata_artwork",
                  "Missing metadata or artwork (legacy)",
                ],
                [
                  "missing_purchase_information",
                  "Missing purchase information (legacy)",
                ],
              ] as const
            ).map(([key, label]) =>
              this.draft[key]
                ? html`<div class="system-filter-option">
                    <label class="check">
                      <input
                        type="checkbox"
                        checked
                        @change=${() => {
                          this.draft = { ...this.draft, [key]: false };
                          this.applyFilterChanges();
                        }}
                      />${label}</label
                    >${settingHint(label, "This filter came from an older link. Clear it to use the System Filters above.")}
                  </div>`
                : nothing,
            )}
            ${SYSTEM_FILTERS.map(
              ([key, label, hint]) =>
                html`<div class="system-filter-option">
                  <label class="check"
                    ><input
                      type="checkbox"
                      name="system_filter"
                      .value=${key}
                      .checked=${((this.draft.system_filters ?? []) as string[]).includes(key)}
                      @change=${(event: Event) => {
                        const values = (this.draft.system_filters ??
                          []) as string[];
                        this.draft = {
                          ...this.draft,
                          system_filters: (event.target as HTMLInputElement)
                            .checked
                            ? [...values, key]
                            : values.filter((value) => value !== key),
                        };
                        this.applyFilterChanges();
                      }}
                    />${label}</label
                  >${settingHint(label, hint)}
                </div>`,
            )}
          </div>
        </fieldset>`
      : nothing;
  }
  private renderFilterDialog() {
    const groups = [
      ["status", "Movie status", "status"],
      ...FILTERS.filter(([key]) => key !== "actor" && key !== "director"),
    ].filter(
      ([key, , facet]) =>
        key !== "collection" ||
        this.choices(key, facet).some(
          (value) => !hiddenFilterCollection(value),
        ) ||
        ((this.draft[key] ?? []) as string[]).some(
          (value) => !hiddenFilterCollection(value),
        ),
    );
    groups.splice(5, 0, ["system", "System Filters", "system"]);
    return html`<dialog
      id="filter-dialog"
      @click=${dismissBackdrop}
      class="database-dialog library-dialog"
      aria-labelledby="filters-title"
    >
      <div class="card-head">
        <h2 id="filters-title">Library filters</h2>
        ${closeButton(() => this.closeDialog("filter-dialog"))}
      </div>
      <p class="filter-intro">
        Select any options within a category. Movies must match every category
        you choose.
      </p>
      <div class="facet-groups">
        ${groups.map(([key, label, facet]) => {
          if (key === "system") return this.renderSystemFilterSection();
          const selected = (this.draft[key] ?? []) as string[];
          const choices = this.choices(key, facet);
          return html`<fieldset>
            <legend>
              <span class="facet-heading">
                <span>${label}</span>
                <button
                  type="button"
                  class="facet-clear"
                  aria-label=${`Clear ${label} filters`}
                  ?disabled=${!selected.length}
                  @click=${() => {
                    this.draft = { ...this.draft, [key]: [] };
                    this.applyFilterChanges();
                  }}
                >
                  Clear
                </button>
                <span
                  class="facet-count"
                  aria-label=${`${selected.length} selected`}
                  >${selected.length}</span
                >
              </span>
            </legend>
            <div class="facet-options">
              ${
                choices.length
                  ? choices.map(
                      (value) =>
                        html`<label class="check"
                          ><input
                            type="checkbox"
                            name=${key}
                            .value=${value}
                            .checked=${selected.includes(value)}
                            ?disabled=${selected.length >= 100 && !selected.includes(value)}
                            @change=${(event: Event) => {
                              const current = (this.draft[key] ??
                                []) as string[];
                              this.draft = {
                                ...this.draft,
                                [key]: (event.target as HTMLInputElement)
                                  .checked
                                  ? [...current, value]
                                  : current.filter((item) => item !== value),
                              };
                              this.applyFilterChanges();
                            }}
                          />${key === "status" ? renderCollectionBadge(statusFilterLabel(value, this.movieStatusLabels)) : key === "rating" ? renderRatingBadge(value) : key === "collection" ? renderCollectionBadge(value) : key === "format" && formatBadges({ formats: [value] }).length === 1 ? renderFormatBadges({ formats: [value] }) : value}</label
                        >`,
                    )
                  : html`<p class="muted">No matching options</p>`
              }
            </div>
          </fieldset>`;
        })}
      </div>
      ${["actor", "director"].map((key) => {
        const selected = (this.draft[key] ?? []) as string[];
        return selected.map(
          (name) =>
            html`<button
              type="button"
              class="person-chip"
              aria-label=${`Remove ${name}`}
              @click=${() => {
                this.draft = {
                  ...this.draft,
                  [key]: selected.filter((item) => item !== name),
                };
                this.applyFilterChanges();
              }}
            >
              ${name} ×
            </button>`,
        );
      })}
      ${
        this.dashboard
          ? nothing
          : html`<div class="actions filter-actions">
              <button
                type="button"
                @click=${() => {
                  this.draft = {};
                  this.applyFilterChanges();
                }}
              >
                Reset filters
              </button>
              <button
                type="button"
                @click=${() => {
                  if (this.draft !== this.initialFilterSelection) {
                    this.draft = this.initialFilterSelection;
                    this.applyFilterChanges(!!this.draft.recently_added);
                  }
                  this.closeDialog("filter-dialog");
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                class="primary"
                @click=${() => this.closeDialog("filter-dialog")}
              >
                Apply
              </button>
            </div>`
      }
    </dialog>`;
  }
  private renderCollectionAction(row: LibraryTitle) {
    if (!this.showManagement) return nothing;
    return html`<kaleidescape-library-collection-add
        slot="collection"
        .client=${this.client}
        .scope=${this.scope}
        .version=${row}
        .revision=${this.versions?.revision ?? 0}
        .enabled=${!!this.info?.collection_add_enabled}
        .choices=${this.info?.collection_choices ?? []}
        .jobs=${this.info?.collection_jobs ?? []}
        .blocked=${this.controlLocked || this.scrapeLocked || this.artworkLocked || !!this.info?.pending_adds?.length}
        @collection-lock=${(event: CustomEvent<boolean>) => {
          if (event.detail !== this.collectionLocked) {
            this.collectionLocked = event.detail;
            this.requestUpdate();
          }
        }}
        @collection-changed=${(
          event: CustomEvent<{ status: string; request_id: string }>,
        ) => {
          this.collectionLocked = false;
          this.observedCollectionJobs.add(event.detail.request_id);
          this.collectionToast = "Collection change queued.";
          this.collectionToastSeverity = "progress";
          clearTimeout(this.collectionToastTimer);
          this.collectionToastTimer = setTimeout(() => {
            this.collectionToast = "";
            this.requestUpdate();
          }, 5000);
          void this.refreshStatus();
        }}
      ></kaleidescape-library-collection-add>
      ${(this.info?.pending_adds ?? []).map(
        (item) =>
          html`<div slot="collection" class="warning" role="status">
            Collection changes are paused while an earlier change for
            <strong>${item.title}</strong> is unconfirmed. Check membership
            without sending another change, or inspect the server and
            acknowledge it.
            ${this.collectionRecoveryNotice ? html`<p>${this.collectionRecoveryNotice}</p>` : nothing}
            <div class="actions">
              <button
                ?disabled=${this.checkingCollection}
                @click=${() => this.checkCollection(item.request_id)}
              >
                Check membership
              </button>
              <button
                ?disabled=${this.checkingCollection}
                @click=${() => this.checkCollection(item.request_id, true)}
              >
                Acknowledge unconfirmed change
              </button>
            </div>
          </div>`,
      )}`;
  }
  private pendingCollection(item: LibrarySummary): CollectionJob | undefined {
    if (!this.showManagement) return undefined;
    return this.info?.collection_jobs?.find(
      (job) =>
        job.group_id === item.id &&
        ["queued", "working", "syncing"].includes(job.status),
    );
  }
  private pendingCollectionBadge(item: LibrarySummary) {
    const job = this.pendingCollection(item);
    if (!job) return nothing;
    const name =
      (
        {
          new: "Unwatched",
          played: "Watched",
          paused: "In Progress",
          watchsoon: "Watch Soon",
        } as Record<string, string>
      )[job.collection.toLowerCase().replace(/[\s_-]+/g, "")] ?? job.collection;
    return html`<span
      class="pending-collection-badge"
      role="status"
      aria-label=${`Collection change in progress: ${name}`}
      >${collectionSymbol(name)}<span>${name}</span
      ><span class="collection-spinner" aria-hidden="true"></span
    ></span>`;
  }
  private compactRuntime(seconds: number | null | undefined) {
    if (seconds == null) return "Runtime unknown";
    const minutes = Math.round(seconds / 60);
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
  }
  private warningMessage(item: LibrarySummary) {
    if (!this.showManagement) return "";
    return [
      ...(item.missing_metadata_artwork ? ["Missing metadata or artwork"] : []),
      ...(item.scraper_conflict
        ? ["Scraper conflict: review a provider match"]
        : []),
    ].join("; ");
  }
  private renderWarningDetails() {
    if (!this.advanced || !this.scope?.permissions.edit) return nothing;
    const details = this.versions?.warning_details;
    if (!details) return nothing;
    const provider = (name: string) =>
      name === "tmdb"
        ? "TMDB"
        : name === "kaleidescape"
          ? "Kaleidescape Store"
          : name;
    const issues = [
      ...details.missing_providers.map(
        (name) => `Missing metadata: ${provider(name)}`,
      ),
      ...details.missing_artwork.map(
        (name) => `Missing ${name === "poster" ? "cover" : "backdrop"} artwork`,
      ),
      ...details.conflict_providers.map((name) => {
        const explanation = conflictDescription(
          details.conflict_reasons?.[name],
        );
        return `${provider(name)}: ${explanation}`;
      }),
    ];
    return issues.length
      ? html`<div class="warning" role="status">
          <strong>Needs attention</strong>
          <ul>
            ${issues.map((issue) => html`<li>${issue}</li>`)}
          </ul>
        </div>`
      : nothing;
  }
  private conflictIcon(item: LibrarySummary) {
    const issues = this.warningMessage(item);
    return issues
      ? html`<span
          class="scraper-conflict-icon"
          role="img"
          aria-label=${issues}
          title=${issues}
          >⚠</span
        >`
      : nothing;
  }
  private renderScrapeAction(row: LibraryTitle) {
    return html`<kaleidescape-title-scrape
      slot="collection"
      .client=${this.client}
      .scope=${this.scope}
      .versionId=${row.id}
      .blocked=${this.controlLocked || this.collectionLocked || this.editLocked || this.scrapeLocked || this.artworkLocked}
      @scrape-status-changed=${() => void this.load(this.page?.offset ?? 0, true)}
      @scrape-lock=${(event: CustomEvent<boolean>) => {
        if (event.detail !== this.scrapeLocked) {
          this.scrapeLocked = event.detail;
          this.requestUpdate();
        }
      }}
      @metadata-changed=${async () => {
        this.scrapeLocked = false;
        this.versions = undefined;
        await this.load(this.page?.offset ?? 0, true);
        await this.loadVersions();
        void this.refreshStatus();
      }}
      @collection-refreshed=${(
        event: CustomEvent<{
          title_id: string;
          collections: string[];
          revision: number;
        }>,
      ) => {
        const { title_id, collections, revision } = event.detail;
        if (this.versions) {
          this.versions = {
            ...this.versions,
            revision,
            items: this.versions.items.map((item) =>
              item.id === title_id ? { ...item, collections } : item,
            ),
          };
          if (this.activeVersion?.id === title_id)
            this.activeVersion = { ...this.activeVersion, collections };
        }
        void this.load(this.page?.offset ?? 0, true);
        void this.refreshStatus();
      }}
    ></kaleidescape-title-scrape>`;
  }
  private renderMovieJournal(titleId: string) {
    return html`<kaleidescape-library-journal
      class="movie-journal"
      .client=${this.client}
      .scope=${this.scope}
      .titleId=${titleId}
      .editable=${this.advanced && !!this.scope?.permissions.edit}
      .unified=${true}
    ></kaleidescape-library-journal>`;
  }
  private repairLock(locked: boolean) {
    this.dispatchEvent(
      new CustomEvent("control-lock", {
        detail: locked,
        bubbles: true,
        composed: true,
      }),
    );
  }
  private async refreshPurchaseDetails() {
    const offset = this.versions?.offset ?? 0;
    this.purchaseManagerOpen = false;
    this.purchaseRepairBusy = false;
    this.repairLock(false);
    this.versions = undefined;
    this.requestUpdate();
    await this.load(this.page?.offset ?? 0, true);
    await this.loadVersions(offset);
    void this.refreshStatus();
  }
  private renderMoviePurchases() {
    if (!this.advanced || !this.scope?.permissions.edit) return nothing;
    const details = this.versions?.group_purchase_details;
    if (!details) return nothing;
    return html`<details class="movie-purchases">
      <summary>
        Purchase details
        <button
          type="button"
          class="link summary-edit"
          @click=${(event: Event) => {
            event.preventDefault();
            event.stopPropagation();
            this.purchaseManagerOpen = true;
            this.repairLock(true);
            this.requestUpdate();
          }}
        >
          edit
        </button>
      </summary>
      ${
        details.unavailable
          ? html`<p>Purchase information unavailable.</p>`
          : (details.records.length || details.manual.length
              ? [details.records[0]]
              : []
            ).map((purchase, index) => {
              const values = purchaseValues(
                details.records,
                details.manual,
                index,
              );
              const href = storeLink(values.href);
              return html`<p>
                ${values.purchased_on ? this.date(values.purchased_on) : "Date not imported"}${purchase ? html` · ${purchase.title}` : nothing}<br />
                Paid: ${values.purchase_price ?? "Unknown"} · Retail:
                ${values.retail_price ?? "Unknown"}<br />
                Order: ${values.order_id ?? "Unknown"}
                ${href ? html`<br /><a href=${href} target="_blank" rel="noopener noreferrer">store link</a>` : nothing}
              </p>`;
            })
      }
      ${!details.unavailable && details.records.length > 1 ? html`<p class="muted">Multiple purchase records are saved for this movie.</p>` : nothing}
      ${!details.unavailable && !details.records.length && !details.manual.length ? html`<p>No purchase details saved.</p>` : nothing}
      ${details.truncated ? html`<p class="warning">Additional purchase details are available in Database.</p>` : nothing}
    </details>`;
  }
  private renderTitleDialog() {
    const group = this.selected;
    const row = this.activeVersion;
    const multiple = (this.versions?.total ?? group?.version_count ?? 1) > 1;
    const admin = this.showManagement;
    const unified = true;
    const locked = this.detailsLocked || this.checkingCollection;
    const ratings = group?.content_ratings ?? [
      ...new Set(
        [
          group?.rating,
          ...(this.versions?.items ?? []).map((item) => item.rating),
        ].filter((value): value is string => !!value?.trim()),
      ),
    ];
    const backdrop =
      row && "backdrop_key" in row
        ? row.backdrop_key
        : row?.enrichment?.tmdb?.backdrop_key;
    return html`<dialog
        id="title-dialog"
        @cancel=${(event: Event) => {
          event.preventDefault();
          this.closeDialog("title-dialog");
        }}
        @click=${dismissBackdrop}
        class=${`database-dialog library-dialog movie-dialog inset-dialog${backdrop ? " has-backdrop" : ""}`}
        aria-labelledby="library-title"
        @close=${() => {
          this.selected = undefined;
          this.clearVersions();
          this.controlLocked = false;
          if (this.dialogOnly)
            this.dispatchEvent(
              new CustomEvent("title-dialog-closed", {
                bubbles: true,
                composed: true,
              }),
            );
          this.requestUpdate();
        }}
      >
        ${
          group
            ? html`
                <div class="movie-close">
                  ${closeButton(() => this.closeDialog("title-dialog"))}
                </div>
                <div class="movie-intro">
                  ${backdrop && row ? html`<div class="movie-hero" aria-hidden="true">${this.cover(row, backdrop)}</div>` : nothing}
                  <div class="movie-heading">
                    <h2 id="library-title">
                      ${this.detailLink("query", group.title)}
                    </h2>
                  </div>
                  <p class="movie-summary">
                    ${(row?.year ?? group.year) ? this.detailLink("year", String(row?.year ?? group.year)) : "Year unknown"}
                    ·
                    ${this.compactRuntime(row?.duration_seconds ?? group.duration_seconds)}
                    ${row?.genres.length ? html` · ${row.genres.map((genre, index) => html`${index ? ", " : ""}${this.detailLink("genre", genre)}`)}` : nothing}
                  </p>
                  <slot name="journal-entry"></slot>
                  ${this.renderWarningDetails()}
                  <div class="detail-badges movie-heading-badges">
                    ${renderFormatBadges(multiple ? group : (row ?? group), false, (value) => this.fromDetails("format", value), locked)}
                    ${ratings.map((rating) => renderRatingBadge(rating, (value) => this.fromDetails("rating", value), locked))}
                    ${movieStatuses(group).map(
                      (status) =>
                        html`<button
                          class=${`movie-status collection-badge collection-${collectionKind(movieStatusLabel(status, this.movieStatusLabels))}`}
                          ?disabled=${locked}
                          @click=${() => this.fromDetails("status", status)}
                        >
                          ${collectionSymbol(movieStatusLabel(status, this.movieStatusLabels))}
                          <span
                            >${movieStatusLabel(status, this.movieStatusLabels)}</span
                          >
                        </button>`,
                    )}
                    ${group.is_recently_added ? renderCollectionBadge("Recently Added", () => this.fromDetails("status", "recently_added"), locked, "Filter by movie status: Recently Added") : nothing}
                    ${group.is_favorite ? renderCollectionBadge("Favorites", () => this.fromDetails("status", "favorite"), locked) : nothing}
                    ${group.collections
                      .filter(
                        (collection) =>
                          !statusCollection(collection) &&
                          collectionStatus(collection) !== "favorite",
                      )
                      .map((collection) =>
                        renderCollectionBadge(
                          collection,
                          () => this.fromDetails("collection", collection),
                          locked,
                          collection.toLowerCase().trim() === "all"
                            ? "Show all movies"
                            : undefined,
                        ),
                      )}
                  </div>
                  ${
                    row
                      ? html`<kaleidescape-device-controls
                          .client=${this.client}
                          .scope=${this.scope}
                          .versionId=${row.id}
                          mode="movie"
                          .advanced=${this.showManagement}
                          @control-lock=${(event: CustomEvent<boolean>) => {
                            if (event.detail !== this.controlLocked) {
                              this.controlLocked = event.detail;
                              this.requestUpdate();
                            }
                          }}
                          >${this.renderCollectionAction(row)}${
                            admin
                              ? html`<kaleidescape-title-edit
                                    slot="collection"
                                    .client=${this.client}
                                    .scope=${this.scope}
                                    .versionId=${row.id}
                                    .blocked=${this.controlLocked || this.collectionLocked || this.scrapeLocked || this.artworkLocked}
                                    @edit-lock=${(
                                      event: CustomEvent<boolean>,
                                    ) => {
                                      if (event.detail !== this.editLocked) {
                                        this.editLocked = event.detail;
                                        this.requestUpdate();
                                      }
                                    }}
                                    @metadata-changed=${async () => {
                                      this.editLocked = false;
                                      this.versions = undefined;
                                      await this.load(
                                        this.page?.offset ?? 0,
                                        true,
                                      );
                                      await this.loadVersions();
                                      void this.refreshStatus();
                                    }}
                                  ></kaleidescape-title-edit>
                                  ${this.renderScrapeAction(row)}`
                              : nothing
                          }${renderRatings(row)}</kaleidescape-device-controls
                        >`
                      : nothing
                  }
                  ${this.versionsLoading ? html`<p role="status">Loading individual versions…</p>` : nothing}
                  ${
                    this.versionsError
                      ? html`<p class="error" role="alert">
                            ${this.versionsError}
                          </p>
                          <button
                            @click=${async () => {
                              await this.load(this.page?.offset ?? 0, true);
                              void this.loadVersions();
                            }}
                          >
                            Refresh title details
                          </button>`
                      : nothing
                  }
                  ${
                    this.versions && this.versions.total > 1
                      ? html`
                          <div
                            class="page-tabs version-tabs"
                            role="tablist"
                            aria-label="Title versions"
                            @keydown=${this.versionKey}
                          >
                            ${this.versions.items.map(
                              (item, index) =>
                                html`<button
                                  ?disabled=${this.detailsLocked}
                                  role="tab"
                                  id=${`version-${index}`}
                                  aria-controls="version-details"
                                  tabindex=${item.id === row?.id ? 0 : -1}
                                  aria-selected=${item.id === row?.id}
                                  @click=${() => {
                                    this.activeVersion = item;
                                    this.requestUpdate();
                                  }}
                                >
                                  Version ${this.versions!.offset + index + 1}
                                </button>`,
                            )}
                          </div>
                          ${this.versions.total > 50 ? html`<div class="actions"><button ?disabled=${!this.versions.offset || this.versionsLoading || this.detailsLocked} @click=${() => this.loadVersions(Math.max(0, this.versions!.offset - 50))}>Previous versions</button><button ?disabled=${!this.versions.has_more || this.versionsLoading || this.detailsLocked} @click=${() => this.loadVersions(this.versions!.offset + 50)}>Next versions</button></div>` : nothing}
                        `
                      : nothing
                  }
                </div>
                ${
                  row
                    ? html`<div
                        class="playback-layout movie-body"
                        id="version-details"
                        role=${(this.versions?.total ?? 1) > 1 ? "tabpanel" : "region"}
                        aria-label=${(this.versions?.total ?? 1) === 1 ? "Version details" : nothing}
                        aria-labelledby=${(this.versions?.total ?? 1) > 1 ? `version-${this.versions?.items.findIndex((item) => item.id === row.id) ?? 0}` : nothing}
                      >
                        <div class="movie-aside">
                          <div class="cover movie-poster">
                            ${this.cover(row)}
                          </div>
                          ${multiple ? html`<div class="detail-badges version-format-badges">${renderFormatBadges(row, false, (value) => this.fromDetails("format", value), locked)}</div>` : nothing}
                          <details class="movie-record-details">
                            <summary>Library details</summary>
                            <p class="muted">
                              ${!unified && this.advanced && admin && row.purchased_on ? html`Purchased ${this.date(row.purchased_on)}<br />` : nothing}First
                              detected ${this.date(row.first_seen)}.
                            </p>
                            ${!unified ? this.renderMoviePurchases() : nothing}
                          </details>
                          ${unified ? this.renderMovieJournal(group.id) : nothing}
                          ${unified ? this.renderMoviePurchases() : nothing}
                        </div>
                        <div class="movie-description">
                          <h3>Synopsis</h3>
                          <p class="movie-synopsis">
                            ${row.synopsis || "No synopsis available."}
                          </p>
                          <hr />
                          <dl class="movie-credits">
                            ${[
                              ["Directors", row.directors, "query"],
                              [
                                "Cast",
                                row.actors.slice(0, this.castLimit),
                                "query",
                              ],
                              ["Genres", row.genres, "genre"],
                              [
                                "Collections",
                                row.collections.filter(
                                  (name) => !statusCollection(name),
                                ),
                                "collection",
                              ],
                            ].map(([label, values, key]) =>
                              (values as string[]).length
                                ? html`<div>
                                    <dt>${label}</dt>
                                    <dd>
                                      ${(values as string[]).map((value, index, all) => html`<span class="credit-name">${this.detailLink(key as string, value, (label === "Collections" ? collectionLabel(value) : value) + (index < all.length - 1 ? "," : ""))}</span>${index < all.length - 1 ? " " : ""}`)}
                                    </dd>
                                  </div>`
                                : nothing,
                            )}
                          </dl>
                          ${metadataDetails(row, (name, label) => this.detailLink("query", name, label), this.castLimit)}
                          ${
                            !unified && !this.dialogOnly
                              ? this.renderMovieJournal(group.id)
                              : nothing
                          }
                        </div>
                      </div>`
                    : nothing
                }
              `
            : nothing
        }
      </dialog>
      ${
        this.purchaseManagerOpen &&
        row &&
        this.advanced &&
        this.scope?.permissions.edit
          ? html`<kaleidescape-group-purchase-edit
              .client=${this.client}
              .scope=${this.scope}
              .titleId=${row.id}
              @purchase-cancel=${() => {
                this.purchaseManagerOpen = false;
                this.repairLock(false);
                this.requestUpdate();
              }}
              @purchase-busy=${(event: CustomEvent<boolean>) => {
                this.purchaseRepairBusy = event.detail;
              }}
              @purchase-complete=${() => void this.refreshPurchaseDetails()}
              @access-denied=${() => this.fail(new ApiError("unauthorized"))}
            ></kaleidescape-group-purchase-edit>`
          : nothing
      }`;
  }
  async focusNavigation() {
    const toolbar = this.renderRoot.querySelector<LibraryToolbar>(
      "kaleidescape-library-toolbar",
    );
    await toolbar?.updateComplete;
    if (toolbar?.isConnected)
      toolbar
        .querySelector<HTMLButtonElement>("#app-menu-button")
        ?.focus({ preventScroll: true });
  }
  private toolbarActions = {
    view: (mode: "covers" | "list") => void this.setMode(mode),
    search: (query: string, immediate: boolean) =>
      this.updateSearch(query, immediate),
    sort: (key: string) => this.sort(key),
    filters: () => this.openFilters(),
    options: () => void this.openDialog("library-options"),
    status: () => void this.openDialog("library-status"),
    refresh: () => this.refreshCached(),
    sync: () => void this.sync(),
  };
  private renderToolbar(activeFilters: number) {
    return html`<kaleidescape-library-toolbar
      .scope=${this.scope}
      .advanced=${this.advanced}
      .sidebarAvailable=${this.sidebarAvailable}
      .navigationLocked=${this.navigationLocked || this.detailsLocked || this.checkingCollection}
      .actions=${this.toolbarActions}
      .view=${this.mode}
      .ready=${this.preferencesReady}
      .loading=${this.loading}
      .syncBusy=${this.requesting || (!!this.info?.phase && this.info.phase !== "idle")}
      .activeFilters=${activeFilters}
      .query=${live(String(this.filters.query ?? ""))}
      .appliedQuery=${String(this.applied.query ?? "")}
      .sort=${String(this.applied.sort)}
      .descending=${!!this.applied.descending}
    ></kaleidescape-library-toolbar>`;
  }
  private activeCriteria(): ActiveCriterion[] {
    const criteria: ActiveCriterion[] = [];
    for (const [key, category] of [
      ...FILTERS,
      ["status", "Status"],
      ["system_filters", "System"],
    ]) {
      const values = this.applied[key];
      if (!Array.isArray(values)) continue;
      for (const value of values) {
        const label =
          key === "system_filters"
            ? (SYSTEM_FILTERS.find(([id]) => id === value)?.[1] ?? value)
            : key === "status"
              ? statusFilterLabel(value, this.movieStatusLabels)
              : value;
        criteria.push({ key, value, label: `${category}: ${label}` });
      }
    }
    for (const [key, label] of [
      ["recently_added", "Recently added"],
      ["missing_metadata_artwork", "Missing metadata or artwork"],
      ["missing_purchase_information", "Missing purchase information"],
    ]) {
      if (this.applied[key]) criteria.push({ key, value: "", label });
    }
    return criteria;
  }
  private renderCriteria(criteria: ActiveCriterion[]) {
    const query = String(this.applied.query ?? "");
    if (!query && !criteria.length) return nothing;
    return html`<div
      class="library-criteria"
      role="group"
      aria-label="Active search and filters"
    >
      ${
        query
          ? html`<button
              aria-label=${`Remove search: ${query}`}
              title=${query}
              @click=${() => this.updateSearch("", true)}
            >
              <span>${query}</span>${actionIcon("clear")}
            </button>`
          : nothing
      }
      ${criteria.map(
        ({ key, value, label }) =>
          html`<button
            aria-label=${`Remove ${label}`}
            title=${label}
            @click=${() => {
              const current = this.applied[key];
              this.applied = {
                ...this.applied,
                [key]: Array.isArray(current)
                  ? current.filter((item) => item !== value)
                  : false,
              };
              void this.load();
            }}
          >
            <span>${label}</span>${actionIcon("clear")}
          </button>`,
      )}
      <button
        class="clear-criteria"
        aria-label="Clear search and filters"
        @click=${this.clearFilters}
      >
        Clear all
      </button>
    </div>`;
  }
  private renderStatusDialog(activeFilters: number) {
    return html`<dialog
      id="library-status"
      class="database-dialog library-status"
      aria-labelledby="library-status-title"
      @click=${dismissBackdrop}
    >
      <div class="card-head">
        <h2 id="library-status-title">Library status</h2>
        ${closeButton(() => this.closeDialog("library-status"))}
      </div>
      ${this.renderCounts(activeFilters)} ${this.renderDiagnostics()}
    </dialog>`;
  }
  private renderCardToolbar(activeFilters: number) {
    return html`<div
      class=${`library-toolbar${this.dashboard?.search_position === "bottom" ? " toolbar-bottom" : ""}`}
      ?hidden=${!!this.dashboard && this.dashboard.search_position === "off" && !this.dashboard.show_filters && !this.dashboard.show_sort}
    >
      <div
        class="mobile-library-tools"
        role="toolbar"
        aria-label="Library shortcuts"
      >
        <button
          type="button"
          aria-label="Library filters"
          title="Filters"
          aria-haspopup="dialog"
          aria-controls="filter-dialog"
          class=${activeFilters ? "active-shortcut" : ""}
          ?hidden=${this.dashboard?.show_filters === false}
          @click=${this.openFilters}
        >
          ${actionIcon("filter")}
        </button>
        <button
          type="button"
          aria-label="Clear search and filters"
          title="Clear search and filters"
          ?hidden=${!String(this.applied.query ?? "").trim() && !activeFilters}
          ?disabled=${this.loading}
          @click=${this.clearFilters}
        >
          ${actionIcon("clear")}
        </button>
        <button
          type="button"
          aria-label=${this.applied.sort === "random" ? "Randomize Library" : this.applied.descending ? "Sort ascending" : "Sort descending"}
          title=${this.applied.sort === "random" ? "Randomize" : this.applied.descending ? "Sort ascending" : "Sort descending"}
          ?hidden=${this.dashboard?.show_sort === false}
          @click=${() => this.sort(String(this.applied.sort))}
        >
          ${actionIcon(this.applied.sort === "random" ? "shuffle" : this.applied.descending ? "descending" : "ascending")}
        </button>
      </div>
      <form
        class="desktop-library-search"
        ?hidden=${this.dashboard?.search_position === "off"}
        @submit=${(event: Event) => {
          event.preventDefault();
          this.applySearch();
        }}
      >
        <label
          >Search titles, actors or directors<input
            name="library_query"
            type="search"
            maxlength="500"
            .value=${live(String(this.filters.query ?? ""))}
            @input=${(event: Event) => this.updateSearch((event.target as HTMLInputElement).value, false)}
        /></label>
        <button type="submit" ?disabled=${this.loading}>Search</button>
      </form>
      <div class="library-tools">
        <button
          ?hidden=${this.dashboard?.show_filters === false}
          @click=${this.openFilters}
        >
          Filters${activeFilters ? ` (${activeFilters})` : ""}
        </button>
        <button
          ?hidden=${this.dashboard?.show_filters === false}
          ?disabled=${this.loading}
          @click=${this.clearFilters}
        >
          Clear Filter
        </button>
        <label ?hidden=${this.dashboard?.show_sort === false}
          >${this.applied.query ? "Sort after search" : "Sort by"}<select
            name="library_sort"
            .value=${String(this.applied.sort)}
            @change=${(event: Event) => this.sort((event.target as HTMLSelectElement).value)}
          >
            ${SORTS.map(([key, label]) => html`<option value=${key}>${label}</option>`)}
          </select></label
        >
        <button
          ?hidden=${this.dashboard?.show_sort === false}
          @click=${() => this.sort(String(this.applied.sort))}
        >
          ${this.applied.sort === "random" ? "Randomize" : this.applied.descending ? "Descending ↓" : "Ascending ↑"}
        </button>
      </div>
    </div>`;
  }
  private renderCardSearch() {
    return html`<form
      class="mobile-library-search"
      role="search"
      ?hidden=${this.dashboard?.search_position === "off"}
      @submit=${(event: Event) => {
        event.preventDefault();
        this.applySearch();
      }}
    >
      <input
        type="search"
        aria-label="Search Library"
        placeholder="Search titles, actors or directors"
        maxlength="500"
        .value=${live(String(this.filters.query ?? ""))}
        @input=${(event: Event) => this.updateSearch((event.target as HTMLInputElement).value, false)}
      />
      <button
        type="submit"
        aria-label="Search Library"
        ?disabled=${this.loading}
      >
        ${actionIcon("search")}
      </button>
    </form>`;
  }
  private renderCounts(activeFilters: number) {
    return html`<span class="footer-desktop-summary">
      ${String(this.applied.query ?? "").trim() || activeFilters ? html`<strong class="match-count">Matches ${this.page?.total ?? 0}</strong> · ` : nothing}
      ${this.applied.query ? html`Relevance order · ` : nothing}
      ${`Total ${this.info?.group_count ?? 0}`} ·
      ${movieStatusLabel("unwatched", this.movieStatusLabels)}
      ${this.info?.status_counts?.unwatched ?? 0} ·
      ${movieStatusLabel("watched", this.movieStatusLabels)}
      ${this.info?.status_counts?.watched ?? 0} ·
      ${movieStatusLabel("in_progress", this.movieStatusLabels)}
      ${this.info?.status_counts?.in_progress ?? 0}
    </span>`;
  }
  private renderDiagnostics() {
    const admin = this.showManagement;
    return html`${admin && this.info ? html`<span class="footer-admin">${counted(this.info.collection_count, "collection")}${this.info.artwork_enabled ? ` · Artwork ${((this.info.artwork_bytes ?? 0) / 1048576).toFixed(1)} MiB` : ""}${this.display.show_library_cost ? ` · Library cost ${this.purchaseAmount("library_cost")}` : ""} · Synced ${this.date(this.info.last_synced_at)}</span>` : nothing}
    ${admin && this.info?.metadata ? html`<span class="scraper-status footer-admin">${this.scraperSummary()}</span>` : nothing}
    ${admin && (this.info?.collection_jobs ?? []).some((job) => ["queued", "working", "syncing"].includes(job.status)) ? html`<span class="collection-queue-status">Collection changes: ${this.info?.collection_jobs?.filter((job) => job.status === "queued").length ?? 0} queued · ${this.info?.collection_jobs?.filter((job) => ["working", "syncing"].includes(job.status)).length ?? 0} in progress</span>` : nothing}`;
  }
  private renderMovies() {
    const pageItems = this.page?.items ?? [];
    const coverItems =
      this.mode === "covers" &&
      !this.dashboard &&
      this.page?.has_more &&
      pageItems.length >= this.coverColumns
        ? pageItems.slice(
            0,
            pageItems.length - (pageItems.length % this.coverColumns),
          )
        : pageItems;
    return this.mode === "covers"
      ? html`<div
          class="cover-grid"
          style=${`--cover-size: ${this.coverSize}px; --cover-columns: ${this.coverColumns}`}
        >
          ${coverItems.map(
            (item) =>
              html`<button
                ?disabled=${this.cachedUnverified}
                class=${`cover-tile${this.display.show_titles ? " has-title" : ""}${this.display.show_rating && item.rating ? " has-rating" : ""}`}
                aria-label=${`Details for ${item.title}${item.year ? ` (${item.year})` : ""}${this.warningMessage(item) ? `; ${this.warningMessage(item)}` : ""}`}
                aria-describedby=${this.previewItem?.id === item.id && this.previewAnchor ? "library-movie-preview" : nothing}
                @pointerenter=${(event: PointerEvent) => {
                  if (event.pointerType === "touch") return;
                  const anchor = event.currentTarget as HTMLElement;
                  if (this.previewAnchor && this.previewAnchor !== anchor)
                    this.closePreview();
                  this.previewHovered = true;
                  if (
                    this.pendingPreviewAnchor === anchor &&
                    this.previewFocused
                  )
                    return;
                  if (this.previewAnchor !== anchor)
                    this.previewFocused = false;
                  this.startPreview(item, anchor, true);
                }}
                @pointerleave=${(event: PointerEvent) => {
                  if (this.pendingPreviewAnchor === event.currentTarget) {
                    this.previewHovered = false;
                    if (!this.previewFocused) {
                      this.previewGate.cancel();
                      this.pendingPreviewAnchor = undefined;
                    }
                  }
                  if (this.previewAnchor !== event.currentTarget) return;
                  this.previewHovered = false;
                  if (this.previewPointerAnchor === event.currentTarget)
                    this.previewFocused = false;
                  this.closePreviewWhenIdle();
                }}
                @pointerdown=${(event: PointerEvent) => {
                  this.previewGate.cancel();
                  this.pendingPreviewAnchor = undefined;
                  this.previewPointerAnchor =
                    event.currentTarget as HTMLElement;
                }}
                @focus=${(event: FocusEvent) => {
                  if (this.previewPointerAnchor === event.currentTarget) return;
                  this.previewFocused = true;
                  this.startPreview(
                    item,
                    event.currentTarget as HTMLElement,
                    false,
                  );
                }}
                @blur=${(event: FocusEvent) => {
                  if (this.pendingPreviewAnchor === event.currentTarget) {
                    this.previewFocused = false;
                    if (!this.previewHovered) {
                      this.previewGate.cancel();
                      this.pendingPreviewAnchor = undefined;
                    }
                  }
                  if (this.previewAnchor !== event.currentTarget) return;
                  this.previewFocused = false;
                  this.closePreviewWhenIdle();
                }}
                @click=${() => this.select(item)}
              >
                <div class="cover-image">${this.cover(item)}</div>
                ${this.display.show_badges || this.pendingCollection(item) ? html`<div class=${`cover-flags${this.pendingCollection(item) ? " collection-pending" : ""}`}>${this.display.show_badges ? renderStatusBadges(item, true, ["unwatched"], this.movieStatusLabels, this.libraryBadgeStyle) : nothing}${this.pendingCollectionBadge(item)}</div>` : nothing}
                ${this.display.show_format || this.display.show_audio_format ? html`<div class="cover-formats">${renderFormatBadges(item, true, undefined, false, { video: this.display.show_format, audio: this.display.show_audio_format })}</div>` : nothing}
                ${this.display.show_rating ? html`<div class="cover-rating">${renderRatingBadge(item.rating)}</div>` : nothing}
                ${this.conflictIcon(item)}
                ${this.display.show_titles ? html`<span class="cover-caption">${item.title}${item.year ? ` (${item.year})` : ""}</span>` : nothing}
              </button>`,
          )}
        </div>`
      : html`<div class="table-wrap" @scroll=${this.previewScroll}>
          <table
            class="library-table"
            style=${`--library-width: ${this.widths.reduce((a, b) => a + b, 0)}px`}
          >
            <colgroup>
              ${this.widths.map((width) => html`<col style=${`width: ${width}px`} />`)}
            </colgroup>
            <thead>
              <tr>
                ${SORTS.filter(([key]) => key !== "random").map(
                  ([key, label], index) =>
                    html`<th
                      aria-sort=${!this.applied.query && this.applied.sort === key ? (this.applied.descending ? "descending" : "ascending") : "none"}
                    >
                      <button
                        class="sort-heading"
                        @click=${() => this.sort(key)}
                      >
                        <span>${label}</span
                        ><span class="sort-icon" aria-hidden="true"
                          >${!this.applied.query && this.applied.sort === key ? (this.applied.descending ? "↓" : "↑") : "↕"}</span
                        >
                      </button>
                      <span
                        class="column-resize"
                        role="separator"
                        aria-label=${`Resize ${label} column`}
                        aria-orientation="vertical"
                        aria-valuemin="80"
                        aria-valuemax="800"
                        aria-valuenow=${this.widths[index]}
                        tabindex="0"
                        title="Drag or use Left/Right to resize; Home resets"
                        @keydown=${(event: KeyboardEvent) => this.resizeColumn(event, index)}
                        @pointerdown=${(event: PointerEvent) => {
                          event.preventDefault();
                          this.resize = {
                            index,
                            start: event.clientX,
                            width: this.widths[index],
                          };
                          (
                            event.currentTarget as HTMLElement
                          ).setPointerCapture(event.pointerId);
                        }}
                        @pointermove=${(event: PointerEvent) => {
                          if (this.resize?.index !== index) return;
                          this.widths[index] = Math.max(
                            80,
                            Math.min(
                              800,
                              this.resize.width +
                                event.clientX -
                                this.resize.start,
                            ),
                          );
                          this.requestUpdate();
                        }}
                        @pointerup=${this.finishColumnResize}
                        @pointercancel=${this.finishColumnResize}
                        @lostpointercapture=${this.finishColumnResize}
                      ></span>
                    </th>`,
                )}
              </tr>
            </thead>
            <tbody>
              ${(this.page?.items ?? []).map(
                (item) =>
                  html`<tr
                    @pointerenter=${(event: PointerEvent) => {
                      if (
                        event.pointerType !== "mouse" ||
                        !window.matchMedia("(hover: hover) and (pointer: fine)")
                          .matches
                      )
                        return;
                      const row = event.currentTarget as HTMLElement;
                      if (this.previewItem || this.pendingPreviewAnchor)
                        this.closePreview();
                      this.previewHovered = true;
                      this.startPreview(
                        item,
                        row.querySelector("td") ?? row,
                        true,
                      );
                    }}
                    @pointerleave=${(event: PointerEvent) => {
                      if (
                        event.pointerType === "mouse" &&
                        (this.previewItem || this.pendingPreviewAnchor)
                      )
                        this.closePreview();
                    }}
                    @click=${(event: MouseEvent) => {
                      if (
                        this.cachedUnverified ||
                        (event.target as Element).closest(
                          "button, a, input, select",
                        )
                      )
                        return;
                      this.select(item);
                    }}
                  >
                    <td>
                      <button
                        class="link"
                        ?disabled=${this.cachedUnverified}
                        @click=${() => this.select(item)}
                      >
                        ${item.title}
                      </button>
                      ${this.conflictIcon(item)}
                      <div
                        class=${`library-summary-line${this.pendingCollection(item) ? " collection-pending" : ""}`}
                        title=${this.format(item)}
                      >
                        ${this.display.show_badges ? renderStatusBadges(item, false, [], this.movieStatusLabels, this.libraryBadgeStyle) : nothing}
                        ${this.pendingCollectionBadge(item)}
                        ${this.display.show_format || this.display.show_audio_format ? renderFormatBadges(item, false, undefined, false, { video: this.display.show_format, audio: this.display.show_audio_format }) : nothing}
                        ${this.display.show_format && !formatBadges(item).length ? html`<small>${this.format(item)}</small>` : nothing}
                        ${(item.version_count ?? 1) > 1 ? html`<small>${counted(item.version_count!, "version")}</small>` : nothing}
                      </div>
                    </td>
                    <td title=${this.years(item)}>${this.years(item)}</td>
                    <td>
                      <span
                        class="collection-cell"
                        title=${item.collections
                          .filter((name) => !statusCollection(name))
                          .map(collectionLabel)
                          .join(", ")}
                        >${
                          item.collections
                            .filter((name) => !statusCollection(name))
                            .map(collectionLabel)
                            .join(", ") || "—"
                        }</span
                      >
                    </td>
                    <td>${this.runtime(item)}</td>
                    <td>
                      ${(movieStatuses(item).length ? movieStatuses(item) : [item.watched_status === "unknown" ? "unknown" : "none"]).map((status) => movieStatusLabel(status, this.movieStatusLabels)).join(", ")}
                    </td>
                    <td
                      title=${item.purchased_on ? "Imported purchase date" : "First detected by Companion"}
                    >
                      ${this.date(item.purchased_on ?? item.first_seen)}
                    </td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>`;
  }
  private renderBrowser(criteria: ActiveCriterion[]) {
    const activeFilters = criteria.length;
    const step = this.page?.limit ?? this.requestLimit;
    const paging = this.loading || !!this.layoutTimer;
    const admin = this.showManagement;
    return html`${this.dashboard ? nothing : this.renderCriteria(criteria)}
      <div class="library-notifications" aria-label="Library notifications">
        ${this.cachedUnverified ? html`<p role="status">${this.loading ? "Checking cached Library…" : "Cached Library could not be refreshed. Use Refresh cached data to retry."}</p>` : nothing}
        ${
          this.preferenceError
            ? html`<div
                class="warning library-notification notification-error"
                role="alert"
              >
                Library preferences could not be saved: ${this.preferenceError}
                <button
                  @click=${() => {
                    this.preferences?.retry();
                  }}
                >
                  Retry saving preferences
                </button>
              </div>`
            : nothing
        }
        ${
          admin &&
          this.info?.error &&
          !this.dismissedLibraryErrors.has(this.info.error)
            ? html`<div
                class="warning library-notification notification-error"
                role="status"
              >
                ${errorMessage(new ApiError(this.info.error))}<button
                  class="notification-close"
                  aria-label="Dismiss Library warning"
                  @click=${() => {
                    this.dismissedLibraryErrors.add(this.info!.error!);
                    this.requestUpdate();
                  }}
                >
                  ${actionIcon("clear")}
                </button>
              </div>`
            : nothing
        }
        ${
          this.error
            ? html`<div
                class="error library-notification notification-error"
                role="alert"
              >
                ${this.error}
                <div class="actions notification-actions">
                  <button @click=${() => this.load()}>Refresh results</button>
                </div>
                <button
                  class="notification-close"
                  aria-label="Dismiss error"
                  @click=${() => {
                    this.error = "";
                    this.requestUpdate();
                  }}
                >
                  ${actionIcon("clear")}
                </button>
              </div>`
            : nothing
        }
        ${
          this.notice
            ? html`<div
                class=${`notice library-notification notification-${this.noticeSeverity}`}
                role="status"
              >
                ${this.notice}<button
                  class="notification-close"
                  aria-label="Dismiss notice"
                  @click=${() => {
                    this.notice = "";
                    this.requestUpdate();
                  }}
                >
                  ${actionIcon("clear")}
                </button>
              </div>`
            : nothing
        }
        ${
          admin && this.collectionToast
            ? html`<div
                class=${`collection-toast library-notification notification-${this.collectionToastSeverity}`}
                role="status"
              >
                ${this.collectionToast}<button
                  class="notification-close"
                  aria-label="Dismiss collection notification"
                  @click=${() => {
                    this.collectionToast = "";
                    this.requestUpdate();
                  }}
                >
                  ${actionIcon("clear")}
                </button>
              </div>`
            : nothing
        }
        ${
          admin
            ? (this.info?.collection_jobs ?? [])
                .filter(
                  (job) =>
                    ["failed", "interrupted"].includes(job.status) &&
                    job.error !== "acknowledged",
                )
                .slice(0, 3)
                .map(
                  (job) =>
                    html`<div
                      class=${`warning library-notification notification-${job.status === "failed" ? "error" : "warning"}`}
                      role="status"
                    >
                      ${job.title}:
                      ${job.error === "scan_unconfirmed" ? "The device change was verified, but the Library scan did not confirm it. Inspect the device and run Sync now." : job.error === "library_timeout" ? "The server took too long to respond. Check the Home Assistant logs and inspect the server before trying again." : `The collection change did not complete (${job.error ?? job.status}). Refresh and inspect before trying again.`}
                      <button
                        class="notification-close"
                        aria-label="Dismiss collection failure"
                        @click=${() => this.dismissCollectionJob(job.request_id)}
                      >
                        ${actionIcon("clear")}
                      </button>
                    </div>`,
                )
            : nothing
        }
        ${
          admin
            ? (this.info?.pending_adds ?? [])
                .filter((item) => !this.dismissedPending.has(item.request_id))
                .map(
                  (item) =>
                    html`<div
                      class="warning library-notification notification-warning"
                      role="status"
                    >
                      Unconfirmed collection change:
                      <strong>${item.title}</strong> → ${item.collection}.
                      Checking never sends another change.
                      <button
                        class="notification-close"
                        aria-label="Dismiss unconfirmed change notice"
                        @click=${() => {
                          this.dismissedPending.add(item.request_id);
                          this.requestUpdate();
                        }}
                      >
                        ${actionIcon("clear")}
                      </button>
                      <div class="actions">
                        <button
                          ?disabled=${this.checkingCollection}
                          @click=${() => this.checkCollection(item.request_id)}
                        >
                          Check membership</button
                        ><button
                          ?disabled=${this.checkingCollection}
                          @click=${() => this.checkCollection(item.request_id, true)}
                        >
                          Acknowledge unconfirmed change
                        </button>
                      </div>
                    </div>`,
                )
            : nothing
        }
      </div>
      ${admin && this.info?.phase && this.info.phase !== "idle" ? html`<p role="status">Syncing… ${this.info.processed ?? 0}/${this.info.total ?? "?"}</p>` : nothing}
      <section
        class=${this.dashboard ? "card library-results" : "library-results"}
        aria-label="Library results"
        aria-busy=${this.loading}
        @scroll=${this.previewScroll}
        tabindex=${this.dashboard ? nothing : "0"}
      >
        ${this.dashboard ? this.renderCardToolbar(activeFilters) : nothing}
        ${guard(
          [
            this.page,
            this.mode,
            this.coverColumns,
            this.coverSize,
            this.display,
            this.dashboard,
            this.cachedUnverified,
            this.client,
            this.scope,
            this.showManagement,
            this.coverQueue ?? this.covers,
            this.info?.collection_jobs,
            this.movieStatusLabels,
            this.libraryBadgeStyle,
            this.mode === "covers" ? this.previewAnchor : undefined,
            this.mode === "covers" ? this.previewItem : undefined,
            this.applied.query,
            this.applied.sort,
            this.applied.descending,
            ...this.widths,
          ],
          () => this.renderMovies(),
        )}
        ${
          !this.page?.items.length
            ? html`<div class="empty" role="status">
                ${
                  this.loading
                    ? "Loading library…"
                    : this.error
                      ? "Library results unavailable."
                      : this.applied.query || activeFilters
                        ? html`<strong>No movies match.</strong>
                            ${this.applied.query ? html`<button @click=${() => this.updateSearch("", true)}>Clear search</button>` : nothing}
                            ${activeFilters ? html`<button @click=${this.clearFilters}>Clear search and filters</button>` : nothing}`
                        : "No cached titles yet."
                }
              </div>`
            : nothing
        }
      </section>
      <footer
        class=${`library-footer${this.dashboard && this.dashboard.search_position !== "off" ? " has-mobile-search" : ""}`}
        aria-label="Library status and navigation"
        ?hidden=${this.dashboard?.show_stats === false && !this.page?.offset && !this.page?.has_more}
      >
        <div
          class="footer-summary"
          role="status"
          ?hidden=${this.dashboard?.show_stats === false}
        >
          ${this.loading && !this.dashboard && this.page ? html`<span class="results-pending">Updating…</span>` : nothing}
          ${this.renderCounts(activeFilters)}
          <span class="footer-mobile-summary"
            >${String(this.applied.query ?? "").trim() || activeFilters ? `Matches ${this.page?.total ?? 0}` : `Total ${this.info?.group_count ?? 0}`}</span
          >
          ${
            this.dashboard
              ? this.renderDiagnostics()
              : admin && this.info
                ? html`
                    <span class="footer-sync"
                      >${this.info.last_synced_at ? `Synced ${this.date(this.info.last_synced_at)}` : "Not yet synced"}</span
                    >
                    ${this.display.show_library_cost ? html`<span class="footer-cost">Library cost ${this.purchaseAmount("library_cost")}</span>` : nothing}
                  `
                : nothing
          }
        </div>
        <div
          class="footer-actions actions"
          ?hidden=${!!this.dashboard && (!this.page || (!this.page.offset && !this.page.has_more))}
        >
          ${
            this.page && (this.page.offset > 0 || this.page.has_more)
              ? html` <button
                    aria-label="First page"
                    ?disabled=${paging || !this.page.offset}
                    @click=${() => this.load()}
                  >
                    <span class="paging-label">First</span
                    ><span class="paging-icon">${actionIcon("first")}</span>
                  </button>
                  <button
                    aria-label="Previous page"
                    ?disabled=${paging || !this.page.offset}
                    @click=${() => this.load(Math.max(0, (this.page?.offset ?? 0) - step))}
                  >
                    <span class="paging-label">Previous</span
                    ><span class="paging-icon">${actionIcon("previous")}</span>
                  </button>
                  <button
                    aria-label="Next page"
                    ?disabled=${paging || !this.page.has_more}
                    @click=${() => this.load((this.page?.offset ?? 0) + step)}
                  >
                    <span class="paging-label">Next</span
                    ><span class="paging-icon">${actionIcon("next")}</span>
                  </button>`
              : nothing
          }
        </div>
      </footer>
      ${this.dashboard ? this.renderCardSearch() : nothing}
      ${this.renderPreview()} ${this.renderOptionsDialog()}
      ${this.renderFilterDialog()} ${this.renderTitleDialog()}
      ${this.dashboard ? nothing : this.renderStatusDialog(activeFilters)}`;
  }
  protected render() {
    if (this.dialogOnly)
      return html`${this.error ? html`<p role="alert" class="error">${this.error}</p>` : nothing}${this.renderTitleDialog()}`;
    const criteria = this.activeCriteria();
    const activeFilters = criteria.length;
    return html`<section
      class=${this.dashboard ? "library-page" : "library-page fullscreen-library"}
      @access-denied=${(event: Event) => {
        event.stopPropagation();
        this.fail(new ApiError("unauthorized"));
      }}
    >
      ${this.dashboard ? nothing : this.renderToolbar(activeFilters)}
      ${
        !this.preferencesReady
          ? html`<div class="library-initial-state">
              <p role="status">
                ${this.error || "Loading Library preferences…"}
              </p>
              ${this.error ? html`<button @click=${this.initializePreferences}>Retry Library</button>` : nothing}
            </div>`
          : this.renderBrowser(criteria)
      }
    </section>`;
  }
}
if (!customElements.get("kaleidescape-library"))
  customElements.define("kaleidescape-library", KaleidescapeLibrary);
