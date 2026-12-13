import { focusPageNavigation } from "./app-navigation";
import { CoverSession } from "../library/cover";
import "../cards/cards";
import { responsiveViewport } from "./viewport";
import { JournalContext, KaleidescapeJournal } from "./journal";
import { journalStyles } from "./journal.styles";
import { LitElement, html, nothing } from "lit";
import type { PropertyValues } from "lit";
import { ApiError, JournalClient, errorCode, errorMessage } from "../core/api";
import type { Hass, JournalInfo, PreparedMutation, Viewing } from "../core/api";
import { changeDraft, draftData, draftFrom, renderDraftFields } from "./editor";
import type { Draft } from "./editor";
import { manualDraft, manualData } from "./manual-viewing";
import type { ManualDraft } from "./manual-viewing";
import type { TitleSelection } from "./library-title-picker";
import { styles } from "./styles";
import { entryLayoutStyles } from "./entry-layout.styles";
import { closeButton, dismissBackdrop } from "./dialog";
import { landingPage, rememberPage, PAGES } from "./navigation";
import { NavigationScroll } from "./navigation-scroll";
import type { Page } from "./navigation";
import { isLibraryLocation, readLibraryFilters } from "../library/url-filters";
import "./reader";
import type { LibraryCriterion } from "../library/criteria";
import "../playback/now-playing";
import "./settings";
import "./database";
import "../library/library";
import type { KaleidescapeSettings } from "./settings";
import type { KaleidescapeDatabase, DatabaseNavigationState } from "./database";
import type { KaleidescapeLibrary } from "../library/library";
import companionIcon from "./assets/companion-icon.png?inline";
import { PreferenceStore } from "./preference-store";
import { viewModeSwitch } from "./view-mode";
import { responsivePreferences } from "./profile-controller";

export class KaleidescapePanel extends LitElement {
  constructor() {
    super();
    responsiveViewport(this, () => this.requestUpdate());
    responsivePreferences(this, () => {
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
        !this.discard()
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
  private detailRequest = 0;
  private info: JournalInfo | null = null;
  private selected: Viewing | null = null;
  private editMovieId: string | null = null;
  private editTitleTouched = false;
  private draft: Draft | null = null;
  private initial: Draft | null = null;
  private manual: ManualDraft | null = null;
  private manualInitial = "";
  private journal = new JournalContext();
  private journalMovie?: { id: string; title: string };
  private libraryTitleId?: string;
  private libraryCriterion?: LibraryCriterion;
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
      this.info?.permissions.edit
    ) {
      const page = landingPage(
        this.info.ui_defaults?.default_landing_page,
        this.advancedView,
        !!this.info.library_enabled,
      );
      if (page !== this.activePage) void this.switchPage(page, undefined, true);
      if (
        new URLSearchParams(location.search).get("companion_page") !==
        this.activePage
      )
        rememberPage(this.activePage);
      return;
    }
    if (
      this.navigationReady &&
      this.info?.permissions.edit &&
      this.info.library_enabled &&
      this.activePage !== "library" &&
      isLibraryLocation() &&
      readLibraryFilters(undefined, this.advancedView)
    )
      void this.switchPage("library");
  };

  private modeControl(blocked = false) {
    return html`<div class="mode-control" slot="view-mode">
      ${viewModeSwitch(this.advancedView, blocked, () => void this.changeMode())}
      ${this.modeError ? html`<small role="alert">Mode preference did not save. <button @click=${() => this.modePreferences?.retry()}>Retry</button></small>` : nothing}
    </div>`;
  }
  private hasOpenDialog(root: ParentNode = this.renderRoot): boolean {
    return [...root.querySelectorAll("*")].some(
      (node) =>
        (node instanceof HTMLDialogElement && node.open) ||
        (node.shadowRoot && this.hasOpenDialog(node.shadowRoot)),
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
    if (!this.discard()) return;
    this.advancedView = !this.advancedView;
    const fallback =
      !this.advancedView && ["database", "settings"].includes(this.activePage);
    if (!this.advancedView) {
      this.closeEditor(true);
      if (fallback) {
        this.activePage = landingPage(
          this.info.ui_defaults?.default_landing_page,
          false,
          !!this.info.library_enabled,
          false,
        );
        rememberPage(this.activePage);
      }
    }
    this.modePreferences?.set({ advanced_view: this.advancedView });
    this.requestUpdate();
    if (fallback) {
      await this.updateComplete;
      await focusPageNavigation(
        this,
        this.activePage,
        `page-${this.activePage}`,
      );
    }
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
    this.generation++;
    this.info = null;
    this.selected = null;
    this.editMovieId = null;
    this.editTitleTouched = false;
    this.draft = null;
    this.initial = null;
    this.pending = null;
    this.confirmDelete = false;
    this.saving = false;
    this.loading = false;
    this.detailLoading = false;
    this.notice = "";
    this.playbackPlayer = "";
    this.activePage = "journal";
    this.databaseNavigation = undefined;
    this.navigationReady = false;
    this.settingsBusy = this.maintenanceBusy = false;
    this.journal = new JournalContext();
    this.journalMovie = undefined;
    this.libraryTitleId = undefined;
    this.libraryCriterion = undefined;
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
      (!this.advancedView && (page === "database" || page === "settings")) ||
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
        this.journal = new JournalContext();
      }
    }
    this.activePage = page;
    if (!fromHistory) rememberPage(page, true);
    this.error = this.notice = "";
    this.requestUpdate();
    void this.updateComplete.then(() => this.navigationScroll.restore(page));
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
      if (
        !this.navigationReady ||
        (!this.advancedView &&
          ["database", "settings"].includes(this.activePage))
      ) {
        this.activePage = landingPage(
          this.info.ui_defaults?.default_landing_page,
          this.advancedView,
          !!this.info.library_enabled,
        );
        this.navigationReady = true;
        rememberPage(this.activePage);
      }
      if (this.activePage === "library" && !this.info.library_enabled) {
        this.activePage = "journal";
        rememberPage(this.activePage);
      }
    } catch (error) {
      if (generation === this.generation) this.fail(error);
    } finally {
      if (generation === this.generation) {
        this.loading = false;
        this.requestUpdate();
      }
    }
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
  private closeEditor(onlyEditor = false) {
    this.timingAnchor = undefined;
    this.renderRoot
      .querySelectorAll<HTMLDialogElement>(
        onlyEditor ? "#journal-editor, #journal-delete" : "dialog",
      )
      .forEach((dialog) => dialog.close());
    this.manual = null;
    this.manualInitial = "";
    this.detailRequest++;
    this.selected = null;
    this.editMovieId = null;
    this.editTitleTouched = false;
    this.draft = null;
    this.initial = null;
    this.confirmDelete = false;
    this.detailLoading = false;
  }
  private newRecord() {
    if (!this.advancedView || this.pending || !this.discard()) return;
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
      this.info = { ...this.info!, revision: result.revision };
      this.renderRoot
        .querySelector<KaleidescapeJournal>("kaleidescape-journal")
        ?.afterWrite(result.viewing.id, !!result.viewing.deleted_at);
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
                .fuzzySearch=${this.info?.ui_defaults?.fuzzy_search !== false}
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
                    .fuzzySearch=${this.info?.ui_defaults?.fuzzy_search !== false}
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
      !this.advancedView ||
      !this.info?.permissions.edit ||
      this.activePage !== "journal" ||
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
  private renderJournal(blocked: boolean) {
    return html`<kaleidescape-journal
      .client=${this.api}
      .scope=${this.info}
      .context=${this.journal}
      .movie=${this.journalMovie}
      .advanced=${this.advancedView}
      .sidebar=${!!this.hass && this.narrow}
      .narrow=${window.innerWidth <= 700}
      .locked=${blocked}
      .modeControl=${this.modeControl(blocked)}
      @marquee-navigate=${this.navigateFromMenu}
      @journal-refresh=${() => this.refresh()}
      @access-denied=${() => this.fail(new ApiError("unauthorized"))}
      @journal-add=${this.newRecord}
      @edit-viewing=${(e: CustomEvent<string>) => this.editCalendarViewing(e.detail)}
      @journal-edit=${(e: CustomEvent<Viewing>) => {
        if (this.advancedView && !blocked && this.discard()) {
          this.selected = e.detail;
          this.editRecord();
        }
      }}
      @journal-delete=${(e: CustomEvent<Viewing>) => {
        if (this.advancedView && !blocked) {
          this.selected = e.detail;
          this.openDelete();
        }
      }}
      @journal-clear-movie=${() => this.switchPage("journal")}
      @browse-library=${(e: CustomEvent<LibraryCriterion>) => this.switchPage("library", { libraryCriterion: e.detail })}
    ></kaleidescape-journal>`;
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
          .advanced=${this.advancedView}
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
    const journal = this.activePage === "journal" && !!this.info && !!this.api;
    const fullscreen = library || journal;
    return html`<main class=${fullscreen ? "marquee-shell library-shell" : ""}>
      ${
        fullscreen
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
                role=${fullscreen ? "region" : "tabpanel"}
                aria-label=${library ? "Library" : journal ? "Journal" : nothing}
                aria-labelledby=${fullscreen ? nothing : `page-${this.activePage}`}
              >
                ${
                  this.activePage === "library"
                    ? html`<kaleidescape-library
                        .client=${this.api}
                        .scope=${this.info}
                        .advanced=${this.advancedView}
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
                        : this.renderJournal(blocked)
                }
              </section>`
      }
      ${this.info && this.advancedView ? this.renderJournalDialogs() : nothing}
    </main>`;
  }
}
if (!customElements.get("kaleidescape-panel")) {
  customElements.define("kaleidescape-panel", KaleidescapePanel);
}
