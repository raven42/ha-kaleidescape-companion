import { focusPageNavigation } from "./app-navigation";
import { CoverSession } from "../library/cover";
import "./journal-shortcuts";
import "../cards/cards";
import "./journal-calendar";
import { responsiveViewport } from "./viewport";
import "./viewing-library";
import type { ViewingLibrary } from "./viewing-library";
/** Admin journal management, shared by the HA panel and isolated Vite preview. */
import { counted } from "../core/text";
import type { JournalCalendar } from "./journal-calendar";
import type { CalendarStatus } from "./journal-view";
import {
  calendarNotice,
  defaultCalendarTotals,
  journalTotals,
  mobileJournalSearch,
} from "./journal-view";
import { LitElement, html, nothing } from "lit";
import { html as staticHtml, literal } from "lit/static-html.js";
import { actionIcon } from "./action-icons";
import type { PropertyValues } from "lit";
import { ApiError, JournalClient, errorCode, errorMessage } from "../core/api";
import type {
  Hass,
  JournalInfo,
  JournalPageSize,
  PreparedMutation,
  SessionPage,
  Viewing,
} from "../core/api";
import { changeDraft, draftData, draftFrom, renderDraftFields } from "./editor";
import type { Draft } from "./editor";
import { manualDraft, manualData } from "./manual-viewing";
import type { ManualDraft } from "./manual-viewing";
import type { TitleSelection } from "./library-title-picker";
import { styles } from "./styles";
import { entryLayoutStyles } from "./entry-layout.styles";
import { journalStyles, viewingDetails, viewingListRow } from "./journal-view";
import { closeButton, dismissBackdrop } from "./dialog";
import { landingPage, rememberPage, PAGES } from "./navigation";
import { NavigationScroll } from "./navigation-scroll";
import type { Page } from "./navigation";
import { isLibraryLocation, readLibraryFilters } from "../library/url-filters";
import "./reader";
import "./journal-options";
import type { JournalOptions, JournalOptionsValue } from "./journal-options";
import type { LibraryCriterion } from "../library/criteria";
import "../playback/now-playing";
import "./settings";
import "./database";
import "../library/library";
import type { KaleidescapeSettings } from "./settings";
import type { KaleidescapeDatabase, DatabaseNavigationState } from "./database";
import type { KaleidescapeLibrary } from "../library/library";
import type { ViewingSummary } from "../core/api";
import companionIcon from "./assets/companion-icon.png?inline";
import type { KaleidescapeReader } from "./reader";
import { PreferenceStore } from "./preference-store";
import { viewModeSwitch } from "./view-mode";
import { responsivePreferences } from "./profile-controller";

export class KaleidescapePanel extends LitElement {
  constructor() {
    super();
    responsiveViewport(this, () => this.requestUpdate());
    responsivePreferences(this, () => {
      const reader = this.renderRoot.querySelector<KaleidescapeReader>(
        "kaleidescape-reader",
      );
      if (
        !this.info?.permissions.edit ||
        !this.modeReady ||
        this.loading ||
        this.saving ||
        this.pending ||
        this.settingsBusy ||
        this.maintenanceBusy ||
        this.controlLocked ||
        this.dirty() ||
        this.hasOpenDialog() ||
        this.modePreferences?.unsettled ||
        !(reader?.confirmNavigation() ?? true)
      )
        return false;
      this.modePreferences?.dispose();
      this.modePreferences = undefined;
      this.modeReady = false;
      void this.refresh();
      return true;
    });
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
      `${this.hass?.user?.id ?? "preview"}:${this.info?.entry_id ?? ""}:${this.info?.dataset_id ?? ""}`,
  );
  private haClient?: JournalClient;
  private haConnection?: Hass["connection"];
  private haUser?: string;
  private generation = 0;
  private mutationEpoch = 0;
  private listRequest = 0;
  private detailRequest = 0;
  private info: JournalInfo | null = null;
  private rows: ViewingSummary[] = [];
  private selected: Viewing | null = null;
  private linkedViewingId?: string;
  private editMovieId: string | null = null;
  private editTitleTouched = false;
  private draft: Draft | null = null;
  private initial: Draft | null = null;
  private manual: ManualDraft | null = null;
  private manualInitial = "";
  private sort = "completed_at";
  private descending = true;
  private fuzzySearch = true;
  private journalView: "list" | "calendar" = "list";
  private calendarSize = 180;
  private calendarFit = false;
  private calendarHoverPreview = false;
  private pageSize: JournalPageSize = 25;
  private calendarTotals = { ...defaultCalendarTotals };
  private calendarStatus?: CalendarStatus;
  private journalMovie?: { id: string; title: string };
  private libraryTitleId?: string;
  private libraryCriterion?: LibraryCriterion;
  private journalReady = false;
  private sessions: SessionPage | null = null;
  private sessionError = "";
  private query = "";
  private status = "";
  private searchText = "";
  private filterStatus = "";
  private cursor?: string;
  private nextCursor: string | null = null;
  private history: (string | undefined)[] = [];
  private page = 1;
  private loading = false;
  private detailLoading = false;
  private saving = false;
  private pending: PreparedMutation | null = null;
  private confirmDelete = false;
  private error = "";
  private lastError = "";
  private notice = "";
  private playbackPlayer = "";
  private activePage: Page = "journal";
  private databaseNavigation?: DatabaseNavigationState;
  private navigationReady = false;
  private settingsBusy = false;
  private maintenanceBusy = false;
  private advancedView = true;
  private modeReady = false;
  private modePreferences?: PreferenceStore;
  private modeScope = "";
  private modeError = "";
  private controlLocked = false;
  private locationChanged = (event: Event) => {
    if (
      event.type === "popstate" &&
      this.navigationReady &&
      this.advancedView &&
      this.info?.permissions.edit
    ) {
      const page = landingPage(
        this.info.ui_defaults?.default_landing_page,
        true,
        !!this.info.library_enabled,
      );
      if (page !== this.activePage) {
        void this.switchPage(page, undefined, true);
        if (this.activePage !== page) rememberPage(this.activePage);
      }
      return;
    }
    if (
      this.navigationReady &&
      this.advancedView &&
      this.info?.permissions.edit &&
      this.info.library_enabled &&
      this.activePage !== "library" &&
      isLibraryLocation() &&
      readLibraryFilters(undefined, true)
    )
      void this.switchPage("library");
  };

  private modeControl(blocked = false) {
    return html`<div class="mode-control" slot="view-mode">
      ${viewModeSwitch(this.advancedView, blocked, () => void this.changeMode())}
      ${this.modeError ? html`<small role="alert">Mode preference did not save. <button @click=${() => this.modePreferences?.retry()}>Retry</button></small>` : nothing}
    </div>`;
  }
  private hasOpenDialog(
    root: ParentNode = this.renderRoot,
    adminOnly = false,
  ): boolean {
    return [...root.querySelectorAll("*")].some(
      (node) =>
        (node instanceof HTMLDialogElement &&
          node.open &&
          (!adminOnly || node.hasAttribute("data-admin-dialog"))) ||
        (node.shadowRoot && this.hasOpenDialog(node.shadowRoot, adminOnly)),
    );
  }
  private async changeMode() {
    if (
      !this.info?.permissions.edit ||
      !this.modeReady ||
      this.loading ||
      this.saving ||
      this.pending ||
      this.maintenanceBusy ||
      this.settingsBusy ||
      this.controlLocked
    )
      return;
    const reader = this.renderRoot.querySelector<KaleidescapeReader>(
      "kaleidescape-reader",
    );
    const advanced = !this.advancedView;
    const fallback =
      !advanced &&
      (["database", "settings"].includes(this.activePage) ||
        this.hasOpenDialog(this.renderRoot, true));
    if (
      this.advancedView
        ? !this.discard()
        : !(reader?.confirmNavigation() ?? true)
    )
      return;
    this.generation++;
    this.listRequest++;
    this.detailRequest++;
    this.closeEditor();
    this.rows = [];
    this.selected = this.sessions = null;
    this.cursor = undefined;
    this.history = [];
    this.nextCursor = null;
    this.page = 1;
    this.journalReady = false;
    this.error = this.notice = "";
    if (fallback)
      this.activePage = landingPage(
        this.info.ui_defaults?.default_landing_page,
        false,
        !!this.info.library_enabled,
        false,
      );
    rememberPage(this.activePage);
    this.advancedView = advanced;
    this.modePreferences?.set({ advanced_view: advanced });
    this.requestUpdate();
    if (advanced) await this.loadList();
    await this.updateComplete;
    this.renderRoot
      .querySelector<HTMLButtonElement>(".view-mode-switch")
      ?.focus();
  }

  protected willUpdate(changed: PropertyValues) {
    if (!changed.has("hass") && !changed.has("client")) return;
    if (this.hass) {
      if (!this.hass.user?.is_admin || !this.hass.connection.connected) {
        this.bind(null);
        return;
      }
      if (
        this.haConnection !== this.hass.connection ||
        this.haUser !== this.hass.user.id
      ) {
        this.haConnection = this.hass.connection;
        this.haUser = this.hass.user.id;
        this.haClient = new JournalClient({
          callWS: (message) => this.hass!.callWS(message),
          fetchWithAuth: (path, init) => this.hass!.fetchWithAuth(path, init),
        });
      }
      this.bind(this.haClient!);
    } else {
      this.bind(this.client ?? null);
    }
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
  private clearPrivate() {
    this.coverSession.reset();
    this.modePreferences?.dispose();
    this.modePreferences = undefined;
    this.modeScope = this.modeError = "";
    this.modeReady = this.controlLocked = false;
    this.advancedView = true;
    this.manual = null;
    this.manualInitial = "";
    this.sort = "completed_at";
    this.descending = true;
    this.generation++;
    this.info = null;
    this.rows = [];
    this.selected = null;
    this.editMovieId = null;
    this.editTitleTouched = false;
    this.draft = null;
    this.initial = null;
    this.sessions = null;
    this.pending = null;
    this.history = [];
    this.nextCursor = null;
    this.cursor = undefined;
    this.page = 1;
    this.query = "";
    this.status = "";
    this.searchText = "";
    this.filterStatus = "";
    this.confirmDelete = false;
    this.saving = false;
    this.loading = false;
    this.detailLoading = false;
    this.sessionError = "";
    this.notice = "";
    this.playbackPlayer = "";
    this.activePage = "journal";
    this.databaseNavigation = undefined;
    this.navigationReady = false;
    this.settingsBusy = this.maintenanceBusy = false;
    this.fuzzySearch = true;
    this.journalView = "list";
    this.calendarSize = 180;
    this.calendarFit = false;
    this.calendarHoverPreview = false;
    this.pageSize = 25;
    this.calendarTotals = { ...defaultCalendarTotals };
    this.calendarStatus = undefined;
    this.journalMovie = undefined;
    this.libraryTitleId = undefined;
    this.libraryCriterion = undefined;
    this.journalReady = false;
  }
  private bind(api: JournalClient | null) {
    if (this.api === api) return;
    this.clearPrivate();
    this.api = api;
    this.error = "";
    this.requestUpdate();
    if (api) void this.refresh();
  }
  private fail(error: unknown) {
    if (errorCode(error) === "unauthorized") this.clearPrivate();
    this.lastError = errorCode(error);
    this.error = errorMessage(error);
    this.requestUpdate();
  }
  private dirty() {
    return this.manual
      ? JSON.stringify(this.manual) !== this.manualInitial
      : this.draft &&
          (this.editTitleTouched ||
            JSON.stringify(this.draft) !== JSON.stringify(this.initial));
  }
  private discard() {
    return (
      (!this.dirty() || window.confirm("Discard your unsaved changes?")) &&
      (this.activePage !== "library" ||
        (this.renderRoot
          .querySelector<KaleidescapeLibrary>("kaleidescape-library")
          ?.confirmNavigation() ??
          true)) &&
      (this.activePage !== "database" ||
        (this.renderRoot
          .querySelector<KaleidescapeDatabase>("kaleidescape-database")
          ?.confirmNavigation() ??
          true)) &&
      (this.activePage !== "settings" ||
        (this.renderRoot
          .querySelector<KaleidescapeSettings>("kaleidescape-settings")
          ?.confirmNavigation() ??
          true))
    );
  }
  private async switchPage(
    page: Page,
    target?: {
      movie?: { id: string; title: string };
      libraryTitleId?: string;
      libraryCriterion?: LibraryCriterion;
    },
    fromHistory = false,
  ) {
    if (
      (page === "library" && !this.info?.library_enabled) ||
      (page === this.activePage &&
        !(page === "journal" && this.journalMovie)) ||
      this.loading ||
      this.saving ||
      this.pending ||
      this.maintenanceBusy ||
      this.settingsBusy ||
      this.controlLocked ||
      !this.discard()
    )
      return;
    this.navigationScroll.save(this.activePage);
    if (this.activePage === "database")
      this.databaseNavigation = this.renderRoot
        .querySelector<KaleidescapeDatabase>("kaleidescape-database")
        ?.snapshotNavigation();
    this.closeEditor();
    this.libraryTitleId = target?.libraryTitleId;
    this.libraryCriterion = target?.libraryCriterion;
    if (page === "journal") {
      this.journalMovie = target?.movie;
      if (target?.movie) {
        this.query = this.searchText = "";
        this.status = this.filterStatus = "";
      }
    }
    this.activePage = page;
    if (!fromHistory) rememberPage(page, true);
    this.error = this.notice = "";
    this.requestUpdate();
    void this.updateComplete.then(() => this.navigationScroll.restore(page));
    if (page === "journal") {
      if (target?.movie) {
        this.page = 1;
        this.history = [];
        this.cursor = undefined;
      }
      await this.loadList(this.cursor);
    }
  }
  private pageKey(event: KeyboardEvent) {
    const pages = PAGES.filter(
      (page) => page.id !== "library" || this.info?.library_enabled,
    );
    const current = pages.findIndex((page) => page.id === this.activePage);
    const index =
      event.key === "ArrowRight"
        ? (current + 1) % pages.length
        : event.key === "ArrowLeft"
          ? (current + pages.length - 1) % pages.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? pages.length - 1
              : -1;
    if (index < 0) return;
    event.preventDefault();
    void this.navigateAndFocus(pages[index].id);
  }
  private navigateFromMenu = (event: CustomEvent<Page>) =>
    this.navigateAndFocus(event.detail);
  private async navigateAndFocus(page: Page) {
    await this.switchPage(page);
    if (this.activePage === page)
      await focusPageNavigation(this, page, `page-${page}`);
  }
  private async refresh(waitForReload = false) {
    if (!this.api || this.pending || !this.discard()) return;
    const api = this.api,
      generation = ++this.generation;
    this.info = null;
    this.rows = [];
    this.closeEditor();
    this.loading = true;
    this.error = "";
    this.requestUpdate();
    try {
      let { entries } = await api.info();
      for (
        let attempt = 0;
        waitForReload && !entries.length && attempt < 20;
        attempt++
      ) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (generation !== this.generation) return;
        ({ entries } = await api.info());
      }
      if (generation !== this.generation) return;
      if (!entries.length) throw new ApiError("not_ready");
      if (entries[0].api_version !== 1) throw new ApiError("not_ready");
      this.coverSession.bind(entries[0]);
      this.info = entries[0];
      if (!this.info.permissions.edit) return;
      const modeScope = `${this.info.entry_id}:${this.info.dataset_id}`;
      if (
        !this.modePreferences ||
        !this.modeReady ||
        this.modeScope !== modeScope
      ) {
        this.modeReady = false;
        this.modePreferences?.dispose();
        const preferences = new PreferenceStore(
          api,
          this.info,
          false,
          (error) => {
            if (this.modePreferences !== preferences) return;
            this.modeError = error ? errorMessage(error) : "";
            this.requestUpdate();
          },
          "interface",
        );
        this.modePreferences = preferences;
        this.modeScope = modeScope;
        const values = await preferences.load();
        if (generation !== this.generation) return;
        this.advancedView = values.advanced_view === true;
        this.modeReady = true;
      }
      if (!this.navigationReady) {
        this.activePage = landingPage(
          this.info.ui_defaults?.default_landing_page,
          true,
          !!this.info.library_enabled,
        );
        this.navigationReady = true;
        rememberPage(this.activePage);
      }
      if (this.activePage === "library" && !this.info.library_enabled) {
        this.activePage = "journal";
        rememberPage(this.activePage);
      }
      this.history = [];
      this.cursor = undefined;
      this.page = 1;
      if (this.advancedView) await this.loadList();
    } catch (error) {
      if (generation === this.generation) this.fail(error);
    } finally {
      if (generation === this.generation) {
        this.loading = false;
        this.requestUpdate();
      }
    }
  }
  private async loadList(cursor?: string) {
    if (!this.api || !this.info) return;
    const api = this.api,
      scope = this.info,
      generation = this.generation,
      request = ++this.listRequest;
    this.loading = true;
    this.error = "";
    this.requestUpdate();
    try {
      const result = await api.listSized(
        scope,
        {
          query: this.query,
          status: this.status,
          cursor,
          sort: this.sort,
          descending: this.descending,
          fuzzy: this.fuzzySearch,
          libraryTitleId: this.journalMovie?.id,
          pageSize: this.pageSize,
        },
        () => generation === this.generation && request === this.listRequest,
      );
      if (generation !== this.generation || request !== this.listRequest)
        return;
      this.rows = result.items;
      this.cursor = cursor;
      this.nextCursor = result.next_cursor;
      this.info = { ...this.info!, revision: result.revision };
    } catch (error) {
      if (generation === this.generation && request === this.listRequest) {
        this.rows = [];
        this.nextCursor = null;
        this.fail(error);
      }
    } finally {
      if (generation === this.generation && request === this.listRequest) {
        this.loading = false;
        this.requestUpdate();
      }
    }
  }
  private async selectJournalEntry(id: string) {
    const selection = this.selectRecord(id);
    await this.updateComplete;
    if (window.innerWidth <= 700 && this.detailLoading) {
      const dialog = this.renderRoot.querySelector<HTMLDialogElement>(
        "dialog.journal-detail-dialog",
      );
      if (dialog && !dialog.open) dialog.showModal();
    }
    await selection;
  }
  private async selectRecord(id: string) {
    if (!this.api || !this.info || this.pending || !this.discard()) return;
    this.closeEditor();
    const api = this.api,
      scope = this.info,
      generation = this.generation,
      request = ++this.detailRequest;
    this.detailLoading = true;
    this.error = "";
    this.notice = "";
    this.requestUpdate();
    try {
      const record = await api.get(scope, id);
      if (generation !== this.generation || request !== this.detailRequest)
        return;
      this.selected = record;
      this.draft = this.initial = null;
      this.timingAnchor = undefined;
      this.detailLoading = false;
      this.requestUpdate();
      try {
        const sessions = await api.sessions(scope, id);
        if (generation === this.generation && request === this.detailRequest)
          this.sessions = sessions;
      } catch (error) {
        if (generation === this.generation && request === this.detailRequest) {
          if (errorCode(error) === "unauthorized") this.fail(error);
          else this.sessionError = "Session details could not be loaded.";
        }
      }
    } catch (error) {
      if (generation === this.generation && request === this.detailRequest)
        this.fail(error);
    } finally {
      if (generation === this.generation && request === this.detailRequest) {
        this.detailLoading = false;
        this.requestUpdate();
      }
    }
  }
  private closeEditor() {
    this.timingAnchor = undefined;
    this.renderRoot
      .querySelectorAll<HTMLDialogElement>("dialog")
      .forEach((dialog) => dialog.close());
    this.manual = null;
    this.manualInitial = "";
    this.detailRequest++;
    this.selected = null;
    this.editMovieId = null;
    this.editTitleTouched = false;
    this.draft = null;
    this.initial = null;
    this.sessions = null;
    this.sessionError = "";
    this.confirmDelete = false;
    this.detailLoading = false;
  }
  private newRecord() {
    if (this.pending || !this.discard()) return;
    this.closeEditor();
    this.draft = draftFrom();
    this.initial = { ...this.draft };
    this.manual = manualDraft();
    this.manualInitial = JSON.stringify(this.manual);
    this.error = "";
    this.notice = "";
    this.requestUpdate();
    void this.updateComplete.then(async () => {
      this.renderRoot
        .querySelector<HTMLDialogElement>("#journal-editor")
        ?.showModal();
      const fields = this.renderRoot.querySelector<LitElement>(
        "kaleidescape-manual-viewing",
      );
      await fields?.updateComplete;
      const picker = fields?.shadowRoot?.querySelector<LitElement>(
        "kaleidescape-library-title-picker",
      );
      await picker?.updateComplete;
      picker?.shadowRoot?.querySelector<HTMLInputElement>("input")?.focus();
    });
  }
  private timingAnchor?: Pick<Draft, "started_at" | "ended_at">;
  private input(field: keyof Draft, event: Event) {
    if (!this.draft) return;
    this.draft = changeDraft(
      this.draft,
      field,
      (event.target as HTMLInputElement).value,
      this.timingAnchor ?? this.draft,
    );
    if (Number.isFinite(new Date(this.draft.started_at).getTime()))
      this.timingAnchor = {
        started_at: this.draft.started_at,
        ended_at: this.draft.ended_at,
      };
    else if (field === "ended_at" && this.timingAnchor)
      this.timingAnchor = {
        ...this.timingAnchor,
        ended_at: this.draft.ended_at,
      };
    this.requestUpdate();
  }
  private async save(event: Event) {
    event.preventDefault();
    if (!this.api || !this.info || !this.draft || this.pending || this.saving)
      return;
    const form = event.target as HTMLFormElement;
    if (!form.reportValidity()) return;
    if (!this.manual && this.editTitleTouched && !this.editMovieId) {
      this.error = "Select a Library movie from the suggestions.";
      this.requestUpdate();
      return;
    }
    try {
      const data = this.manual
        ? manualData(this.manual)
        : {
            ...draftData(this.draft, this.selected ? this.initial! : undefined),
            ...(this.editTitleTouched
              ? { library_title_id: this.editMovieId! }
              : {}),
          };
      if (!this.manual) delete (data as { title?: string }).title;
      if (this.selected && !Object.keys(data).length) {
        this.notice = "There are no changes to save.";
        this.requestUpdate();
        return;
      }
      if (
        "ended_at" in data &&
        data.ended_at &&
        data.started_at &&
        data.ended_at < data.started_at
      ) {
        this.error = "The end time must be after the start time.";
        this.requestUpdate();
        return;
      }
      this.pending = this.api.prepare(
        this.info,
        this.selected ? "update" : "create",
        this.selected
          ? {
              viewing_id: this.selected.id,
              expected_revision: this.selected.revision,
              patch: data,
            }
          : { data },
      );
      await this.commit();
    } catch (error) {
      if (errorCode(error) === "request_id_unavailable") this.fail(error);
      else {
        this.error =
          this.manual && error instanceof Error
            ? error.message
            : "Check the dates and numeric fields before saving.";
        this.requestUpdate();
      }
    }
  }
  private async deleteRecord() {
    if (!this.api || !this.info || !this.selected || this.pending) return;
    try {
      this.pending = this.api.prepare(this.info, "delete", {
        viewing_id: this.selected.id,
        expected_revision: this.selected.revision,
      });
      await this.commit();
    } catch (error) {
      this.fail(error);
    }
  }
  private async commit() {
    if (!this.api || !this.pending || this.saving) return;
    const api = this.api,
      pending = this.pending,
      generation = this.generation,
      epoch = this.mutationEpoch;
    this.saving = true;
    this.error = "";
    this.notice = "";
    this.requestUpdate();
    try {
      const result = await api.mutate(pending);
      if (generation !== this.generation || epoch !== this.mutationEpoch)
        return;
      this.pending = null;
      this.closeEditor();
      this.notice = result.viewing.deleted_at
        ? "Entry removed from the journal. Stored history is retained."
        : "Entry saved.";
      if (!result.viewing.deleted_at) {
        this.selected = result.viewing;
        this.manual = null;
      }
      this.page = 1;
      this.history = [];
      await this.loadList();
      // A failed refresh must not turn a confirmed commit into another write.
      try {
        const { entries } = await api.info();
        if (
          generation === this.generation &&
          epoch === this.mutationEpoch &&
          entries[0]?.dataset_id === this.info?.dataset_id
        ) {
          this.coverSession.bind(entries[0]);
          this.info = entries[0];
        }
      } catch (error) {
        if (generation === this.generation && epoch === this.mutationEpoch)
          this.fail(error);
      }
    } catch (error) {
      if (generation !== this.generation || epoch !== this.mutationEpoch)
        return;
      if (
        ["invalid_request", "conflict", "unauthorized"].includes(
          errorCode(error),
        )
      )
        this.pending = null;
      this.fail(error);
    } finally {
      if (generation === this.generation && epoch === this.mutationEpoch) {
        this.saving = false;
        this.requestUpdate();
      }
    }
  }
  private async inspectJournal() {
    if (this.saving || !this.pending) return;
    if (
      !window.confirm(
        "This change may already have committed. Discard its retry and inspect the journal before adding it again?",
      )
    )
      return;
    this.pending = null;
    this.closeEditor();
    this.notice =
      "Retry discarded. Check the journal before recreating the change.";
    await this.refresh();
  }
  private date(value: string | null) {
    if (!value) return "—";
    return new Date(value).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  }
  private bytes(value: number) {
    return `${(value / 1024 / 1024).toFixed(value < 1024 * 1024 ? 2 : 1)} MiB`;
  }
  private async refreshInfo() {
    if (!this.api) return;
    const generation = this.generation;
    try {
      const { entries } = await this.api.info();
      if (
        generation === this.generation &&
        entries[0]?.dataset_id === this.info?.dataset_id
      ) {
        this.coverSession.bind(entries[0]);
        this.info = entries[0];
        this.requestUpdate();
      }
    } catch (error) {
      if (generation === this.generation) this.fail(error);
    }
  }
  private renderEditor() {
    if (this.detailLoading)
      return html`<div class="empty" role="status">Loading entry…</div>`;
    if (!this.draft)
      return html`<div class="empty">
        <strong>Select an entry</strong>
        <p>Review its details, make corrections, or add a manual viewing.</p>
      </div>`;
    return html`<form class="editor" @submit=${this.save}>
      <fieldset ?disabled=${this.saving || !!this.pending}>
        ${
          this.manual
            ? html`<kaleidescape-manual-viewing
                .client=${this.api}
                .scope=${this.info}
                .draft=${this.manual}
                .fuzzySearch=${this.fuzzySearch}
                .disabled=${this.saving || !!this.pending}
                @draft-change=${(event: CustomEvent<ManualDraft>) => {
                  this.manual = event.detail;
                  this.requestUpdate();
                }}
                @access-denied=${() => this.fail(new ApiError("unauthorized"))}
              ></kaleidescape-manual-viewing>`
            : renderDraftFields(
                this.draft,
                (key, event) => this.input(key, event),
                html`<kaleidescape-library-title-picker
                    .client=${this.api}
                    .scope=${this.info}
                    .initialTitle=${this.initial?.title ?? ""}
                    .value=${this.editMovieId ?? ""}
                    .requireRuntime=${false}
                    .fuzzySearch=${this.fuzzySearch}
                    .disabled=${this.saving || !!this.pending || !this.info?.library_enabled}
                    @title-selection=${(event: CustomEvent<TitleSelection>) => {
                      if (!this.draft) return;
                      this.editTitleTouched = true;
                      this.editMovieId = event.detail.movie?.id ?? null;
                      this.draft = { ...this.draft, title: event.detail.query };
                      this.requestUpdate();
                    }}
                    @access-denied=${() => this.fail(new ApiError("unauthorized"))}
                  ></kaleidescape-library-title-picker>
                  <small
                    >Selecting a different movie keeps the recorded times and
                    watched minutes. Adjust those fields separately if
                    needed.</small
                  >
                  ${!this.info?.library_enabled ? html`<small>Enable Library to change the movie. Existing timing and notes can still be corrected.</small>` : nothing}`,
              )
        }
        ${this.selected?.origin === "observed" ? html`<small>Only fields you change are marked as manual corrections. Session evidence is retained.</small>` : nothing}
        <div class="actions dialog-footer">
          ${this.selected && !this.manual ? html`<button type="button" class="danger delete-viewing" @click=${this.openDelete}>Delete entry</button>` : nothing}
          <button type="submit" class="primary">
            ${this.saving ? "Saving…" : this.selected ? "Save changes" : "Add entry"}
          </button>
        </div>
      </fieldset>
    </form>`;
  }
  private async editCalendarViewing(id: string) {
    if (
      !this.info?.permissions.edit ||
      this.activePage !== "journal" ||
      this.journalView !== "calendar" ||
      this.loading ||
      this.saving ||
      this.pending ||
      this.detailLoading
    )
      return;
    const generation = this.generation;
    // Refetch the administrator record: the compact calendar has no edit revision.
    const selection = this.selectRecord(id);
    const request = this.detailRequest;
    await selection;
    if (
      generation === this.generation &&
      request === this.detailRequest &&
      this.selected?.id === id &&
      !this.draft &&
      this.info?.permissions.edit
    )
      this.editRecord();
  }
  private async editLinkedViewing(id: string, source: HTMLElement) {
    if (
      !this.advancedView ||
      !this.info?.permissions.edit ||
      this.loading ||
      this.saving ||
      this.pending ||
      this.detailLoading ||
      this.maintenanceBusy ||
      this.settingsBusy ||
      this.controlLocked
    )
      return;
    const generation = this.generation,
      page = this.activePage;
    const selection = this.selectRecord(id);
    const request = this.detailRequest;
    await selection;
    if (
      source.isConnected &&
      generation === this.generation &&
      request === this.detailRequest &&
      page === this.activePage &&
      this.advancedView &&
      this.info?.permissions.edit &&
      this.selected?.id === id &&
      !this.draft
    )
      this.editRecord();
  }
  private editRecord() {
    if (!this.selected || this.pending || this.saving) return;
    this.draft = draftFrom(this.selected);
    this.timingAnchor = {
      started_at: this.draft.started_at,
      ended_at: this.draft.ended_at,
    };
    this.editMovieId = null;
    this.editTitleTouched = false;
    this.initial = { ...this.draft };
    this.error = this.notice = "";
    this.requestUpdate();
    void this.updateComplete.then(() =>
      this.renderRoot
        .querySelector<HTMLDialogElement>("#journal-editor")
        ?.showModal(),
    );
  }
  private async reloadSelected() {
    if (!this.selected) return;
    const id = this.selected.id,
      editing = !!this.draft;
    await this.selectRecord(id);
    if (editing && this.selected?.id === id && !this.draft) this.editRecord();
  }
  private cancelEdit(event?: Event) {
    event?.preventDefault();
    if (!this.saving && !this.pending && !this.discard()) return;
    this.mutationEpoch++;
    this.saving = false;
    this.pending = null;
    this.draft = this.initial = null;
    this.editMovieId = null;
    this.editTitleTouched = false;
    this.manual = null;
    this.manualInitial = "";
    this.renderRoot
      .querySelector<HTMLDialogElement>("#journal-editor")
      ?.close();
    this.requestUpdate();
  }
  private openDelete() {
    if (!this.selected || this.saving || this.pending || !this.discard())
      return;
    this.confirmDelete = true;
    this.requestUpdate();
    void this.updateComplete.then(() =>
      this.renderRoot
        .querySelector<HTMLDialogElement>("#journal-delete")
        ?.showModal(),
    );
  }
  private cancelDelete(event?: Event) {
    event?.preventDefault();
    this.mutationEpoch++;
    this.saving = false;
    this.pending = null;
    this.confirmDelete = false;
    this.renderRoot
      .querySelector<HTMLDialogElement>("#journal-delete")
      ?.close();
    this.requestUpdate();
  }
  private renderEvidence() {
    return html`
      ${
        this.selected
          ? html`<details>
              <summary>Record details & sessions</summary>
              <div class="metadata">
                Record ${this.selected.id}<br />Origin: ${this.selected.origin}
                · Revision ${this.selected.revision}<br />Updated
                ${this.date(this.selected.updated_at)}<br />Completion:
                ${this.selected.completion_reason ?? "Not completed"}
              </div>
              ${
                this.sessionError
                  ? html`<p>${this.sessionError}</p>`
                  : this.sessions
                    ? this.sessions.items.length
                      ? html` ${this.sessions.items.map((session) => html`<div class="session">${this.date(session.started_at)}<br />${(session.watched_seconds / 60).toFixed(2)} min watched · ${session.credits_confirmed ? "Credits confirmed" : "Credits unconfirmed"} · ${counted(session.gap_count, "timing gap")}<br />${session.end_reason ?? "Open session"}</div>`)}
                        ${this.sessions.has_more ? html`<small>Showing the latest 100 sessions.</small>` : nothing}`
                      : html`<p class="muted">
                          No recorded sessions for this entry.
                        </p>`
                    : html`<p class="muted">
                        Session details have not been loaded. Reopen the entry
                        to load them.
                      </p>`
              }
            </details>`
          : nothing
      }
    `;
  }
  private clearJournalSearch() {
    this.query = this.searchText = "";
    this.page = 1;
    this.history = [];
    void this.loadList();
    this.requestUpdate();
  }
  private renderJournal() {
    const calendarView = this.journalView === "calendar" && !this.query.trim();
    const detailTag =
      window.innerWidth <= 700 ? literal`dialog` : literal`section`;
    const blocked = this.loading || this.saving || !!this.pending;
    const systemDetails = html`<span class="journal-system-details"
      >${this.bytes(this.info?.database_bytes ?? 0)} /
      ${this.bytes(this.info?.database_limit_bytes ?? 0)} database · Journaling:
      ${this.info?.tracking_enabled ? "Enabled" : "Manual only"} ·
      ${this.info?.backup_in_progress ? "Backing up" : "Storage ready"} · Schema
      ${this.info?.schema_version} · Revision ${this.info?.revision}</span
    >`;
    return html`<section
      class=${`card journal${calendarView ? " journal-calendar-mode" : ""}`}
      aria-label="Journal"
    >
      <div class="entries-header">
        ${
          !calendarView
            ? html`<kaleidescape-journal-shortcuts
                @journal-refresh=${() => this.refresh()}
                .disabled=${blocked}
                .allowAdd=${true}
                .count=${this.info?.viewing_count ?? 0}
                .filtered=${!!this.journalMovie}
                .filterLabel=${this.journalMovie ? `Viewings for ${this.journalMovie.title}` : ""}
                @journal-add=${this.newRecord}
                @journal-clear-movie=${() => this.switchPage("journal")}
                @journal-open-options=${() => this.renderRoot.querySelector<JournalOptions>("kaleidescape-journal-options")?.open()}
              ></kaleidescape-journal-shortcuts>`
            : nothing
        }
        ${this.journalMovie ? html`<p class="journal-movie-filter">Viewings for ${this.journalMovie.title} <button ?disabled=${blocked} @click=${() => this.switchPage("journal")}>Show all viewings</button></p>` : nothing}
        ${this.query.trim() ? html`<button type="button" class="journal-search-chip" aria-label=${`Clear search: ${this.query}`} ?disabled=${blocked} @click=${this.clearJournalSearch}><span>${this.query}</span><span aria-hidden="true">×</span></button>` : nothing}
        <form
          class="filters journal-filters"
          @submit=${(event: Event) => {
            event.preventDefault();
            this.query = this.searchText = this.searchText.trim();
            this.status = this.filterStatus;
            this.page = 1;
            this.history = [];
            void this.loadList();
          }}
        >
          <label
            >Search titles<span class="journal-search-input"
              ><input
                name="search"
                type="search"
                maxlength="500"
                .value=${this.searchText}
                ?disabled=${blocked}
                @input=${(event: Event) => {
                  this.searchText = (event.target as HTMLInputElement).value;
                  if (!this.searchText && this.query) this.clearJournalSearch();
                }}
              />${this.query.trim() ? html`<button type="button" class="journal-clear-search" aria-label="Clear Journal search" title="Clear search" ?disabled=${blocked} @click=${this.clearJournalSearch}>×</button>` : nothing}</span
            ></label
          >
          <div class="journal-filter-tools">
            ${
              !calendarView
                ? html`<label
                    >Status<select
                      name="filter_status"
                      .value=${this.status}
                      ?disabled=${blocked}
                      @change=${(event: Event) => {
                        this.status = this.filterStatus = (
                          event.target as HTMLSelectElement
                        ).value;
                        this.page = 1;
                        this.history = [];
                        void this.loadList();
                      }}
                    >
                      <option value="">All</option>
                      <option value="partial">Partial</option>
                      <option value="completed">Completed</option>
                    </select></label
                  >`
                : nothing
            }
            <label ?hidden=${calendarView}
              >Sort by<select
                name="journal_sort"
                .value=${this.sort}
                ?disabled=${blocked}
                @change=${(event: Event) => {
                  this.sort = (event.target as HTMLSelectElement).value;
                  this.page = 1;
                  this.history = [];
                  void this.loadList();
                }}
              >
                <option value="completed_at">
                  Completed date · partial first
                </option>
                <option value="title">Title</option>
              </select></label
            >
            <button
              type="button"
              ?hidden=${calendarView}
              ?disabled=${blocked}
              @click=${() => {
                this.descending = !this.descending;
                this.page = 1;
                this.history = [];
                void this.loadList();
              }}
            >
              ${this.descending ? "Descending ↓" : "Ascending ↑"}
            </button>
          </div>
          <button class="journal-search-button" ?disabled=${blocked}>
            Search
          </button>
          <div class="journal-toolbar">
            <button
              type="button"
              class="primary"
              ?disabled=${blocked || !this.journalReady}
              @click=${this.newRecord}
            >
              ＋ Add viewing
            </button>
            <button
              type="button"
              ?hidden=${calendarView}
              ?disabled=${blocked}
              @click=${() => this.refresh()}
            >
              Refresh
            </button>
            <kaleidescape-journal-options
              .mobileCompact=${true}
              .listStatus=${this.status}
              .listSort=${this.sort}
              .listDescending=${this.descending}
              .showListFilters=${!calendarView}
              @journal-list-filters=${(
                event: CustomEvent<{
                  status: string;
                  sort: string;
                  descending: boolean;
                }>,
              ) => {
                this.status = this.filterStatus = event.detail.status;
                this.sort = event.detail.sort;
                this.descending = event.detail.descending;
                this.page = 1;
                this.history = [];
                void this.loadList();
              }}
              .client=${this.api}
              .scope=${this.info}
              .disabled=${blocked}
              @access-denied=${() => this.fail(new ApiError("unauthorized"))}
              @journal-options=${(event: CustomEvent<JournalOptionsValue>) => {
                this.journalReady = true;
                this.journalView = event.detail.view;
                this.calendarSize = event.detail.calendar_size;
                this.calendarFit = event.detail.calendar_fit;
                this.calendarHoverPreview = event.detail.calendar_hover_preview;
                this.calendarTotals = event.detail;
                const changed =
                  this.fuzzySearch !== event.detail.fuzzy_search ||
                  this.pageSize !== event.detail.page_size;
                this.fuzzySearch = event.detail.fuzzy_search;
                this.pageSize = event.detail.page_size;
                if (changed) {
                  this.history = [];
                  this.page = 1;
                  void this.loadList();
                }
                this.requestUpdate();
              }}
            ></kaleidescape-journal-options>
          </div>
        </form>
      </div>
      ${
        calendarView
          ? html`<kaleidescape-journal-calendar
              @calendar-status=${(event: CustomEvent<CalendarStatus>) => {
                this.calendarStatus = event.detail;
                this.requestUpdate();
              }}
              .client=${this.api ?? undefined}
              .scope=${this.info ?? undefined}
              .query=${this.query}
              .status=${""}
              .fuzzy=${this.fuzzySearch}
              .libraryTitleId=${this.journalMovie?.id}
              .daySize=${this.calendarSize}
              .fitScreen=${this.calendarFit}
              .hoverPreview=${this.calendarHoverPreview}
              .disabled=${blocked || this.detailLoading}
              .editable=${true}
              @edit-viewing=${(event: CustomEvent<string>) => this.editCalendarViewing(event.detail)}
              @browse-library=${(event: CustomEvent<LibraryCriterion>) => this.switchPage("library", { libraryCriterion: event.detail })}
              @access-denied=${() => this.fail(new ApiError("unauthorized"))}
              ><button
                slot="mobile-add"
                class="calendar-header-action"
                type="button"
                aria-label="Add viewing"
                title="Add viewing"
                ?disabled=${blocked || !this.journalReady}
                @click=${this.newRecord}
              >
                ${actionIcon("add")}</button
              ><button
                slot="mobile-options"
                class="calendar-header-action"
                type="button"
                aria-label="Journal options"
                title="Journal options"
                aria-haspopup="dialog"
                ?disabled=${blocked}
                @click=${() => this.renderRoot.querySelector<JournalOptions>("kaleidescape-journal-options")?.open()}
              >
                ${actionIcon("options")}
              </button></kaleidescape-journal-calendar
            >`
          : html`
              <div class="entries-layout">
                <section class="entries-list" aria-label="Journal entries">
                  <div class="card-head">
                    <h2>Viewings (${this.info?.viewing_count ?? 0})</h2>
                  </div>
                  ${
                    this.loading
                      ? html`<div class="empty" role="status">
                          Loading viewings…
                        </div>`
                      : this.rows.length
                        ? html`<ul
                            class="entry-list"
                            tabindex="0"
                            aria-label="Viewings"
                          >
                            ${this.rows.map((record) => viewingListRow(record, this.selected?.id, (id) => void this.selectJournalEntry(id), this.saving || !!this.pending))}
                          </ul>`
                        : html`<div class="empty">
                            <strong
                              >${this.query || this.status ? "No matching viewings" : "Your journal is empty"}</strong
                            >
                            <p>
                              ${this.query || this.status ? "Try another title or status." : "Add a manual viewing or enable automatic journaling in the integration settings."}
                            </p>
                          </div>`
                  }
                </section>
                ${staticHtml`<${detailTag}
                  class="entries-detail journal-detail-dialog"
                  @click=${dismissBackdrop}
                  aria-label="Viewing details"
                  tabindex="0"
                >
                  <div class="card-head">
                    <h2>Viewing details</h2>
                    ${window.innerWidth <= 700 ? closeButton(() => this.renderRoot.querySelector<HTMLDialogElement>("dialog.journal-detail-dialog")?.close()) : nothing}
                    ${this.selected ? html`<span class="desktop-detail-actions"><button ?disabled=${blocked} @click=${this.editRecord}>Edit viewing</button><button class="danger" ?disabled=${blocked} @click=${this.openDelete}>Delete entry</button></span>` : nothing}
                  </div>
                  ${
                    this.detailLoading
                      ? html`<div class="empty" role="status">
                          Loading entry…
                        </div>`
                      : this.selected
                        ? html`${viewingDetails(
                              this.selected,
                              (value) => this.date(value),
                              !blocked &&
                                this.linkedViewingId === this.selected.id
                                ? () =>
                                    this.renderRoot
                                      .querySelector<ViewingLibrary>(
                                        "kaleidescape-viewing-library",
                                      )
                                      ?.openLibrary()
                                : undefined,
                            )}
                            <div class="journal-detail-artwork-row">
                              <kaleidescape-viewing-library
                                .client=${this.api}
                                .scope=${this.info}
                                .viewingId=${this.selected.id}
                                @viewing-library-link=${(
                                  event: CustomEvent<{
                                    viewingId: string;
                                    linked: boolean;
                                  }>,
                                ) => {
                                  if (
                                    this.selected?.id !== event.detail.viewingId
                                  )
                                    return;
                                  const id = event.detail.linked
                                    ? event.detail.viewingId
                                    : undefined;
                                  if (this.linkedViewingId !== id) {
                                    this.linkedViewingId = id;
                                    this.requestUpdate();
                                  }
                                }}
                                .disabled=${blocked}
                                .advanced=${true}
                                @access-denied=${() => this.fail(new ApiError("unauthorized"))}
                                @browse-library=${(event: CustomEvent<LibraryCriterion>) => this.switchPage("library", { libraryCriterion: event.detail })}
                              ></kaleidescape-viewing-library>
                              <div class="journal-detail-actions">
                                <button
                                  type="button"
                                  aria-label="Edit viewing"
                                  title="Edit viewing"
                                  ?disabled=${blocked}
                                  @click=${this.editRecord}
                                >
                                  ${actionIcon("edit")}</button
                                ><button
                                  type="button"
                                  class="danger"
                                  aria-label="Delete entry"
                                  title="Delete entry"
                                  ?disabled=${blocked}
                                  @click=${this.openDelete}
                                >
                                  ${actionIcon("delete")}
                                </button>
                              </div>
                            </div>
                            ${
                              this.selected.notes
                                ? html`<h3>Notes</h3>
                                    <p class="journal-notes">
                                      ${this.selected.notes}
                                    </p>`
                                : nothing
                            }
                            ${this.renderEvidence()}`
                        : html`<div class="empty">
                            <strong>Select an entry</strong>
                            <p>Review its details or add a manual viewing.</p>
                          </div>`
                  }
                </${detailTag}>`}
              </div>
            `
      }
      <footer class="entries-footer journal-status">
        ${
          calendarView
            ? html`${journalTotals(
                this.info,
                this.calendarStatus,
                true,
                this.calendarTotals,
              )}${systemDetails}`
            : html`<span class="journal-full-total">
                  ${journalTotals(this.info)} · ${systemDetails}</span
                ><span class="journal-mobile-total"
                  >Total Viewings ${this.info?.viewing_count ?? 0}</span
                >`
        }${
          calendarView
            ? calendarNotice(this.calendarStatus, () => {
                void this.renderRoot
                  .querySelector<JournalCalendar>(
                    "kaleidescape-journal-calendar",
                  )
                  ?.refresh();
              })
            : nothing
        }

        <div class="pagination" ?hidden=${calendarView}>
          <small
            >${this.pageSize === "all" ? "All entries" : `Page ${this.page} · Up to ${this.pageSize} entries`}</small
          >
          <div class="actions">
            <button
              aria-label="First page"
              title="First page"
              ?disabled=${blocked || this.page === 1}
              @click=${() => {
                this.page = 1;
                this.history = [];
                void this.loadList();
              }}
            >
              <span class="journal-page-text">First</span
              ><span class="journal-page-icon">${actionIcon("first")}</span>
            </button>
            <button
              aria-label="Previous page"
              title="Previous page"
              ?disabled=${blocked || !this.history.length}
              @click=${() => {
                this.page--;
                void this.loadList(this.history.pop());
              }}
            >
              <span class="journal-page-text">Previous</span
              ><span class="journal-page-icon">${actionIcon("previous")}</span>
            </button>
            <button
              aria-label="Next page"
              title="Next page"
              ?disabled=${blocked || !this.nextCursor}
              @click=${() => {
                this.history.push(this.cursor);
                if (this.history.length > 200) this.history.shift();
                this.page++;
                void this.loadList(this.nextCursor!);
              }}
            >
              <span class="journal-page-text">Next</span
              ><span class="journal-page-icon">${actionIcon("next")}</span>
            </button>
          </div>
        </div>
        ${calendarView && this.journalMovie ? html`<button class="journal-mobile-movie-clear" type="button" ?disabled=${blocked} @click=${() => this.switchPage("journal")}>Show all viewings</button>` : nothing}
        ${mobileJournalSearch(
          this.searchText,
          blocked,
          (value) => {
            this.searchText = value;
            if (!value && this.query) this.clearJournalSearch();
            this.requestUpdate();
          },
          () => {
            this.query = this.searchText = this.searchText.trim();
            this.page = 1;
            this.history = [];
            void this.loadList();
          },
          () => this.clearJournalSearch(),
        )}
      </footer>
    </section> `;
  }
  private renderJournalDialogs() {
    const retry =
      this.pending && !this.saving
        ? html`<p class="warning">
              The result is unconfirmed. Retry the same change before making
              another change.
            </p>
            <div class="actions">
              <button @click=${this.commit}>Retry same change</button
              ><button @click=${this.inspectJournal}>
                Discard retry & inspect journal
              </button>
            </div>`
        : nothing;
    return html`<dialog
        id="journal-editor"
        data-admin-dialog
        class="database-dialog journal-dialog"
        aria-labelledby="journal-editor-title"
        @click=${dismissBackdrop}
        @cancel=${this.cancelEdit}
      >
        <div class="card-head">
          <h2 id="journal-editor-title">
            ${this.manual ? "New viewing" : "Edit viewing"}
          </h2>
          ${closeButton((event) => this.cancelEdit(event))}
        </div>
        ${this.notice ? html`<p class="notice" role="status">${this.notice}</p>` : nothing}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${this.lastError === "conflict" && this.selected ? html`<button @click=${this.reloadSelected}>Reload entry</button>` : nothing}
        ${this.draft ? retry : nothing}${this.draft ? this.renderEditor() : nothing}
      </dialog>
      <dialog
        id="journal-delete"
        data-admin-dialog
        class="database-dialog"
        aria-labelledby="journal-delete-title"
        @click=${dismissBackdrop}
        @cancel=${this.cancelDelete}
      >
        <div class="card-head">
          <h2 id="journal-delete-title">Remove this entry from the journal?</h2>
          ${closeButton((event) => this.cancelDelete(event))}
        </div>
        <p>${this.selected?.title}</p>
        <p>
          Stored history and backup copies are retained. This does not
          permanently erase the data.
        </p>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}${this.confirmDelete ? retry : nothing}
        <div class="dialog-footer">
          <button
            class="danger"
            ?disabled=${this.saving || !!this.pending || !this.confirmDelete}
            @click=${this.deleteRecord}
          >
            Confirm deletion
          </button>
        </div>
      </dialog>`;
  }
  protected render() {
    if (
      (this.hass?.user && !this.hass.user.is_admin) ||
      (this.info && !this.info.permissions.edit)
    ) {
      return html`<kaleidescape-reader
        .hass=${this.hass}
        .client=${this.hass ? undefined : this.client}
        .narrow=${this.narrow}
      ></kaleidescape-reader>`;
    }
    if (this.info?.permissions.edit && !this.modeReady)
      return html`<main>
        <p role="status">${this.error || "Loading view preference…"}</p>
        ${this.error ? html`<button @click=${() => this.refresh()}>Retry</button>` : nothing}
      </main>`;
    if (this.info?.permissions.edit && !this.advancedView)
      return html`<kaleidescape-reader
        .hass=${this.hass}
        .client=${this.hass ? undefined : this.client}
        .narrow=${this.narrow}
        @page-changed=${(event: CustomEvent<Page>) => {
          if (["library", "journal", "now-playing"].includes(event.detail))
            this.activePage = event.detail;
        }}
        @control-lock=${(event: CustomEvent<boolean>) => {
          this.controlLocked = event.detail;
          this.requestUpdate();
        }}
        >${this.modeControl(this.controlLocked)}</kaleidescape-reader
      >`;
    const blocked =
      this.loading ||
      this.saving ||
      !!this.pending ||
      this.maintenanceBusy ||
      this.settingsBusy ||
      this.controlLocked;
    if (
      this.activePage === "now-playing" &&
      this.info?.permissions.edit &&
      this.api
    ) {
      return html`<main class="marquee-shell">
        <kaleidescape-now-playing
          marquee
          .client=${this.api}
          .scope=${this.info}
          .sidebarAvailable=${!!this.hass && this.narrow}
          .navigationLocked=${blocked}
          .playerId=${this.playbackPlayer}
          @marquee-navigate=${this.navigateFromMenu}
          @control-lock=${(event: CustomEvent<boolean>) => {
            this.controlLocked = event.detail;
            this.requestUpdate();
          }}
          @player-changed=${(event: CustomEvent<string>) => {
            this.playbackPlayer = event.detail;
          }}
          @access-denied=${() => this.fail(new ApiError("unauthorized"))}
          >${this.modeControl(blocked)}</kaleidescape-now-playing
        >
        ${this.error ? html`<div class="error" role="alert">${this.error}</div>` : nothing}
      </main>`;
    }
    const library = this.activePage === "library" && !!this.info && !!this.api;
    return html`<main class=${library ? "marquee-shell library-shell" : ""}>
      ${
        library
          ? nothing
          : html`<header>
                ${this.hass && this.narrow ? html`<button class="menu" aria-label="Open sidebar" @click=${() => this.dispatchEvent(new CustomEvent("hass-toggle-menu", { bubbles: true, composed: true }))}>☰</button>` : nothing}
                <img
                  class="companion-icon"
                  src=${companionIcon}
                  alt=""
                  aria-hidden="true"
                />
                <div class="grow">
                  <h1>Kaleidescape Companion</h1>
                  <p>
                    ${PAGES.find((page) => page.id === this.activePage)!.description}
                  </p>
                </div>
                ${this.info?.permissions.edit ? this.modeControl(blocked) : nothing}
              </header>
              ${
                this.info?.permissions.edit
                  ? html`<div class="page-navigation">
                      <div
                        class="page-tabs"
                        role="tablist"
                        aria-label="Companion pages"
                        @keydown=${(event: KeyboardEvent) => this.pageKey(event)}
                      >
                        ${PAGES.map((page) => html`<button id=${`page-${page.id}`} role="tab" aria-selected=${this.activePage === page.id} aria-controls="companion-page" tabindex=${this.activePage === page.id ? "0" : "-1"} ?disabled=${blocked || (page.id === "library" && !this.info?.library_enabled)} title=${page.id === "library" && !this.info?.library_enabled ? "Enable library sync in Settings" : nothing} @click=${() => this.switchPage(page.id)}>${page.label}</button>`)}
                      </div>
                    </div>`
                  : nothing
              }`
      }
      ${this.error ? html`<div class="error" role="alert">${this.error}${this.lastError === "conflict" && this.selected ? html` <button ?disabled=${blocked} @click=${this.reloadSelected}>Reload entry</button>` : nothing}</div>` : nothing}
      ${this.notice ? html`<div class="notice" role="status">${this.notice}</div>` : nothing}
      ${
        !this.api
          ? html`<div class="empty">
              <strong>Connect through Home Assistant</strong>
              <p>
                Open Kaleidescape Companion in HA with an administrator account,
                or connect the local development preview.
              </p>
            </div>`
          : !this.info
            ? html`<div class="empty" role="status">
                <strong
                  >${this.loading ? "Connecting to the journal…" : "Journal unavailable"}</strong
                >${!this.loading ? html`<button @click=${() => this.refresh()}>Reload connection</button>` : nothing}
              </div>`
            : html`<section
                id="companion-page"
                @edit-journal=${(event: CustomEvent<string>) => {
                  const source = event.composedPath()[0];
                  if (source instanceof HTMLElement)
                    void this.editLinkedViewing(event.detail, source);
                }}
                @control-lock=${(event: CustomEvent<boolean>) => {
                  this.controlLocked = event.detail;
                  this.requestUpdate();
                }}
                @playback-started=${(event: CustomEvent<string>) => {
                  this.playbackPlayer = event.detail;
                  void this.switchPage("now-playing");
                }}
                role=${library ? "region" : "tabpanel"}
                aria-label=${library ? "Library" : nothing}
                aria-labelledby=${library ? nothing : `page-${this.activePage}`}
              >
                ${
                  this.activePage === "library"
                    ? html`<kaleidescape-library
                        .client=${this.api}
                        .scope=${this.info}
                        .advanced=${true}
                        .sidebarAvailable=${!!this.hass && this.narrow}
                        .navigationLocked=${blocked}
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
                        >${this.modeControl(blocked)}</kaleidescape-library
                      >`
                    : this.activePage === "database"
                      ? html`<kaleidescape-database
                          .client=${this.api}
                          .scope=${this.info}
                          .navigationState=${this.databaseNavigation}
                          @access-denied=${() => this.fail(new ApiError("unauthorized"))}
                          @maintenance-busy=${(event: CustomEvent<boolean>) => {
                            if (this.maintenanceBusy === event.detail) return;
                            this.maintenanceBusy = event.detail;
                            this.requestUpdate();
                          }}
                          @database-changed=${() => this.refreshInfo()}
                        ></kaleidescape-database>`
                      : this.activePage === "settings"
                        ? html`<kaleidescape-settings
                            .client=${this.api}
                            .scope=${this.info}
                            .navigationUser=${this.hass?.user?.id}
                            @access-denied=${() => this.fail(new ApiError("unauthorized"))}
                            @settings-busy=${(event: CustomEvent<boolean>) => {
                              if (this.settingsBusy === event.detail) return;
                              this.settingsBusy = event.detail;
                              this.requestUpdate();
                            }}
                            @settings-saved=${() => {
                              this.activePage = "settings";
                              rememberPage("settings");
                              this.notice =
                                "Settings saved. Reloading the integration…";
                              const api = this.api;
                              this.navigationScroll.save("settings");
                              void this.refresh(true).then(() => {
                                void this.updateComplete.then(() =>
                                  this.navigationScroll.restore("settings"),
                                );
                                if (this.api === api && this.info) {
                                  this.notice = "Settings saved.";
                                  this.requestUpdate();
                                }
                              });
                            }}
                          ></kaleidescape-settings>`
                        : this.renderJournal()
                }
              </section>`
      }
      ${this.info ? this.renderJournalDialogs() : nothing}
    </main>`;
  }
}
if (!customElements.get("kaleidescape-panel")) {
  customElements.define("kaleidescape-panel", KaleidescapePanel);
}
