import { journalButton, journalPage } from "./journal-helpers";
/** Shared views stay mounted across administrator presentation changes. */
import { afterEach, expect, it, vi } from "vitest";
import "../src/ui/panel";
import type { KaleidescapePanel } from "../src/ui/panel";
import { FixtureTransport, info } from "./fixture";

let panel: KaleidescapePanel;
const root = () => panel.shadowRoot!;
const toggle = () =>
  root().querySelector<HTMLButtonElement>(
    '[role="switch"][aria-label="Advanced view"]',
  )!;
function clickMode() {
  const button = toggle();
  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      composed: true,
      pointerType: "mouse",
    }),
  );
  button.focus();
  button.click();
}
async function mount(transport: FixtureTransport, reader = false) {
  history.replaceState(null, "", "?companion_page=journal");
  panel = document.createElement("kaleidescape-panel") as KaleidescapePanel;
  const client = transport.client();
  if (reader)
    vi.spyOn(client, "info").mockResolvedValue({
      entries: [
        {
          ...info,
          library_enabled: true,
          permissions: { read: true, edit: false, export: false },
        },
      ],
    });
  panel.client = client;
  document.body.append(panel);
  await vi.waitFor(() =>
    expect(
      root().querySelector(reader ? "kaleidescape-reader" : '[role="switch"]'),
    ).toBeTruthy(),
  );
  if (!reader) await vi.waitFor(() => expect(toggle().disabled).toBe(false));
}
async function basicLibrary() {
  return vi.waitFor(() => {
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    const library = root().querySelector("kaleidescape-library")!;
    expect(
      library?.shadowRoot
        ?.querySelector('[aria-current="page"]')
        ?.textContent?.trim(),
    ).toBe("Library");
    return library;
  });
}
afterEach(() => {
  panel?.remove();
  vi.restoreAllMocks();
  history.replaceState(null, "", "/");
});

it("keeps the Journal menu, selected viewing and list in place while updating management access", async () => {
  const transport = new FixtureTransport();
  await mount(transport);
  journalButton(root(), "More Journal actions")!.click();
  const menu = root().querySelector<HTMLElement>("#journal-more")!;
  await vi.waitFor(() => expect(menu.hidden).toBe(false));
  const selected = await vi.waitFor(() => {
    const row = root().querySelector('[data-id][aria-current="true"]');
    expect(row).toBeTruthy();
    expect(journalButton(root(), "Edit viewing")).toBeTruthy();
    return row;
  });
  const switchButton = toggle();
  const reads = () =>
    transport.calls.filter(
      (c) =>
        c.type.endsWith("/journal/list") || c.type.endsWith("/journal/info"),
    ).length;
  const before = reads();
  for (const advanced of [false, true]) {
    clickMode();
    await vi.waitFor(() => {
      expect(transport.interfacePreferences.advanced_view).toBe(advanced);
      expect(toggle().getAttribute("aria-checked")).toBe(String(advanced));
    });
    expect(menu.isConnected && !menu.hidden).toBe(true);
    expect(root().activeElement).toBe(switchButton);
    expect(toggle()).toBe(switchButton);
    expect(toggle().querySelector(".mode-label")?.textContent).toBe(
      advanced ? "Advanced" : "Basic",
    );
    expect(root().querySelector("header h1")?.textContent).toBe("Journal");
    expect(root().querySelector("[role=tablist]")).toBeNull();
    expect(root().querySelector('[data-id][aria-current="true"]')).toBe(
      selected,
    );
    expect(!!journalButton(root(), "Add viewing")).toBe(advanced);
    expect(!!journalButton(root(), "Edit viewing")).toBe(advanced);
    expect(!!journalPage(root(), "database")).toBe(advanced);
    expect(!!journalPage(root(), "settings")).toBe(advanced);
    expect(reads()).toBe(before);
  }
});

it("keeps Library results mounted and updates its warning badges and open More menu", async () => {
  const transport = new FixtureTransport();
  transport.libraryTitles[0].scraper_conflict = true;
  transport.options.library_enabled = true;
  await mount(transport);
  journalPage(root(), "library")!.click();
  const inspectLibrary = async (owner: ShadowRoot, advanced: boolean) => {
    const library = await vi.waitFor(() => {
      const view = owner.querySelector("kaleidescape-library")?.shadowRoot;
      expect(view?.querySelector("#library-more")).toBeTruthy();
      return view!;
    });
    expect(owner.querySelector("header, [role=tablist]")).toBeNull();
    expect(library.querySelector("h1")?.textContent).toBe("Library");
    expect(library.querySelector("img.app-brand")).toBeTruthy();
    expect(
      library.querySelector('nav [aria-current="page"]')?.textContent?.trim(),
    ).toBe("Library");
    const nav = library.querySelector("nav")!;
    for (const page of ["Settings", "Database"])
      expect(nav.textContent!.includes(page)).toBe(advanced);
    if (advanced && library.querySelector<HTMLElement>("#library-more")!.hidden)
      library
        .querySelector<HTMLButtonElement>('[aria-controls="library-more"]')!
        .click();
    await vi.waitFor(() =>
      expect(library.querySelector<HTMLElement>("#library-more")!.hidden).toBe(
        false,
      ),
    );
    const slot = library.querySelector<HTMLSlotElement>(
      '#library-more slot[name="view-mode"]',
    )!;
    expect(slot.assignedElements({ flatten: true })).toContain(
      toggle().parentElement,
    );
    expect(
      library.querySelector("#library-more")!.textContent!.includes("Sync now"),
    ).toBe(advanced);
  };
  await inspectLibrary(root(), true);
  const library = root().querySelector("kaleidescape-library")!;
  await vi.waitFor(() =>
    expect(library.shadowRoot!.textContent).toContain("Voyage to Europa"),
  );
  expect(
    library.shadowRoot!.querySelector(".scraper-conflict-icon"),
  ).toBeTruthy();
  const before = transport.calls.filter((c) =>
    c.type.endsWith("library/list"),
  ).length;
  for (const advanced of [false, true]) {
    clickMode();
    await vi.waitFor(() =>
      expect(toggle().getAttribute("aria-checked")).toBe(String(advanced)),
    );
    expect(root().querySelector("kaleidescape-library")).toBe(library);
    expect(
      library.shadowRoot!.querySelector<HTMLElement>("#library-more")!.hidden,
    ).toBe(false);
    await inspectLibrary(root(), advanced);
    expect(!!library.shadowRoot!.querySelector(".scraper-conflict-icon")).toBe(
      advanced,
    );
    expect(
      transport.calls.filter((c) => c.type.endsWith("library/list")),
    ).toHaveLength(before);
  }
  library
    .shadowRoot!.querySelector("h1")!
    .dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, composed: true }),
    );
  await vi.waitFor(() =>
    expect(
      library.shadowRoot!.querySelector<HTMLElement>("#library-more")!.hidden,
    ).toBe(true),
  );
});

it("uses the marquee menu and preserves the Basic/Advanced route split", async () => {
  const transport = new FixtureTransport();
  transport.options.library_enabled = true;
  await mount(transport);
  journalPage(root(), "now-playing")!.click();
  const openMenu = async (owner: ShadowRoot) => {
    await vi.waitFor(() =>
      expect(
        owner.querySelector("kaleidescape-now-playing")?.shadowRoot,
      ).toBeTruthy(),
    );
    const marquee = owner.querySelector(
      "kaleidescape-now-playing",
    )!.shadowRoot!;
    marquee.querySelector<HTMLButtonElement>("#app-menu-button")!.click();
    await vi.waitFor(() =>
      expect(marquee.querySelector("nav")!.hidden).toBe(false),
    );
    expect(owner.querySelector("header,.page-navigation")).toBeNull();
    return marquee.querySelector("nav")!;
  };
  const adminMenu = await openMenu(root());
  expect(adminMenu.textContent).toContain("Database");
  expect(adminMenu.textContent).toContain("Settings");
  expect(adminMenu.querySelector('slot[name="view-mode"]')).toBeTruthy();
  const reads = () =>
    transport.calls.filter((c) => c.type.endsWith("/now_playing")).length;
  await vi.waitFor(() => expect(reads()).toBeGreaterThan(0));
  const before = reads();
  for (const advanced of [false, true]) {
    clickMode();
    await vi.waitFor(() =>
      expect(adminMenu.textContent!.includes("Database")).toBe(advanced),
    );
    expect(adminMenu.textContent!.includes("Settings")).toBe(advanced);
    expect(adminMenu.textContent).toContain("Library");
    expect(adminMenu.isConnected && !adminMenu.hidden).toBe(true);
    expect(reads()).toBe(before);
  }
});

it.each(["database", "settings"])(
  "returns from %s to the configured landing page in Basic mode",
  async (page) => {
    const transport = new FixtureTransport();
    transport.options.library_enabled = true;
    transport.options.default_landing_page = "library";
    await mount(transport);
    journalPage(root(), page)!.click();
    await vi.waitFor(() =>
      expect(root().querySelector(`kaleidescape-${page}`)).toBeTruthy(),
    );
    await vi.waitFor(() => expect(toggle().disabled).toBe(false));
    toggle().click();
    await basicLibrary();
    expect(root().querySelector(`kaleidescape-${page}`)).toBeNull();
    expect(new URL(location.href).searchParams.get("companion_page")).toBe(
      "library",
    );
  },
);

it("restores a saved Basic preference and never offers a mode switch to a regular user", async () => {
  const transport = new FixtureTransport();
  transport.interfacePreferences.advanced_view = false;
  await mount(transport);
  expect(root().querySelector("kaleidescape-journal")).toBeTruthy();
  expect(journalPage(root(), "settings")).toBeUndefined();
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  panel.remove();
  await mount(new FixtureTransport(), true);
  expect(root().querySelector('[role="switch"]')).toBeNull();
});

it("protects an unconfirmed control operation before leaving Advanced mode", async () => {
  await mount(new FixtureTransport());
  root()
    .querySelector("#companion-page")!
    .dispatchEvent(
      new CustomEvent("control-lock", { detail: true, bubbles: true }),
    );
  await panel.updateComplete;
  expect(toggle().disabled).toBe(true);
  toggle().click();
  expect(toggle().getAttribute("aria-checked")).toBe("true");
});

it("guards a dirty admin dialog and stays on Journal after discarding", async () => {
  const transport = new FixtureTransport();
  transport.options.library_enabled = true;
  transport.options.default_landing_page = "library";
  await mount(transport);
  const click = (label: string) => journalButton(root(), label)!.click();
  click("The Lantern Voyage");
  await vi.waitFor(() =>
    expect(
      [...root().querySelectorAll("button")].some(
        (node) => node.textContent!.trim() === "Edit viewing",
      ),
    ).toBe(true),
  );
  click("Edit viewing");
  await vi.waitFor(() =>
    expect(
      root().querySelector<HTMLDialogElement>("#journal-editor")!.open,
    ).toBe(true),
  );
  const notes = root().querySelector<HTMLTextAreaElement>('[name="notes"]')!;
  notes.value = "Fictional unsaved correction";
  notes.dispatchEvent(new Event("input", { bubbles: true }));
  window.confirm = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
  toggle().click();
  await panel.updateComplete;
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  expect(notes.value).toBe("Fictional unsaved correction");
  toggle().click();
  await vi.waitFor(() =>
    expect(toggle().getAttribute("aria-checked")).toBe("false"),
  );
  expect(root().querySelector("kaleidescape-journal")).toBeTruthy();
  expect(root().querySelector("#journal-editor")).toBeNull();
});

it("uses normal-user Library controls in Basic mode", async () => {
  const transport = new FixtureTransport();
  transport.options.library_enabled = true;
  transport.options.default_landing_page = "library";
  transport.interfacePreferences.advanced_view = false;
  await mount(transport);
  await vi.waitFor(() => expect(journalPage(root(), "library")).toBeTruthy());
  journalPage(root(), "library")!.click();
  const library = await vi.waitFor(() => {
    const value = root().querySelector("kaleidescape-library")!;
    expect(value?.shadowRoot?.textContent).toContain("Voyage to Europa");
    return value;
  });
  expect(
    library.shadowRoot!.querySelector(".scraper-conflict-icon"),
  ).toBeNull();
  expect(library.shadowRoot!.textContent).not.toContain("Sync now");
  const title = [
    ...library.shadowRoot!.querySelectorAll<HTMLButtonElement>("button"),
  ].find((node) => node.textContent!.trim() === "Voyage to Europa")!;
  title.click();
  await vi.waitFor(() =>
    expect(
      library.shadowRoot!.querySelector<HTMLDialogElement>(".movie-dialog")
        ?.open,
    ).toBe(true),
  );
  expect(
    library.shadowRoot!.querySelector(
      "kaleidescape-title-edit,kaleidescape-title-scrape",
    ),
  ).toBeNull();
});

it("removes the maintenance filter when moving to Basic and does not silently restore it", async () => {
  const transport = new FixtureTransport();
  transport.options.library_enabled = true;
  await mount(transport);
  history.pushState(
    null,
    "",
    "/kaleidescape-companion?companion_page=library&library_missing_metadata_artwork=1",
  );
  window.dispatchEvent(new Event("location-changed"));
  await vi.waitFor(() =>
    expect(
      transport.calls
        .filter((call) => call.type.endsWith("library/list"))
        .at(-1)?.filters,
    ).toMatchObject({ missing_metadata_artwork: true }),
  );
  await vi.waitFor(() => expect(toggle().disabled).toBe(false));
  toggle().click();
  const library = await basicLibrary();
  await vi.waitFor(() =>
    expect(
      library.shadowRoot!.querySelector(
        '[name="system_filter"][value="missing_metadata"]',
      ),
    ).toBeNull(),
  );
  await vi.waitFor(() =>
    expect(
      transport.calls
        .filter((call) => call.type.endsWith("library/list"))
        .at(-1)?.filters,
    ).toMatchObject({ missing_metadata_artwork: false }),
  );
  expect(
    new URL(location.href).searchParams.has("library_missing_metadata_artwork"),
  ).toBe(false);
  toggle().click();
  await vi.waitFor(() =>
    expect(
      root()
        .querySelector("kaleidescape-library")
        ?.shadowRoot?.querySelector(
          '[name="system_filter"][value="missing_metadata"]',
        ),
    ).toBeTruthy(),
  );
  expect(
    transport.calls.filter((call) => call.type.endsWith("library/list")).at(-1)
      ?.filters,
  ).toMatchObject({ missing_metadata_artwork: false });
});

it("keeps a shared view when leaving a non-admin Library dialog", async () => {
  const transport = new FixtureTransport();
  transport.options.library_enabled = true;
  transport.options.default_landing_page = "journal";
  await mount(transport);
  journalPage(root(), "library")!.click();
  const library = await vi.waitFor(() => {
    const value = root().querySelector("kaleidescape-library")!;
    expect(value?.shadowRoot?.textContent).toContain("Voyage to Europa");
    return value;
  });
  [...library.shadowRoot!.querySelectorAll<HTMLButtonElement>("button")]
    .find((node) => node.textContent!.trim() === "Filters")!
    .click();
  await vi.waitFor(() =>
    expect(
      library.shadowRoot!.querySelector<HTMLDialogElement>("#filter-dialog")!
        .open,
    ).toBe(true),
  );
  toggle().click();
  expect(await basicLibrary()).toBe(library);
  expect(
    library.shadowRoot!.querySelector<HTMLDialogElement>("#filter-dialog")!
      .open,
  ).toBe(true);
});
