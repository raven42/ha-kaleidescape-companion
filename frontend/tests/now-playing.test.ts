import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../src/playback/now-playing";
import type { KaleidescapeNowPlaying } from "../src/playback/now-playing";
import type { DeviceControls } from "../src/playback/controls";
import { ApiError, type NowPlayingPlayer } from "../src/core/api";
import { FixtureTransport, info, libraryTitle, playing } from "./fixture";

let element: KaleidescapeNowPlaying;
let transport: FixtureTransport;
const content = () => element.shadowRoot!.textContent!.replace(/\s+/g, " ");
const refresh = () =>
  element
    .shadowRoot!.querySelector<HTMLButtonElement>(
      '[aria-label="Refresh playback and player state"]',
    )!
    .click();
const flush = async () => {
  await Promise.resolve();
  await element.updateComplete;
  await Promise.resolve();
};
beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fictional-cover");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  transport = new FixtureTransport();
  element = document.createElement(
    "kaleidescape-now-playing",
  ) as KaleidescapeNowPlaying;
  element.client = transport.client();
  element.scope = info;
  element.marquee = true;
});
afterEach(() => {
  element.remove();
  vi.useRealTimers();
});
async function details() {
  element.shadowRoot!.querySelector<HTMLDetailsElement>(".more-movie")!.open =
    true;
  element
    .shadowRoot!.querySelector<HTMLButtonElement>('[role="tab"]:nth-child(3)')!
    .click();
  await flush();
}
async function mount(player?: NowPlayingPlayer) {
  transport.players = player ? [player] : [];
  document.body.append(element);
  await flush();
  // The nested remote reads its selected player and readiness after the first render.
  await vi.advanceTimersByTimeAsync(0);
  await flush();
}
it("shows source/session context as text and keeps progress unavailable without a position", async () => {
  await mount(
    playing({
      title: "<script>fictional</script>",
      play_status: "forward",
      location: "credits",
    }),
  );
  expect(content()).toContain("<script>fictional</script>");
  expect(content()).toContain("Scanning forward");
  await details();
  expect(content()).toContain("Credits");
  expect(content()).toContain("10.00 min counted");
  expect(
    element.shadowRoot!.querySelector("script,iframe,progress"),
  ).toBeNull();
  expect(
    element.shadowRoot!.querySelectorAll(".player-actions button"),
  ).toHaveLength(3);
  expect(
    element.shadowRoot!.querySelector('[aria-label="Open remote"]'),
  ).not.toBeNull();
  expect(
    transport.calls.every(
      (call) =>
        call.type.endsWith("/now_playing") ||
        call.type.endsWith("/control/info") ||
        call.type.endsWith("/ui/preferences/get"),
    ),
  ).toBe(true);
});
it("shows live elapsed and remaining time, freezing while paused", async () => {
  vi.setSystemTime(new Date("2026-10-26T19:00:10Z"));
  await mount(
    playing({
      position_seconds: 120,
      duration_seconds: 600,
      position_updated_at: "2026-10-26T19:00:00Z",
    }),
  );
  expect(content()).toContain("0:02:10");
  expect(content()).toContain("−0:07:50");
  expect(content()).toContain("22% completed");
  expect(content()).toContain("Ends at");
  const metadata = element.shadowRoot!.querySelector(".timeline-meta")!;
  expect(
    [...metadata.children].map((item) => item.textContent?.trim()),
  ).toEqual([
    "22% completed",
    expect.stringMatching(/^Ends at /),
    "0:10:00 total",
  ]);
  expect(element.shadowRoot!.querySelector("progress")?.value).toBe(130);
  await vi.advanceTimersByTimeAsync(1000);
  await flush();
  expect(element.shadowRoot!.querySelector("progress")?.value).toBe(131);
  transport.players = [
    playing({
      play_status: "paused",
      position_seconds: 150,
      duration_seconds: 600,
      position_updated_at: "2026-10-26T19:00:00Z",
    }),
  ];
  refresh();
  await flush();
  await vi.advanceTimersByTimeAsync(1000);
  expect(element.shadowRoot!.querySelector("progress")?.value).toBe(150);
  expect(content()).not.toContain("Ends at");
});

it("gates transport on a matching player and forwards Replay through controls", async () => {
  transport.options.control_enabled = true;
  transport.options.control_player = "fictional-control";
  await mount(
    playing({ position_seconds: 100, control_player_id: "fictional-control" }),
  );
  await flush();
  const controls = element.shadowRoot!.querySelector<DeviceControls>(
    "kaleidescape-device-controls",
  )!;
  await controls.updateComplete;
  await flush();
  const send = vi.spyOn(controls, "transport").mockResolvedValue(undefined);
  const button = element.shadowRoot!.querySelector<HTMLButtonElement>(
    '[aria-label="Replay 15 seconds"]',
  )!;
  expect(button.disabled).toBe(false);
  button.click();
  expect(send).toHaveBeenCalledWith("replay", "fictional-control", false);
  transport.players = [
    playing({ position_seconds: 100, control_player_id: null }),
  ];
  refresh();
  await flush();
  expect(
    element.shadowRoot!.querySelector<HTMLButtonElement>(
      '[aria-label="Replay 15 seconds"]',
    )!.disabled,
  ).toBe(true);
});

it("shows exact movie metadata in tabs and keeps chapter controls together", async () => {
  await mount(
    playing({
      movie: {
        year: 2024,
        rating: "PG-13",
        duration_seconds: 6000,
        genres: ["Adventure"],
        formats: ["4K", "HDR10"],
        edition: "4K",
        synopsis: "A fictional story",
        actors: ["A. Actor"],
        directors: ["B. Director"],
        writers: [],
        producers: [],
        studios: [],
      },
    }),
  );
  expect(content()).toContain("2024 · PG-13 · 2h 0m");
  expect(content()).toContain("Adventure");
  expect(content()).toContain("A fictional story");
  expect(element.shadowRoot!.querySelector('[aria-label="4K"]')).not.toBeNull();
  element
    .shadowRoot!.querySelector<HTMLButtonElement>('[role="tab"]:nth-child(2)')!
    .click();
  await flush();
  expect(content()).toContain("A. Actor");
  const labels = [
    ...element.shadowRoot!.querySelectorAll(".transport button"),
  ].map((button) => button.getAttribute("aria-label"));
  expect(labels).toEqual([
    "Replay 15 seconds",
    "Previous chapter",
    "Pause",
    "Next chapter",
    "Stop",
  ]);
});

it("offers power on in standby through the selected player", async () => {
  transport.options.control_enabled = true;
  transport.options.control_player = "fictional-control";
  await mount(
    playing({
      play_status: "stopped",
      power_state: "standby",
      control_player_id: "fictional-control",
    }),
  );
  await flush();
  const controls = element.shadowRoot!.querySelector<DeviceControls>(
    "kaleidescape-device-controls",
  )!;
  await controls.updateComplete;
  await flush();
  const send = vi.spyOn(controls, "transport").mockResolvedValue(undefined);
  const button = element.shadowRoot!.querySelector<HTMLButtonElement>(
    '[aria-label="Power on"]',
  )!;
  expect(button.disabled).toBe(false);
  button.click();
  expect(send).toHaveBeenCalledWith("power_on", "fictional-control", false);
  expect(
    element.shadowRoot!.querySelector('[aria-label="Play/Pause"]'),
  ).toBeNull();
});

it("handles unconfigured, idle, unavailable, and degraded recording snapshots", async () => {
  await mount();
  expect(content()).toContain("Current player status is unavailable");
  transport.players = [playing({ available: false })];
  refresh();
  await flush();
  expect(content()).toContain("Player unavailable");
  expect(content()).not.toContain("The Lantern Voyage");
  transport.players = [
    playing({ play_status: "stopped", recording_paused: true }),
  ];
  refresh();
  await flush();
  expect(content()).toContain("Ready to Play");
  expect(
    element.shadowRoot!.querySelector(".movie-tabs, .transport, progress"),
  ).toBeNull();
  transport.players = [playing({ recording_error: "storage_error" })];
  refresh();
  await flush();
  await details();
  expect(content()).toContain("Journaling needs attention");
});
it("explains ignored trailers and unknown runtime while leaving playback visible", async () => {
  await mount(
    playing({
      title: "Fictional trailer",
      duration_seconds: 120,
      session: null,
      recording_exclusion: "below_minimum_runtime",
      minimum_runtime_minutes: 10,
    }),
  );
  expect(content()).toContain("Fictional trailer");
  await details();
  expect(content()).toContain(
    "Not journaling: runtime is below the minimum of 10 minutes",
  );
  expect(content()).not.toContain("This session");
  transport.players = [
    playing({
      duration_seconds: null,
      session: null,
      recording_exclusion: "runtime_unknown",
    }),
  ];
  refresh();
  await flush();
  expect(content()).toContain("Waiting for a known runtime before journaling");
  transport.players = [
    playing({ minimum_runtime_minutes: 0, duration_seconds: null }),
  ];
  refresh();
  await flush();
  expect(content()).toContain("Journaling enabled");
});
it("polls only while attached and visible, then refreshes on return", async () => {
  await mount(playing());
  const observations = () =>
    transport.calls.filter((call) => call.type.endsWith("/now_playing"));
  expect(observations()).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(5000);
  expect(observations()).toHaveLength(2);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(20000);
  expect(observations()).toHaveLength(2);
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  await flush();
  expect(observations()).toHaveLength(3);
  element.remove();
  await vi.advanceTimersByTimeAsync(20000);
  expect(observations()).toHaveLength(3);
});
it("ignores old snapshots after switching dataset/client", async () => {
  let resolve!: (value: { players: NowPlayingPlayer[] }) => void;
  vi.spyOn(element.client!, "nowPlaying").mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  await mount(playing());
  const other = new FixtureTransport();
  other.players = [playing({ title: "Different connection" })];
  element.client = other.client();
  element.scope = { ...info, dataset_id: "different-dataset" };
  await flush();
  await flush();
  resolve({ players: [playing()] });
  await flush();
  expect(content()).toContain("Different connection");
  expect(content()).not.toContain("The Lantern Voyage");
});
it("clears denied data and stops automatic retries until an explicit refresh", async () => {
  await mount(playing());
  transport.failure = "unauthorized";
  refresh();
  await flush();
  expect(content()).not.toContain("The Lantern Voyage");
  expect(content()).toContain("Now Playing access is unavailable");
  const count = transport.calls.length;
  await vi.advanceTimersByTimeAsync(20000);
  expect(transport.calls).toHaveLength(count);
  transport.failure = null;
  refresh();
  await flush();
  expect(content()).toContain("The Lantern Voyage");
});
it("uses one bounded cover fetch per image version and revokes it on movie changes/unmount", async () => {
  const artwork = vi
    .spyOn(element.client!, "artwork")
    .mockResolvedValue(new Blob(["fictional"], { type: "image/jpeg" }));
  await mount(playing({ artwork_key: "cover-a" }));
  await flush();
  expect(
    element.shadowRoot!.querySelector<HTMLImageElement>("img.poster")?.src,
  ).toBe("blob:fictional-cover");
  expect(artwork).toHaveBeenCalledWith(
    "media_player.example",
    expect.any(AbortSignal),
  );
  await vi.advanceTimersByTimeAsync(5000);
  expect(artwork).toHaveBeenCalledTimes(1);
  transport.players = [
    playing({ raw_content_id: "different", artwork_key: "cover-b" }),
  ];
  await vi.advanceTimersByTimeAsync(5000);
  expect(artwork).toHaveBeenCalledTimes(2);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:fictional-cover");
  element.remove();
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
});
it.each(["marquee", "compact card"])(
  "follows the Library cover selection during playback in the %s",
  async (layout) => {
    element.marquee = layout === "marquee";
    element.compact = layout === "compact card";
    element.scope = { ...info, library_enabled: true };
    const first = "a".repeat(64),
      replacement = "b".repeat(64);
    const player = playing({
      artwork_key: "player-thumbnail",
      movie: libraryTitle({ artwork_key: first }),
    });
    const library = vi
      .spyOn(element.client!, "libraryArtwork")
      .mockResolvedValue(new Blob(["selected Library cover"]));
    const thumbnail = vi
      .spyOn(element.client!, "artwork")
      .mockResolvedValue(new Blob(["player thumbnail"]));
    vi.mocked(URL.createObjectURL)
      .mockReturnValueOnce("blob:first-poster")
      .mockReturnValueOnce("blob:replacement-poster");
    const poster = () =>
      element.shadowRoot!.querySelector<HTMLImageElement>(".poster")?.src;

    await mount(player);
    expect(library).toHaveBeenCalledWith(
      element.scope,
      first,
      expect.any(AbortSignal),
    );
    expect(poster()).toBe("blob:first-poster");
    await observe({
      ...player,
      movie: libraryTitle({ artwork_key: replacement }),
    });
    expect(library.mock.calls.map(([, key]) => key)).toEqual([
      first,
      replacement,
    ]);
    expect(poster()).toBe("blob:replacement-poster");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:first-poster");
    expect(thumbnail).not.toHaveBeenCalled();
  },
);
it.each([
  { code: "not_found", fallback: true },
  { code: "unauthorized", fallback: false },
])(
  "handles $code from the Library cover request",
  async ({ code, fallback }) => {
    element.scope = { ...info, library_enabled: true };
    const library = vi
      .spyOn(element.client!, "libraryArtwork")
      .mockRejectedValue(new ApiError(code));
    const thumbnail = vi
      .spyOn(element.client!, "artwork")
      .mockResolvedValue(new Blob(["player thumbnail"]));
    await mount(
      playing({
        artwork_key: "player-thumbnail",
        movie: libraryTitle({ artwork_key: "a".repeat(64) }),
      }),
    );
    expect(library).toHaveBeenCalledOnce();
    expect(thumbnail).toHaveBeenCalledTimes(fallback ? 1 : 0);
    expect(!!element.shadowRoot!.querySelector(".poster")).toBe(fallback);
  },
);
it("aborts and ignores a late cover after disconnect", async () => {
  let resolve!: (blob: Blob) => void;
  const artwork = vi.spyOn(element.client!, "artwork").mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  await mount(playing({ artwork_key: "cover-a" }));
  const signal = artwork.mock.calls[0][1];
  element.remove();
  expect(signal.aborted).toBe(true);
  resolve(new Blob(["fictional"], { type: "image/jpeg" }));
  await flush();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});
it("uses the neutral stage for slow artwork and keeps the movie visible", async () => {
  vi.spyOn(element.client!, "artwork").mockImplementation(
    (_entity, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        );
      }),
  );
  await mount(playing({ artwork_key: "cover-a" }));
  await vi.advanceTimersByTimeAsync(5000);
  expect(content()).toContain("The Lantern Voyage");
  expect(element.shadowRoot!.querySelector(".poster,.backdrop")).toBeNull();
});
it("shows household artwork while withholding administrator recorder context", async () => {
  element.scope = {
    ...info,
    permissions: { read: true, edit: false, export: false },
  };
  const artwork = vi
    .spyOn(element.client!, "artwork")
    .mockResolvedValue(new Blob(["fictional"], { type: "image/jpeg" }));
  await mount(
    playing({
      artwork_key: "cover",
      content_key: "opaque-content",
      raw_content_id: undefined,
    }),
  );
  await flush();
  expect(artwork).toHaveBeenCalledOnce();
  expect(
    element.shadowRoot!.querySelector<HTMLImageElement>("img.poster")?.src,
  ).toBe("blob:fictional-cover");
  expect(content()).toContain("The Lantern Voyage");
  expect(content()).not.toContain("Journaling enabled");
  expect(content()).not.toContain("min counted");
});
it("binds snapshots and artwork to the selected player", async () => {
  element.playerId = "opaque-player";
  await mount(playing());
  expect(
    transport.calls.find((call) => call.type.endsWith("/now_playing")),
  ).toMatchObject({ player_id: "opaque-player" });
});

it("refreshes playback and control state from the header action", async () => {
  await mount(playing());
  const controls = element.shadowRoot!.querySelector<DeviceControls>(
    "kaleidescape-device-controls",
  )!;
  const controlRefresh = vi.spyOn(controls, "refresh").mockResolvedValue();
  const before = transport.calls.filter((call) =>
    call.type.endsWith("/now_playing"),
  ).length;
  refresh();
  await flush();
  expect(controlRefresh).toHaveBeenCalledOnce();
  expect(
    transport.calls.filter((call) => call.type.endsWith("/now_playing")).length,
  ).toBe(before + 1);
  expect(
    element.shadowRoot!.querySelector(
      ".player-actions [aria-label='Open remote']",
    ),
  ).not.toBeNull();
});

it("saves the card live search option and passes it to the remote", async () => {
  element.marquee = false;
  await mount(playing());
  const root = element.shadowRoot!;
  expect(
    root.querySelector('[aria-label="Now Playing options"]'),
  ).not.toBeNull();
  const options = root.querySelector<HTMLButtonElement>(
    '[aria-label="Now Playing options"]',
  )!;
  expect(options.textContent?.trim()).toBe("Options");
  expect(options.querySelector(".now-options-icon svg")).not.toBeNull();
  expect(
    options.querySelector(".now-options-icon")?.getAttribute("aria-hidden"),
  ).toBe("true");
  expect(
    root
      .querySelector(".player-actions")
      ?.lastElementChild?.getAttribute("aria-label"),
  ).toBe("Enter standby");
  options.click();
  const dialog = root.querySelector<HTMLDialogElement>("#now-playing-options")!;
  expect(dialog.open).toBe(true);
  expect(dialog.querySelector("h2")?.textContent?.trim()).toBe(
    "Now Playing options",
  );
  const toggle = dialog.querySelector<HTMLInputElement>(
    'input[type="checkbox"]',
  )!;
  expect(toggle.checked).toBe(false);
  toggle.checked = true;
  toggle.dispatchEvent(new Event("change"));
  await flush();
  expect(
    root.querySelector<DeviceControls>("kaleidescape-device-controls")!
      .liveTyping,
  ).toBe(true);
  expect(
    transport.calls.some(
      (call) =>
        call.type.endsWith("/ui/preferences/update") &&
        (call.patch as Record<string, unknown>).live_search_input === true,
    ),
  ).toBe(true);
  dialog.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click();
  expect(dialog.open).toBe(false);
});

it("saves each remote visibility option and applies it to the remote", async () => {
  await mount(playing());
  element
    .shadowRoot!.querySelector<HTMLButtonElement>("#app-menu-button")!
    .click();
  await flush();
  const root = element.shadowRoot!;
  root
    .querySelector<HTMLButtonElement>('[aria-label="Now Playing options"]')!
    .click();
  expect(
    root
      .querySelector('input[name="remote_movies"]')
      ?.parentElement?.textContent?.trim(),
  ).toBe("List");
  const keys = [
    "remote_covers",
    "remote_movies",
    "remote_collections",
    "remote_search",
    "remote_settings",
    "remote_screensaver",
    "remote_transport",
    "remote_intermission",
    "remote_collection_shortcuts",
  ];
  for (const key of keys) {
    const toggle = root.querySelector<HTMLInputElement>(
      `input[name="${key}"]`,
    )!;
    expect(toggle.checked).toBe(true);
    toggle.checked = false;
    toggle.dispatchEvent(new Event("change"));
    await flush();
    expect(
      root.querySelector<DeviceControls>("kaleidescape-device-controls")!
        .remoteVisibility[key as keyof DeviceControls["remoteVisibility"]],
    ).toBe(false);
    expect(
      transport.calls.some(
        (call) =>
          call.type.endsWith("/ui/preferences/update") &&
          (call.patch as Record<string, unknown>)[key] === false,
      ),
    ).toBe(true);
  }
});

const controlId = "fictional-control";
const selectedPlayer = (overrides: Partial<NowPlayingPlayer> = {}) =>
  playing({
    control_player_id: controlId,
    content_key: "movie-one",
    position_seconds: 120,
    ...overrides,
  });
const commandButton = (id: string) =>
  element.shadowRoot!.querySelector<HTMLButtonElement>(
    `[data-command="${id}"]`,
  )!;
const stage = () =>
  element.shadowRoot!.querySelector(".now-playing")?.getAttribute("data-state");
const playerDialog = () =>
  element
    .shadowRoot!.querySelector<DeviceControls>("kaleidescape-device-controls")!
    .shadowRoot!.querySelector<HTMLDialogElement>("dialog")!;
async function observe(player: NowPlayingPlayer) {
  transport.players = [player];
  await vi.advanceTimersByTimeAsync(5000);
  await flush();
}
function enableCommands() {
  transport.options.control_enabled = true;
  transport.options.control_player = controlId;
  const client = element.client!;
  const prepare = vi
    .spyOn(client, "controlPrepare")
    .mockImplementation(async (_scope, operation) => ({
      token: "a".repeat(64),
      operation,
      player_id: controlId,
      title: null,
      year: null,
      before: {
        title: "Fictional film",
        mode: transport.players[0]?.play_status === "stopped" ? 0 : 2,
        duration_seconds: 7200,
        position_seconds: 120,
      },
      exact_version_confirmed: false,
    }));
  const execute = vi.spyOn(client, "controlExecute").mockResolvedValue({
    outcome: "acknowledged",
    acknowledged: true,
    request_id: "fixture",
    exact_version_confirmed: false,
  });
  return { prepare, execute };
}

it("keeps standby visible after wake, then offers only navigation once Ready is confirmed", async () => {
  const { prepare, execute } = enableCommands();
  vi.spyOn(element.client!, "controlInputStatus").mockResolvedValue({
    active: false,
  });
  await mount(
    selectedPlayer({
      power_state: "standby",
      available: false,
      play_status: "playing",
    }),
  );
  expect(stage()).toBe("standby");
  const toolbar =
    element.shadowRoot!.querySelector<HTMLButtonElement>(".power")!;
  const center =
    element.shadowRoot!.querySelector<HTMLButtonElement>(".state-action")!;
  center.click();
  toolbar.click();
  await vi.advanceTimersByTimeAsync(0);
  expect(prepare.mock.calls.map(([, operation]) => operation)).toEqual([
    "power_on",
  ]);
  expect(execute).toHaveBeenCalledTimes(1);
  expect(stage()).toBe("standby");
  expect(toolbar.disabled && center.disabled).toBe(true);
  expect(
    element.shadowRoot!.querySelector(
      "progress, .transport, .poster, .movie-tabs",
    ),
  ).toBeNull();
  await observe(selectedPlayer({ play_status: "stopped", title: null }));
  expect(stage()).toBe("ready");
  expect(element.shadowRoot!.querySelector(".power")).toBe(toolbar);
  expect(element.shadowRoot!.querySelector(".transport,progress")).toBeNull();
  const pad = element.shadowRoot!.querySelector(
    ".navigation-cluster .remote-pad",
  )!;
  expect(
    [...pad.querySelectorAll("button")].map((item) => item.className),
  ).toEqual([
    "remote-up",
    "remote-left",
    "remote-select",
    "remote-right",
    "remote-down",
  ]);
  expect(pad.querySelector(".remote-select")?.textContent?.trim()).toBe(
    "Select",
  );
  const expected = [
    "up",
    "left",
    "select",
    "right",
    "down",
    "menu",
    "back",
    "movies",
    "movie_list",
    "movie_collections",
    "search",
  ];
  for (const id of expected) {
    expect(commandButton(id).disabled).toBe(false);
    commandButton(id).click();
    await vi.advanceTimersByTimeAsync(0);
  }
  expect(prepare.mock.calls.slice(1).map(([, operation]) => operation)).toEqual(
    expected,
  );
  expect(execute).toHaveBeenCalledTimes(expected.length + 1);
  playerDialog()
    .querySelector<HTMLButtonElement>('[aria-label="Close"]')!
    .click();
  toolbar.click();
  await vi.advanceTimersByTimeAsync(0);
  expect(
    element.shadowRoot!.querySelector<HTMLDialogElement>("#confirm-standby")!
      .open,
  ).toBe(false);
  expect(prepare.mock.calls.at(-1)?.[1]).toBe("power_off");
});

it("opens the Ready search keyboard and sends the entered title before selecting it on the same player", async () => {
  const { prepare, execute } = enableCommands();
  const prompt = vi
    .spyOn(element.client!, "controlInputStatus")
    .mockResolvedValueOnce({ active: false })
    .mockResolvedValue({
      active: true,
      prompt: "Search for title",
      entry: "Lan",
    });
  await mount(selectedPlayer({ play_status: "stopped", title: null }));
  commandButton("search").click();
  await vi.advanceTimersByTimeAsync(0);
  const dialog = playerDialog();
  expect(dialog.open).toBe(true);
  expect(dialog.querySelector("h2")?.textContent).toContain(
    "Search on Example Cinema",
  );
  expect(dialog.textContent).toContain("Waiting for the player’s search field");
  expect(dialog.querySelector(".remote-pad, #player-search")).toBeNull();
  expect(prompt).toHaveBeenCalledWith(info, controlId);

  await vi.advanceTimersByTimeAsync(2000);
  const input = dialog.querySelector<HTMLInputElement>("#player-search")!;
  expect(input.value).toBe("Lan");
  expect((dialog.getRootNode() as ShadowRoot).activeElement).toBe(input);
  expect(dialog.querySelector("label")?.textContent).toContain(
    "Search for title",
  );
  input.value = "Lantern";
  input.dispatchEvent(new Event("input"));
  await vi.advanceTimersByTimeAsync(500);
  expect(prepare).toHaveBeenCalledTimes(1);
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(
    prepare.mock.calls.map(([, op, , player, text]) => [op, player, text]),
  ).toEqual([
    ["search", controlId, undefined],
    ["search_text", controlId, "Lantern"],
    ["select", controlId, undefined],
  ]);
  expect(execute).toHaveBeenCalledTimes(3);
  expect(dialog.open).toBe(false);
  await vi.advanceTimersByTimeAsync(5000);
  expect(prompt).toHaveBeenCalledTimes(2);
  expect(stage()).toBe("ready");
});

it("uses the live typing preference in Ready and discards unsent edits when the dialog closes", async () => {
  const { prepare } = enableCommands();
  transport.interfacePreferences.live_search_input = true;
  vi.spyOn(element.client!, "controlInputStatus").mockResolvedValue({
    active: true,
    prompt: "Search",
  });
  await mount(selectedPlayer({ play_status: "stopped", title: null }));
  commandButton("search").click();
  await vi.advanceTimersByTimeAsync(0);
  const dialog = playerDialog();
  const input = dialog.querySelector<HTMLInputElement>("#player-search")!;
  expect(dialog.textContent).toContain("Text is sent as you type.");
  input.value = "Moon";
  input.dispatchEvent(new Event("input"));
  await vi.advanceTimersByTimeAsync(350);
  expect(prepare.mock.calls.at(-1)?.[4]).toBe("Moon");
  input.value = "Moonlight";
  input.dispatchEvent(new Event("input"));
  dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
  await vi.advanceTimersByTimeAsync(2000);
  expect(dialog.open).toBe(false);
  expect(prepare.mock.calls.map(([, op]) => op)).toEqual([
    "search",
    "search_text",
  ]);
});

it("ignores a late search prompt after playback leaves Ready", async () => {
  const { prepare } = enableCommands();
  let release!: (input: { active: boolean; prompt: string }) => void;
  const prompt = vi
    .spyOn(element.client!, "controlInputStatus")
    .mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
  await mount(selectedPlayer({ play_status: "stopped", title: null }));
  commandButton("search").click();
  await vi.advanceTimersByTimeAsync(0);
  expect(playerDialog().open).toBe(true);
  await observe(selectedPlayer());
  expect(stage()).toBe("playing");
  expect(playerDialog().open).toBe(false);
  release({ active: true, prompt: "Search" });
  await vi.advanceTimersByTimeAsync(2500);
  expect(playerDialog().querySelector("#player-search")).toBeNull();
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(prepare).toHaveBeenCalledTimes(1);
});

it("surfaces a rejected Ready search command without prompting for text", async () => {
  const { execute } = enableCommands();
  execute.mockResolvedValueOnce({
    outcome: "rejected",
    acknowledged: false,
    request_id: "fixture",
    exact_version_confirmed: false,
  });
  const prompt = vi.spyOn(element.client!, "controlInputStatus");
  await mount(selectedPlayer({ play_status: "stopped", title: null }));
  commandButton("search").click();
  await vi.advanceTimersByTimeAsync(0);
  const dialog = playerDialog();
  expect(dialog.open).toBe(false);
  expect(
    (dialog.getRootNode() as ShadowRoot).querySelector(".marquee-feedback")
      ?.textContent,
  ).toContain("The player rejected the command");
  expect(prompt).not.toHaveBeenCalled();
});

it("preserves the movie and toolbar across pause and intermission, waits for observation and stops to Ready", async () => {
  const { prepare } = enableCommands();
  const timestamp = new Date(Date.now() - 5000).toISOString();
  const movie = selectedPlayer({ position_updated_at: timestamp });
  await mount(movie);
  const hero = element.shadowRoot!.querySelector(".movie-hero");
  const pause = commandButton("pause");
  pause.click();
  pause.click();
  await vi.advanceTimersByTimeAsync(0);
  expect(stage()).toBe("playing");
  expect(pause.disabled).toBe(true);
  expect(prepare.mock.calls.map(([, op]) => op)).toEqual(["pause"]);
  await observe({ ...movie, play_status: "paused" });
  expect(stage()).toBe("paused");
  expect(content()).not.toContain("Ends at");
  expect(element.shadowRoot!.querySelector(".movie-hero")).toBe(hero);
  commandButton("resume").click();
  await vi.advanceTimersByTimeAsync(0);
  await observe({ ...movie, location: "intermission" });
  expect(stage()).toBe("intermission");
  expect(element.shadowRoot!.querySelector(".movie-hero")).toBe(hero);
  expect(content()).toContain(movie.title);
  expect(element.shadowRoot!.querySelector("progress")?.value).toBe(120);
  await vi.advanceTimersByTimeAsync(1000);
  expect(element.shadowRoot!.querySelector("progress")?.value).toBe(120);
  expect(content()).not.toContain("Ends at");
  commandButton("intermission").click();
  await vi.advanceTimersByTimeAsync(0);
  await observe(movie);
  commandButton("stop").click();
  await vi.advanceTimersByTimeAsync(0);
  expect(stage()).toBe("playing");
  await observe(selectedPlayer({ play_status: "stopped" }));
  expect(stage()).toBe("ready");
  expect(element.shadowRoot!.querySelector("progress,.movie-hero")).toBeNull();
  expect(prepare.mock.calls.map(([, op]) => op)).toEqual([
    "pause",
    "resume",
    "intermission",
    "stop",
  ]);
});

it.each(["playing", "paused", "intermission"])(
  "confirms toolbar standby for %s and rejects a changed title",
  async (state) => {
    const { prepare, execute } = enableCommands();
    const movie = selectedPlayer({
      play_status: state === "paused" ? "paused" : "playing",
      location: state === "intermission" ? state : "content",
    });
    await mount(movie);
    const power =
      element.shadowRoot!.querySelector<HTMLButtonElement>(".power")!;
    const dialog =
      element.shadowRoot!.querySelector<HTMLDialogElement>("#confirm-standby")!;
    power.click();
    expect(dialog.open).toBe(true);
    dialog.querySelector<HTMLButtonElement>("button")!.click();
    expect(execute).not.toHaveBeenCalled();
    power.click();
    await observe({
      ...movie,
      content_key: "next-movie",
      title: "Another title",
    });
    expect(dialog.open).toBe(false);
    expect(execute).not.toHaveBeenCalled();
    power.click();
    dialog.querySelector<HTMLButtonElement>(".primary")!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(prepare.mock.calls.map(([, op]) => op)).toEqual(["power_off"]);
    expect(execute).toHaveBeenCalledTimes(1);
  },
);

it("drops an old timeline on title change and synchronizes with the next position, including backward seeks", async () => {
  const timestamp = new Date().toISOString();
  const first = selectedPlayer({
    position_seconds: 600,
    position_updated_at: timestamp,
  });
  const second = { ...first, content_key: "second", title: "Second feature" };
  await mount(first);
  await observe(second);
  expect(content()).toContain("Second feature");
  expect(element.shadowRoot!.querySelector("progress")).toBeNull();
  await observe(second);
  expect(element.shadowRoot!.querySelector("progress")).toBeNull();
  await observe({
    ...second,
    position_seconds: 10,
    position_updated_at: new Date().toISOString(),
  });
  expect(element.shadowRoot!.querySelector("progress")?.value).toBe(15);
  await observe({
    ...second,
    position_seconds: 1,
    position_updated_at: new Date().toISOString(),
  });
  expect(element.shadowRoot!.querySelector("progress")?.value).toBe(6);
  await observe({ ...second, position_seconds: 9000 });
  expect(element.shadowRoot!.querySelector("progress")?.value).toBe(7200);
});

it("resynchronizes elapsed and remaining time after repeated Replay from the marquee and Remote", async () => {
  const { execute } = enableCommands();
  const movie = selectedPlayer({
    duration_seconds: 600,
    position_updated_at: new Date().toISOString(),
  });
  await mount(movie);
  const root = element.shadowRoot!;
  const progress = root.querySelector("progress")!;
  expect(progress.value).toBe(120);

  // A status poll already in flight can still return the pre-Replay position.
  let finishPoll!: (result: { players: NowPlayingPlayer[] }) => void;
  vi.spyOn(element.client!, "nowPlaying").mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishPoll = resolve;
      }),
  );
  await vi.advanceTimersByTimeAsync(5000);
  transport.players = [
    {
      ...movie,
      position_seconds: 109,
      position_updated_at: new Date().toISOString(),
    },
  ];
  commandButton("replay").click();
  await vi.advanceTimersByTimeAsync(0);
  finishPoll({ players: [movie] });
  await flush();
  await vi.advanceTimersByTimeAsync(0);
  expect(progress.value).toBe(109);
  expect(content()).toContain("0:01:49");
  expect(content()).toContain("−0:08:11");

  root.querySelector<HTMLButtonElement>('[aria-label="Open remote"]')!.click();
  await vi.advanceTimersByTimeAsync(0);
  const controls = root.querySelector<DeviceControls>(
    "kaleidescape-device-controls",
  )!;
  transport.players = [
    {
      ...movie,
      position_seconds: 94,
      position_updated_at: new Date().toISOString(),
    },
  ];
  controls
    .shadowRoot!.querySelector<HTMLButtonElement>(
      'dialog [aria-label="Replay"]',
    )!
    .click();
  await vi.advanceTimersByTimeAsync(0);
  expect(progress.value).toBe(94);
  await vi.advanceTimersByTimeAsync(1000);
  expect(progress.value).toBe(95);
  expect(execute).toHaveBeenCalledTimes(2);
});

it.each(["marquee", "compact card"])(
  "keeps command feedback outside the %s layout while sending and waiting",
  async (layout) => {
    element.marquee = layout === "marquee";
    element.compact = !element.marquee;
    enableCommands();
    const movie = selectedPlayer();
    await mount(movie);
    const controls = element.shadowRoot!.querySelector<DeviceControls>(
      "kaleidescape-device-controls",
    )!;
    const overlay =
      controls.shadowRoot!.querySelector<HTMLElement>(".marquee-feedback")!;
    const slot = overlay.querySelector<HTMLSlotElement>(
      'slot[name="command-status"]',
    )!;
    const status = slot.assignedElements()[0];
    const overlayRule = controls
      .shadowRoot!.adoptedStyleSheets.flatMap((sheet) =>
        Array.from(sheet.cssRules),
      )
      .find(
        (rule): rule is CSSStyleRule =>
          rule instanceof CSSStyleRule &&
          rule.selectorText === ".marquee-feedback",
      );
    expect(overlayRule?.style.position).toBe("absolute");
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent?.trim()).toBe("");

    commandButton("pause").click();
    await element.updateComplete;
    expect(status.textContent?.trim()).toBe("Sending pause…");
    await vi.advanceTimersByTimeAsync(0);
    expect(status.textContent?.trim()).toBe("Waiting for the player…");
    await observe({ ...movie, play_status: "paused" });
    expect(slot.assignedElements()).toEqual([status]);
    expect(status.textContent?.trim()).toBe("");
  },
);

it("keeps an acknowledged state change guarded until observation or an explicit status check", async () => {
  const { execute } = enableCommands();
  await mount(selectedPlayer());
  commandButton("pause").click();
  await vi.advanceTimersByTimeAsync(20000);
  expect(commandButton("pause").disabled).toBe(true);
  expect(content()).toContain("Refresh to check its state");
  expect(execute).toHaveBeenCalledTimes(1);
  refresh();
  await vi.advanceTimersByTimeAsync(0);
  expect(commandButton("pause").disabled).toBe(false);
  expect(execute).toHaveBeenCalledTimes(1);
});

it("loads authenticated artwork for the exact movie and discards a late backdrop on disconnect", async () => {
  element.scope = { ...info, library_enabled: true };
  const posterKey = "a".repeat(64),
    backdropKey = "b".repeat(64);
  let backdrop!: (blob: Blob) => void;
  const read = vi
    .spyOn(element.client!, "libraryArtwork")
    .mockImplementation(async (_scope, key) =>
      key === posterKey
        ? new Blob(["poster"])
        : new Promise((resolve) => {
            backdrop = resolve;
          }),
    );
  const movie = selectedPlayer({
    movie: {
      ...libraryTitle(),
      artwork_key: posterKey,
      backdrop_key: backdropKey,
    },
  });
  await mount(movie);
  expect(read.mock.calls.map(([, key]) => key)).toEqual([
    posterKey,
    backdropKey,
  ]);
  expect(element.shadowRoot!.querySelector(".poster")).toBeTruthy();
  expect(element.shadowRoot!.querySelector(".backdrop")).toBeNull();
  await observe({ ...movie, power_state: "unknown", available: false });
  expect(read.mock.calls[1][2].aborted).toBe(true);
  backdrop(new Blob(["obsolete"]));
  await flush();
  expect(stage()).toBe("unavailable");
  expect(
    element.shadowRoot!.querySelector(
      ".poster,.backdrop,.movie-title,progress,.transport",
    ),
  ).toBeNull();
  expect(
    element.shadowRoot!.querySelector<HTMLButtonElement>(".power")!.disabled,
  ).toBe(true);
  read.mockResolvedValue(new Blob(["new artwork"]));
  await observe(movie);
  expect(element.shadowRoot!.querySelector(".poster")).toBeTruthy();
  expect(element.shadowRoot!.querySelector(".backdrop")).toBeTruthy();
});

it("opens the Remote across standby, ready, buffering and unavailable states, then returns to the same view", async () => {
  enableCommands();
  await mount(selectedPlayer());
  const root = element.shadowRoot!,
    remote = root.querySelector<DeviceControls>(
      "kaleidescape-device-controls",
    )!;
  for (const player of [
    selectedPlayer({ power_state: "standby" }),
    selectedPlayer({ play_status: "stopped" }),
    selectedPlayer({ play_status: "buffering" }),
    selectedPlayer({ available: false, power_state: "unknown" }),
  ]) {
    await observe(player);
    const before = stage();
    root
      .querySelector<HTMLButtonElement>('[aria-label="Open remote"]')!
      .click();
    await vi.advanceTimersByTimeAsync(0);
    const dialog =
      remote.shadowRoot!.querySelector<HTMLDialogElement>("dialog")!;
    expect(dialog.open).toBe(true);
    dialog.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click();
    await flush();
    expect(dialog.open).toBe(false);
    expect(stage()).toBe(before);
  }
});

it("dismisses application navigation with Escape and outside taps and omits restricted destinations", async () => {
  element.scope = {
    ...info,
    permissions: { read: true, edit: false, export: false },
  };
  await mount(selectedPlayer());
  const root = element.shadowRoot!,
    menu = root.querySelector<HTMLElement>("#marquee-navigation")!;
  const toggle = root.querySelector<HTMLButtonElement>("#app-menu-button")!;
  toggle.click();
  await flush();
  expect(menu.hidden).toBe(false);
  expect(menu.textContent).toContain("Journal");
  expect(menu.textContent).not.toMatch(/Database|Settings|Library/);
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  await flush();
  expect(root.activeElement).toBe(toggle);
  expect(menu.hidden).toBe(true);
  toggle.click();
  await flush();
  document.body.dispatchEvent(
    new Event("pointerdown", { bubbles: true, composed: true }),
  );
  await flush();
  expect(menu.hidden).toBe(true);
});
