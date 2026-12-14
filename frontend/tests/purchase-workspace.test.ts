import { afterEach, expect, it, vi } from "vitest";
import "../src/ui/database";
import type { KaleidescapeDatabase } from "../src/ui/database";
import type { PurchaseQueue, PurchaseTarget } from "../src/core/api";
import { FixtureTransport, info } from "./fixture";

const transport = () => new FixtureTransport();
function button(root: ParentNode, name: string) {
  return [...root.querySelectorAll<HTMLButtonElement>("button")].find(
    (node) => node.textContent?.trim() === name,
  )!;
}
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it("opens reconciliation by default and remembers the selected workspace", async () => {
  const t = transport();
  const db = document.createElement(
    "kaleidescape-database",
  ) as KaleidescapeDatabase;
  db.client = t.client();
  db.scope = info;
  document.body.append(db);
  const root = db.shadowRoot!;
  await vi.waitFor(() =>
    expect(root.querySelector("kaleidescape-purchase-workspace")).toBeTruthy(),
  );
  expect(button(root, "Reconciliation").getAttribute("aria-pressed")).toBe(
    "true",
  );
  expect(t.calls.some((c) => c.type.endsWith("/database/inspect"))).toBe(false);
  root
    .querySelector<HTMLButtonElement>('[aria-controls="database-more"]')!
    .click();
  await db.updateComplete;
  expect(button(root, "Batch reconcile purchases")).toBeUndefined();
  button(root, "Database options").click();
  await vi.waitFor(() =>
    expect(
      root.querySelector<HTMLDialogElement>("#database-options")!.open,
    ).toBe(true),
  );
  const limit = root.querySelector<HTMLSelectElement>(
    '[name="database_limit"]',
  )!;
  for (const [choice, size] of [
    ["10", 10],
    ["all", 100],
  ] as const) {
    limit.value = choice;
    limit.dispatchEvent(new Event("change"));
    await vi.waitFor(() =>
      expect(
        t.calls.filter((c) => c.type.endsWith("/purchases/queue")).at(-1)
          ?.limit,
      ).toBe(size),
    );
  }
  expect(t.calls.some((c) => c.type.endsWith("/database/inspect"))).toBe(false);
  root.querySelector<HTMLDialogElement>("#database-options")!.close();
  button(root, "Records").click();
  await vi.waitFor(() =>
    expect(t.databasePreferences.workspace).toBe("records"),
  );
  expect(root.querySelector("kaleidescape-database-search")).toBeTruthy();
  await vi.waitFor(() =>
    expect(button(root, "Reconciliation").disabled).toBe(false),
  );
  button(root, "Reconciliation").click();
  await vi.waitFor(() =>
    expect(t.databasePreferences.workspace).toBe("reconciliation"),
  );
});

it("compares exact versions and requires confirmation before applying a direct relink", async () => {
  const client = transport().client();
  const current: PurchaseTarget = {
    id: "a".repeat(64),
    title: "Glass Harbor",
    year: 1988,
    edition: "HD",
    available: 1,
    source_id: "b".repeat(64),
    source_group: "harbor-1988",
    source_handle: "old",
    runtime_minutes: 96,
    directors: ["Fictional Director"],
    artwork_key: null,
  };
  const proposed = {
    ...current,
    id: "c".repeat(64),
    year: 2025,
    source_group: "harbor-2025",
    source_handle: "new",
  };
  const record = {
    id: "d".repeat(64),
    title: "Glass Harbor (2025)",
    library_id: current.id,
    purchased_on: "2025-12-01",
    purchase_price: "$9.99",
    retail_price: "$19.99",
    order_id: "ORDER-7",
    href: null,
  };
  const row = {
    ...record,
    library_title: current.title,
    library_year: 1988,
    needs_review: true,
    reason: "Evidence points to a different scanned Library version.",
  };
  const detail: NonNullable<PurchaseQueue["detail"]> = {
    record,
    token: "e".repeat(64),
    release_year: 2025,
    kind: "title_year",
    current,
    suggested: proposed,
    needs_review: true,
    reason: row.reason,
    origin: "Origin unknown",
    history: [],
    more_history: false,
  };
  const queue = vi
    .spyOn(client, "purchaseQueue")
    .mockImplementation(async (_, filters) => ({
      counts: { review: 1, linked: 1, unmatched: 0 },
      revision: 17,
      offset: 0,
      limit: 40,
      items: [row],
      detail: filters.purchase_id ? detail : null,
    }));
  const search = vi
    .spyOn(client, "purchaseTargets")
    .mockResolvedValue({ items: [proposed], more: false });
  const preview = vi.spyOn(client, "previewPurchaseRepair").mockResolvedValue({
    plan_id: "review",
    revision: 17,
    action: "associate",
    before: record,
    after: { ...record, library_id: proposed.id },
    before_library: { ...current },
    after_library: { ...proposed },
    totals_change: [],
    expires_in: 600,
  });
  const apply = vi
    .spyOn(client, "applyPurchaseRepair")
    .mockResolvedValue({ revision: 18, event_id: "event" });
  const db = document.createElement(
    "kaleidescape-database",
  ) as KaleidescapeDatabase;
  db.client = client;
  db.scope = info;
  document.body.append(db);
  await vi.waitFor(() => expect(queue).toHaveBeenCalled());
  const root = db.shadowRoot!.querySelector(
    "kaleidescape-purchase-workspace",
  )!.shadowRoot!;
  root.querySelector<HTMLButtonElement>(".invoice")!.click();
  await vi.waitFor(() => expect(root.textContent).toContain("Origin unknown"));
  const input = root.querySelector<HTMLInputElement>(
    '[aria-label="Search Library versions"]',
  )!;
  input.value = "Harbor";
  input.dispatchEvent(new Event("input"));
  input.form!.dispatchEvent(new Event("submit", { cancelable: true }));
  await vi.waitFor(() =>
    expect(search).toHaveBeenCalledWith(info, "Harbor", 17),
  );
  button(root, "Review link").click();
  await vi.waitFor(() =>
    expect(preview).toHaveBeenCalledWith(
      info,
      "associate",
      record.id,
      detail.token,
      { library_id: proposed.id },
      17,
    ),
  );
  await vi.waitFor(() =>
    expect(
      root.querySelector("kaleidescape-purchase-repair")?.shadowRoot,
    ).toBeTruthy(),
  );
  const dialog = root.querySelector(
    "kaleidescape-purchase-repair",
  )!.shadowRoot!;
  expect(dialog.textContent).toContain("1988");
  expect(dialog.textContent).toContain("2025");
  expect(apply).not.toHaveBeenCalled();
  expect(button(dialog, "Apply reviewed change").disabled).toBe(true);
  dialog.querySelector<HTMLInputElement>('[type="checkbox"]')!.click();
  await vi.waitFor(() =>
    expect(button(dialog, "Apply reviewed change").disabled).toBe(false),
  );
  button(dialog, "Apply reviewed change").click();
  await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
  expect(queue.mock.calls.at(-1)?.[1].purchase_id).toBe(record.id);
});
