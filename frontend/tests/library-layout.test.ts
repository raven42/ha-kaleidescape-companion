/** Layout observers are simulated; these checks do not launch a browser. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../src/library/library";
import type { KaleidescapeLibrary } from "../src/library/library";
import type { LibraryPage } from "../src/core/api";
import { FixtureTransport, info, libraryTitle } from "./fixture";

let element: KaleidescapeLibrary;
let transport: FixtureTransport;
let observers: Map<Element, ResizeObserverCallback>;
const root = () => element.shadowRoot!;
const calls = () =>
  transport.calls.filter((call) => call.type.endsWith("/library/list"));
function button(label: string) {
  return [...root().querySelectorAll<HTMLButtonElement>("button")].find(
    (item) => item.textContent!.trim() === label,
  )!;
}
async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await element.updateComplete;
}
function pageSize(value: string) {
  const control = root().querySelector<HTMLInputElement>(
    '[name="library_page_size"]',
  )!;
  control.value = value;
  control.dispatchEvent(new Event("change", { bubbles: true }));
}
function resize(width: number) {
  const grid = root().querySelector(".cover-grid")!;
  observers.get(grid)!(
    [{ target: grid, contentRect: { width } } as ResizeObserverEntry],
    {} as ResizeObserver,
  );
}
async function titles(count: number) {
  transport.libraryTitles = Array.from({ length: count }, (_, index) =>
    libraryTitle({
      id: index.toString(16).padStart(64, "0"),
      title: `Fictional movie ${String(index).padStart(4, "0")}`,
    }),
  );
  button("Refresh cached data").click();
  await flush();
}
beforeEach(async () => {
  observers = new Map();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        observers.set(target, this.callback);
      }
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  transport = new FixtureTransport();
  element = document.createElement(
    "kaleidescape-library",
  ) as KaleidescapeLibrary;
  element.client = transport.client();
  element.scope = { ...info, library_enabled: true };
  document.body.append(element);
  await flush();
});
afterEach(() => {
  element.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("uses whole rows and reanchors paging when the viewport column count changes", async () => {
  await titles(230);
  root()
    .querySelector<HTMLInputElement>(
      'input[name="library_view"][value="covers"]',
    )!
    .click();
  await flush();
  resize(1228); // Eight 150px covers with seven 4px gaps.
  await vi.waitFor(() =>
    expect(calls().at(-1)!.filters).toMatchObject({ limit: 96, offset: 0 }),
  );
  await flush();
  expect(root().querySelectorAll(".cover-tile")).toHaveLength(96);
  button("Next").click();
  await flush();
  button("Next").click();
  await flush();
  expect(calls().at(-1)!.filters).toMatchObject({ limit: 96, offset: 192 });
  resize(1074); // Seven columns: the page containing title 96 starts at 49.
  await vi.waitFor(() =>
    expect(calls().at(-1)!.filters).toMatchObject({ limit: 98, offset: 98 }),
  );
  await flush();
  expect(root().querySelectorAll(".cover-tile")).toHaveLength(98);
  expect(root().textContent).toContain("Fictional movie 0192");
  expect(root().querySelector(".cover-grid")!.getAttribute("style")).toContain(
    "--cover-columns: 7",
  );
  button("Next").click();
  await flush();
  expect(calls().at(-1)!.filters).toMatchObject({ limit: 98, offset: 196 });
});

it("recomputes complete rows for cover-size and page-size changes, capped at 1000", async () => {
  await titles(1100);
  root()
    .querySelector<HTMLInputElement>(
      'input[name="library_view"][value="covers"]',
    )!
    .click();
  await flush();
  resize(1228);
  await vi.waitFor(
    () => expect(calls().at(-1)!.filters).toMatchObject({ limit: 96 }),
    { timeout: 5000 },
  );
  const slider = root().querySelector<HTMLInputElement>('[name="cover_size"]')!;
  slider.value = "90";
  slider.dispatchEvent(new Event("input", { bubbles: true }));
  await vi.waitFor(
    () => expect(calls().at(-1)!.filters).toMatchObject({ limit: 91 }),
    { timeout: 5000 },
  );
  pageSize("1000");
  await vi.waitFor(
    () => expect(calls().at(-1)!.filters).toMatchObject({ limit: 988 }),
    { timeout: 10000 },
  );
  await flush();
  expect(root().querySelectorAll(".cover-tile")).toHaveLength(988);
  expect(root().querySelector(".cover-grid")?.getAttribute("style")).toContain(
    "13",
  );
  expect(root().querySelector(".library-footer")?.textContent).not.toContain(
    "covers per row",
  );
  root()
    .querySelector<HTMLInputElement>(
      'input[name="library_view"][value="list"]',
    )!
    .click();
  await vi.waitFor(
    () => expect(calls().at(-1)!.filters).toMatchObject({ limit: 1000 }),
    { timeout: 10000 },
  );
  await flush();
  expect(root().querySelectorAll("tbody tr")).toHaveLength(1000);
}, 20000);

it("paginates 1000 list entries and rejects invalid page targets without a request", async () => {
  await titles(1002);
  const artwork = vi.spyOn(element.client!, "libraryArtwork");
  pageSize("1000");
  await vi.waitFor(
    () => expect(root().querySelectorAll("tbody tr")).toHaveLength(1000),
    { timeout: 10000 },
  );
  button("Next").click();
  await flush();
  expect(calls().at(-1)!.filters).toMatchObject({ limit: 1000, offset: 1000 });
  expect(root().querySelectorAll("tbody tr")).toHaveLength(2);
  expect(button("Next").disabled).toBe(true);
  button("Previous").click();
  await flush();
  expect(root().querySelectorAll("tbody tr")).toHaveLength(1000);
  const count = calls().length;
  vi.spyOn(HTMLInputElement.prototype, "reportValidity").mockReturnValue(false);
  for (const invalid of ["1001", "0", "2.5", ""]) pageSize(invalid);
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(calls()).toHaveLength(count);
  expect(artwork).not.toHaveBeenCalled();
}, 20000);

it("shows only actual remaining titles on the final cover page, with no duplicates", async () => {
  await titles(99);
  root()
    .querySelector<HTMLInputElement>(
      'input[name="library_view"][value="covers"]',
    )!
    .click();
  await flush();
  resize(1228);
  await vi.waitFor(() =>
    expect(calls().at(-1)!.filters).toMatchObject({ limit: 96 }),
  );
  await flush();
  const first = [...root().querySelectorAll(".cover-tile")].map((item) =>
    item.getAttribute("aria-label"),
  );
  button("Next").click();
  await flush();
  const final = [...root().querySelectorAll(".cover-tile")].map((item) =>
    item.getAttribute("aria-label"),
  );
  expect(final).toHaveLength(3);
  expect(new Set([...first, ...final]).size).toBe(99);
  expect(button("Next").disabled).toBe(true);
  pageSize("25");
  await vi.waitFor(() =>
    expect(calls().at(-1)!.filters).toMatchObject({ limit: 24 }),
  );
});

it("ignores a stale resized page and cancels pending layout work on unmount", async () => {
  await titles(230);
  root()
    .querySelector<HTMLInputElement>(
      'input[name="library_view"][value="covers"]',
    )!
    .click();
  await flush();
  let resolve!: (page: LibraryPage) => void;
  const client = element.client!;
  const list = vi.spyOn(client, "libraryList").mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  resize(1228);
  await vi.waitFor(() =>
    expect(list.mock.calls.at(-1)?.[1]).toMatchObject({ limit: 96 }),
  );
  resize(1074);
  await vi.waitFor(() =>
    expect(calls().at(-1)!.filters).toMatchObject({ limit: 98 }),
  );
  await flush();
  expect(root().querySelectorAll(".cover-tile")).toHaveLength(98);
  resolve({
    items: [libraryTitle({ title: "Stale resized reply" })],
    total: 230,
    offset: 0,
    limit: 96,
    has_more: true,
    revision: 5,
    facets: {},
    truncated_facets: [],
  });
  await flush();
  expect(root().textContent).not.toContain("Stale resized reply");
  resize(766);
  const count = calls().length;
  element.remove();
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(calls()).toHaveLength(count);
});

it("coalesces rapid layout changes and cancels a resize that returns to the current page size", async () => {
  await titles(230);
  root()
    .querySelector<HTMLInputElement>(
      'input[name="library_view"][value="covers"]',
    )!
    .click();
  await flush();
  const before = calls().length;
  for (const width of [1228, 1074, 920, 766]) resize(width);
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(calls()).toHaveLength(before);
  resize(1228);
  resize(1074);
  await vi.waitFor(() =>
    expect(calls().at(-1)!.filters).toMatchObject({ limit: 98 }),
  );
  expect(calls()).toHaveLength(before + 1);
});

it("keeps the visible covers, scroll and list request stable while browsing toolbar controls", async () => {
  await titles(3000);
  root()
    .querySelector<HTMLInputElement>(
      'input[name="library_view"][value="covers"]',
    )!
    .click();
  await flush();
  for (const [width, columns] of [
    [1228, 8],
    [764, 4],
    [390, 2],
    [320, 2],
  ]) {
    resize(width);
    await vi.waitFor(() =>
      expect(
        root().querySelector(".cover-grid")?.getAttribute("style"),
      ).toContain(`--cover-columns: ${columns}`),
    );
  }
  await vi.waitFor(() =>
    expect(calls().at(-1)?.filters).toMatchObject({ limit: 100 }),
  );
  await flush();
  const results = root().querySelector<HTMLElement>(".library-results")!;
  const first = results.querySelector(".cover-tile")!;
  const initialCalls = calls().length;
  const renderMovies = vi.spyOn(
    element as unknown as { renderMovies(): unknown },
    "renderMovies",
  );
  results.scrollTop = 540;
  const click = (selector: string) =>
    root().querySelector<HTMLButtonElement>(selector)!.click();
  click("#library-search-button");
  await flush();
  expect(root().activeElement).toBe(
    root().querySelector('[name="library_query"]'),
  );
  root().activeElement!.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      composed: true,
    }),
  );
  await flush();
  expect(root().activeElement?.id).toBe("library-search-button");
  click('[aria-controls="library-sort"]');
  await flush();
  expect(root().activeElement?.getAttribute("name")).toBe("library_sort");
  click('[aria-controls="library-more"]');
  await flush();
  expect(root().querySelector<HTMLElement>("#library-sort")!.hidden).toBe(true);
  expect(root().querySelector<HTMLElement>("#library-more")!.hidden).toBe(
    false,
  );
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  await flush();
  expect(root().activeElement?.getAttribute("aria-controls")).toBe(
    "library-more",
  );
  click("#app-menu-button");
  await flush();
  results.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, composed: true }),
  );
  await flush();
  expect(root().querySelector<HTMLElement>("nav")!.hidden).toBe(true);
  expect(results.querySelector(".cover-tile")).toBe(first);
  expect(results.scrollTop).toBe(540);
  expect(renderMovies).not.toHaveBeenCalled();
  expect(calls()).toHaveLength(initialCalls);
  (first as HTMLButtonElement).click();
  await flush();
  root()
    .querySelector<HTMLButtonElement>('#title-dialog [aria-label="Close"]')!
    .click();
  await flush();
  expect(results.scrollTop).toBe(540);
  expect(results.querySelector(".cover-tile")).toBe(first);
});
