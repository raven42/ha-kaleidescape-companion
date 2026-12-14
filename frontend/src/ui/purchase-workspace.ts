/** Administrator purchase queue and the reviewed association inspector. */
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import {
  errorCode,
  errorMessage,
  type AssociationAction,
  type JournalClient,
  type JournalInfo,
  type PurchaseQueue,
  type PurchaseQueueStatus,
  type PurchaseTarget,
  type PurchaseRepairReview,
} from "../core/api";
import { CoverQueue } from "../library/cover";
import { storeLink } from "../library/purchase-details";
import { styles } from "./styles";
import { KaleidescapePurchaseRepair } from "./purchase-repair";

const statuses = [
  ["review", "Needs review"],
  ["unmatched", "Awaiting Library"],
  ["linked", "Linked"],
] as const;
const decisions: Record<string, string> = {
  confirm: "Confirmed",
  associate: "Linked",
  unlink: "Unlinked",
  reject: "Rejected",
  defer: "Deferred",
  automatic: "Automatically linked",
  correct: "Corrected",
  reverse: "Reversed",
  void: "Voided",
};
export class PurchaseWorkspace extends LitElement {
  static properties = {
    client: { attribute: false },
    scope: { attribute: false },
    purchaseId: { attribute: false },
    libraryId: { attribute: false },
    pageSize: { attribute: false },
    searchOpen: { type: Boolean },
  };
  static styles = [
    styles,
    css`
      :host {
        display: flex;
        flex: 1;
        min-height: 0;
        flex-direction: column;
      }
      .filters,
      .pager,
      .action-row,
      .finder {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .filters,
      .pager {
        padding: 8px clamp(10px, 2vw, 24px);
        border-block-end: 1px solid var(--line);
      }
      .filters button[aria-pressed="true"],
      .invoice[aria-pressed="true"] {
        background: var(--secondary-background-color);
        color: var(--accent);
        border-color: var(--accent);
      }
      .filters button {
        min-height: 40px;
      }
      .filters form {
        flex: 1;
        display: flex;
        min-width: min(220px, 100%);
        gap: 6px;
      }
      .split {
        display: grid;
        grid-template-columns: minmax(220px, 38%) minmax(0, 1fr);
        min-height: 0;
        flex: 1;
      }
      .invoices,
      .inspector {
        overflow: auto;
        min-height: 0;
        padding: clamp(10px, 2vw, 22px);
        overscroll-behavior: contain;
      }
      .inspector {
        border-inline-start: 1px solid var(--line);
      }
      .invoice {
        display: grid;
        text-align: start;
        width: 100%;
        gap: 4px;
        margin-block-end: 6px;
        padding: 10px 12px;
      }
      .invoice span,
      .invoice small,
      .muted,
      dt {
        color: var(--muted);
      }
      .inspector section {
        padding-block: 12px;
        border-block-start: 1px solid var(--line);
      }
      h2,
      h3,
      p {
        margin: 0 0 8px;
      }
      h3 {
        font-size: 1rem;
      }
      dl {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        gap: 5px 12px;
        margin: 8px 0;
      }
      dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .movie {
        display: flex;
        align-items: center;
        gap: 12px;
        margin: 6px 0;
        overflow-wrap: anywhere;
      }
      .movie p {
        margin: 4px 0;
      }
      .movie kaleidescape-library-cover {
        width: 50px;
        height: 75px;
        flex: none;
      }
      .finder input {
        width: auto;
        flex: 1;
        min-width: 100px;
      }
      .result {
        border-block-start: 1px solid var(--line);
        padding-block: 6px;
      }
      .pager {
        border-block: 1px solid var(--line);
        color: var(--muted);
        font-size: 13px;
        flex: none;
      }
      .pager span:first-child {
        margin-inline-end: auto;
      }
      .back {
        display: none;
      }
      @container (max-width:700px) {
        .split {
          grid-template-columns: minmax(0, 1fr);
        }
        .split[data-selected="false"] .inspector,
        .split[data-selected="true"] .invoices {
          display: none;
        }
        .back {
          display: inline-block;
          margin-bottom: 10px;
        }
        .inspector {
          border: 0;
        }
        .filters {
          gap: 4px;
        }
        .filters button {
          padding-inline: 8px;
        }
        .filters form {
          flex-basis: 100%;
        }
      }
    `,
  ];
  client?: JournalClient;
  scope?: JournalInfo;
  purchaseId?: string;
  libraryId?: string;
  pageSize: number | "all" = 40;
  searchOpen = false;
  private covers = new CoverQueue();
  private page?: PurchaseQueue;
  private status: PurchaseQueueStatus = "review";
  private selected?: string;
  private query = "";
  private draft = "";
  private origin = "";
  private targetQuery = "";
  private targets?: { items: PurchaseTarget[]; more: boolean };
  private request = 0;
  private searchRequest = 0;
  private bound = "";
  private loading = false;
  private searching = false;
  private busy = false;
  private error = "";
  private review?: PurchaseRepairReview;

  protected willUpdate(changes: PropertyValues) {
    const key = JSON.stringify([
      this.scope?.entry_id,
      this.scope?.dataset_id,
      this.scope?.permissions.edit,
      this.purchaseId,
      this.libraryId,
    ]);
    if (changes.has("client") || this.bound !== key) {
      this.bound = key;
      this.page = undefined;
      this.review = undefined;
      this.error = "";
      this.searchRequest++;
      this.request++;
      this.searching = false;
      this.busy = false;
      this.covers.cache.dispose();
      this.covers = new CoverQueue();
      this.status = this.libraryId ? "linked" : "review";
      this.selected = this.purchaseId;
      this.query = this.draft = this.targetQuery = "";
      this.targets = undefined;
      if (this.scope?.permissions.edit && this.client) void this.load();
    } else if (changes.has("pageSize")) void this.load();
    if (changes.has("searchOpen") && this.searchOpen)
      void this.updateComplete.then(() =>
        this.renderRoot
          .querySelector<HTMLInputElement>("#invoice-query")
          ?.focus(),
      );
  }
  disconnectedCallback() {
    this.request++;
    this.searchRequest++;
    this.covers.cache.dispose();
    super.disconnectedCallback();
  }
  confirmNavigation() {
    return (
      !this.busy &&
      (this.renderRoot
        .querySelector<KaleidescapePurchaseRepair>(
          "kaleidescape-purchase-repair",
        )
        ?.confirmNavigation() ??
        true)
    );
  }
  private fail(error: unknown) {
    this.error = errorMessage(error);
    if (errorCode(error) === "unauthorized") {
      this.page = undefined;
      this.targets = undefined;
      this.review = undefined;
      this.dispatchEvent(
        new CustomEvent("access-denied", { bubbles: true, composed: true }),
      );
    }
  }
  async load(offset = 0, revision?: number, keepRows = false) {
    if (
      !this.client ||
      !this.scope?.permissions.edit ||
      this.review ||
      this.busy
    )
      return;
    const id = ++this.request;
    this.loading = true;
    this.error = "";
    this.requestUpdate();
    try {
      const page = await this.client.purchaseQueue(this.scope, {
        status: this.status,
        ...(this.status === "linked" && this.origin
          ? { origin: this.origin }
          : {}),
        query: this.query,
        offset,
        limit: this.pageSize === "all" ? 100 : this.pageSize,
        ...(revision !== undefined ? { revision } : {}),
        ...(this.selected ? { purchase_id: this.selected } : {}),
        ...(this.libraryId ? { library_id: this.libraryId } : {}),
      });
      if (id !== this.request) return;
      if (keepRows && this.page && this.pageSize === "all") {
        page.items = offset
          ? [...this.page.items, ...page.items]
          : this.page.items;
        page.offset = 0;
      }
      this.page = page;
      if (this.selected && !page.detail) {
        this.selected = undefined;
        this.error = "This invoice is no longer available.";
      }
    } catch (error) {
      if (id === this.request) this.fail(error);
    } finally {
      if (id === this.request) {
        this.loading = false;
        this.requestUpdate();
      }
    }
  }
  private loadMore() {
    const page = this.page;
    if (
      this.pageSize === "all" &&
      page &&
      !this.loading &&
      !this.error &&
      page.items.length < page.counts[this.status]
    )
      void this.load(page.items.length, page.revision, true);
  }
  refresh() {
    this.searchRequest++;
    this.targets = undefined;
    this.searching = false;
    return this.load();
  }
  private select(id?: string) {
    this.selected = id;
    this.targetQuery = "";
    this.targets = undefined;
    this.searchRequest++;
    this.searching = false;
    void this.load(this.page?.offset, this.page?.revision, true).then(() =>
      this.renderRoot
        .querySelector<HTMLElement>(id ? "#receipt-heading" : "button.invoice")
        ?.focus({ preventScroll: true }),
    );
  }
  private async searchTargets() {
    if (!this.client || !this.scope || !this.page || !this.targetQuery.trim())
      return;
    const id = ++this.searchRequest;
    this.searching = true;
    this.error = "";
    this.requestUpdate();
    try {
      const results = await this.client.purchaseTargets(
        this.scope,
        this.targetQuery.trim(),
        this.page.revision,
      );
      if (id === this.searchRequest) this.targets = results;
    } catch (error) {
      if (id === this.searchRequest) this.fail(error);
    } finally {
      if (id === this.searchRequest) {
        this.searching = false;
        this.requestUpdate();
      }
    }
  }
  private async preview(action: AssociationAction, target?: string) {
    const d = this.page?.detail;
    if (!this.client || !this.scope || !d || this.busy || this.loading) return;
    const generation = this.request;
    this.busy = true;
    this.error = "";
    this.notify(true);
    this.requestUpdate();
    try {
      const review = await this.client.previewPurchaseRepair(
        this.scope,
        action,
        d.record.id,
        d.token,
        target ? { library_id: target } : {},
        this.page!.revision,
      );
      if (generation === this.request) this.review = review;
    } catch (error) {
      if (generation === this.request) this.fail(error);
    } finally {
      if (generation === this.request) {
        this.busy = false;
        this.notify(false);
        this.requestUpdate();
      }
    }
  }
  private notify(value: boolean) {
    this.dispatchEvent(
      new CustomEvent("maintenance-busy", {
        detail: value,
        bubbles: true,
        composed: true,
      }),
    );
  }
  private movie(movie: PurchaseTarget) {
    return html`<div class="movie">
      ${movie.artwork_key ? html`<kaleidescape-library-cover .client=${this.client} .scope=${this.scope} .queue=${this.covers} .artworkKey=${movie.artwork_key} .title=${movie.title}></kaleidescape-library-cover>` : nothing}
      <div>
        <strong>${movie.title}</strong>
        <p>
          ${[movie.year, movie.edition, ...movie.directors, movie.runtime_minutes ? movie.runtime_minutes + " min" : null].filter(Boolean).join(" · ")}
        </p>
        <small class="muted"
          >${movie.source_group} · ${movie.source_handle}</small
        >
      </div>
    </div>`;
  }
  private candidate(movie: PurchaseTarget, suggested = false) {
    const owner = this.page?.detail?.current;
    const current = movie.id === owner?.id;
    const sameMovie =
      owner?.source_id === movie.source_id &&
      owner?.source_group === movie.source_group;
    return html`<div class="result">
      ${this.movie(movie)}${current ? html`<span>Current association</span>` : html`<div class="action-row"><button @click=${() => this.preview("associate", movie.id)}>Review link</button>${suggested && !sameMovie && this.page?.detail?.kind !== "rejected" ? html`<button @click=${() => this.preview("reject", movie.id)}>Reject suggestion</button>` : nothing}</div>`}
    </div>`;
  }
  private inspector(d: NonNullable<PurchaseQueue["detail"]>) {
    const r = d.record,
      url = storeLink(r.href);
    return html`<button class="back" @click=${() => this.select()}>
        Back to purchases
      </button>
      <h2 tabindex="-1" id="receipt-heading">${r.title}</h2>
      <dl>
        ${[
          ["Purchase date", r.purchased_on],
          ["Paid", r.purchase_price],
          ["Retail", r.retail_price],
          ["Order", r.order_id],
          ["Release year", d.release_year],
        ].map(
          ([k, v]) =>
            html`<dt>${k}</dt>
              <dd>${v ?? "Unknown"}</dd>`,
        )}
        ${
          r.href
            ? html`<dt>Store reference</dt>
                <dd>
                  ${url ? html`<a href=${url} target="_blank" rel="noopener noreferrer">Movie Store</a>` : r.href}
                </dd>`
            : nothing
        }
      </dl>
      <section>
        <h3>Current Library association</h3>
        ${d.current ? this.movie(d.current) : nothing}
        <p>${d.origin}</p>
        <p class="muted">${d.reason}</p>
        <div class="action-row">
          ${d.current ? html`<button ?disabled=${!d.current.available} @click=${() => this.preview("confirm")}>Confirm current link</button><button @click=${() => this.preview("unlink")}>Unlink purchase</button>` : nothing}
          <button @click=${() => this.preview("defer")}>Defer review</button>
        </div>
      </section>
      <section>
        <h3>
          ${d.alternatives?.length ? "Matching Library movies" : "Suggested association"}
        </h3>
        ${d.alternatives?.length ? d.alternatives.map((m) => this.candidate(m, true)) : d.suggested ? this.candidate(d.suggested, true) : html`<p class="muted">No suitable scanned version.</p>`}
      </section>
      <section>
        <form
          class="finder"
          @submit=${(e: Event) => {
            e.preventDefault();
            void this.searchTargets();
          }}
        >
          <input
            type="search"
            aria-label="Search Library versions"
            placeholder="Search Library versions"
            maxlength="200"
            .value=${this.targetQuery}
            @input=${(e: Event) => {
              this.targetQuery = (e.target as HTMLInputElement).value;
              this.targets = undefined;
              this.searchRequest++;
              this.searching = false;
              this.requestUpdate();
            }}
          /><button ?disabled=${this.searching || !this.targetQuery.trim()}>
            Search
          </button>
        </form>
        ${this.targets ? html`${this.targets.items.length ? this.targets.items.map((m) => this.candidate(m)) : html`<p>No available versions match this search.</p>`}${this.targets.more ? html`<p>Showing 20 versions. Refine the title to see others.</p>` : nothing}` : nothing}
      </section>
      <details>
        <summary>Repair history · invoice identity</summary>
        <p>${r.id}</p>
        ${d.current ? html`<p>Library source ${d.current.source_id}<br />Version ${d.current.id}</p>` : nothing}
        ${
          d.history.length
            ? html`<ol>
                ${d.history.map(
                  (e) =>
                    html`<li>
                      <button
                        class="link"
                        @click=${() => this.dispatchEvent(new CustomEvent("inspect-repair", { detail: e.request_id, bubbles: true, composed: true }))}
                      >
                        ${decisions[e.decision ?? e.operation] ?? e.operation} ·
                        ${new Date(e.occurred_at).toLocaleString()}
                      </button>
                      <small
                        >${e.actor_id} ·
                        ${e.reviewed_title ?? [e.previous, e.destination].filter(Boolean).join(" → ")}
                        ${e.evidence === "store" ? "· Bound Store reference" : e.evidence === "title_year" ? "· Title and release year" : e.evidence === "title_only" ? "· Provisional title match" : ""}</small
                      >
                    </li>`,
                )}
              </ol>`
            : html`<p>No recorded repair history.</p>`
        }${d.more_history ? html`<p>Showing the latest 20 events.</p>` : nothing}
      </details>`;
  }
  protected render() {
    const page = this.page,
      d = page?.detail;
    const locked = this.busy || this.loading || !!this.review;
    return html`<div class="filters" role="group" aria-label="Purchase status">
        ${statuses.map(
          ([mode, label]) =>
            html`<button
              aria-pressed=${this.status === mode}
              ?disabled=${locked}
              @click=${() => {
                this.status = mode;
                this.selected = undefined;
                void this.load();
              }}
            >
              ${label} · ${page?.counts[mode] ?? "–"}
            </button>`,
        )}
        ${
          this.status === "linked"
            ? html`<select
                aria-label="Association origin"
                .value=${this.origin}
                ?disabled=${locked}
                @change=${(event: Event) => {
                  this.origin = (event.target as HTMLSelectElement).value;
                  this.selected = undefined;
                  void this.load();
                }}
              >
                <option value="">All link origins</option>
                ${["Provisional title match", "Automatic match", "Administrator confirmed", "Origin unknown"].map((origin) => html`<option value=${origin}>${origin}</option>`)}
              </select>`
            : nothing
        }
        ${this.libraryId ? html`<button @click=${() => this.dispatchEvent(new CustomEvent("clear-library-filter"))}>Clear Library filter</button>` : nothing}
        ${
          this.searchOpen
            ? html`<form
                role="search"
                @submit=${(e: Event) => {
                  e.preventDefault();
                  this.query = this.draft.trim();
                  this.selected = undefined;
                  void this.load();
                }}
              >
                <input
                  id="invoice-query"
                  type="search"
                  placeholder="Title, order or date"
                  aria-label="Search purchases"
                  maxlength="200"
                  .value=${this.draft}
                  @input=${(e: Event) => {
                    this.draft = (e.target as HTMLInputElement).value;
                  }}
                /><button ?disabled=${locked}>Search</button>
              </form>`
            : nothing
        }
      </div>
      ${this.error ? html`<p role="alert" class="error">${this.error} <button @click=${() => this.refresh()}>Refresh</button></p>` : nothing}
      <div class="split" data-selected=${!!d} aria-busy=${this.loading}>
        <div
          class="invoices"
          aria-label="Purchases"
          @scroll=${(event: Event) => {
            const list = event.currentTarget as HTMLElement;
            if (list.scrollTop + list.clientHeight >= list.scrollHeight - 80)
              this.loadMore();
          }}
        >
          ${page?.items.map((r) => html`<button class="invoice" ?disabled=${locked} aria-pressed=${r.id === this.selected} @click=${() => this.select(r.id)}><strong>${r.title}</strong><span>${[r.purchased_on, r.purchase_price].filter(Boolean).join(" · ")}</span><small>${r.library_title ? [r.library_title, r.library_year].filter(Boolean).join(" · ") : "Unlinked"}${r.needs_review ? ` · ${r.reason}` : ""}</small></button>`)}
          ${!page?.items.length ? html`<p class="muted">${this.loading ? "Loading purchases…" : "No purchases in this selection."}</p>` : nothing}
        </div>
        <div class="inspector" aria-label="Purchase details" ?inert=${locked}>
          ${d ? this.inspector(d) : html`<p class="muted">Select a purchase to inspect its Library association.</p>`}
        </div>
      </div>
      ${
        page
          ? html`<footer class="pager">
              <span
                >${page.items.length ? `${page.offset + 1}–${page.offset + page.items.length} of ${page.counts[this.status]}` : "0 purchases"}
                · ${d ? 1 : 0} selected · Revision ${page.revision}</span
              >
              ${
                this.pageSize === "all"
                  ? page.items.length < page.counts[this.status]
                    ? html`<button
                        ?disabled=${locked || !!this.error}
                        @click=${this.loadMore}
                      >
                        Load more purchases
                      </button>`
                    : nothing
                  : html`<button
                        ?disabled=${locked || !page.offset}
                        @click=${() => {
                          this.selected = undefined;
                          void this.load(
                            Math.max(0, page.offset - page.limit),
                            page.revision,
                          );
                        }}
                      >
                        Previous</button
                      ><button
                        ?disabled=${locked || page.offset + page.items.length >= page.counts[this.status]}
                        @click=${() => {
                          this.selected = undefined;
                          void this.load(
                            page.offset + page.limit,
                            page.revision,
                          );
                        }}
                      >
                        Next
                      </button>`
              }
            </footer>`
          : nothing
      }
      ${
        this.review && d
          ? html`<kaleidescape-purchase-repair
              .client=${this.client}
              .scope=${this.scope}
              .row=${d.record}
              .token=${d.token}
              .initialReview=${this.review}
              @repair-busy=${(e: CustomEvent<boolean>) => {
                this.busy = e.detail;
                this.notify(e.detail);
              }}
              @repair-cancel=${() => {
                this.review = undefined;
                this.requestUpdate();
              }}
              @repair-complete=${() => {
                this.review = undefined;
                this.busy = false;
                this.notify(false);
                this.dispatchEvent(
                  new CustomEvent("database-changed", {
                    bubbles: true,
                    composed: true,
                  }),
                );
                void this.refresh();
              }}
            ></kaleidescape-purchase-repair>`
          : nothing
      }`;
  }
}
if (!customElements.get("kaleidescape-purchase-workspace"))
  customElements.define("kaleidescape-purchase-workspace", PurchaseWorkspace);
