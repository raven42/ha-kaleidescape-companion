import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../src/playback/controls";
import type { DeviceControls } from "../src/playback/controls";
import { ApiError, JournalClient } from "../src/core/api";
import type { ApiMessage, ControlInfo, ControlReview } from "../src/core/api";
import { info } from "./fixture";

let element: DeviceControls;
let calls: ApiMessage[];
let data: ControlInfo;
let handler: (message: ApiMessage) => Promise<unknown>;
const review: ControlReview = {
  token: "a".repeat(64),
  operation: "play_pause",
  player_id: "1A2B",
  title: "A Fictional Film",
  year: "2025",
  before: {
    title: "Previous film",
    mode: 2,
    duration_seconds: 7200,
    position_seconds: 10,
  },
  exact_version_confirmed: false,
};
const button = (label: string) =>
  [...element.shadowRoot!.querySelectorAll<HTMLButtonElement>("button")].find(
    (item) =>
      item.textContent?.trim() === label ||
      item.getAttribute("aria-label") === label,
  )!;
const flush = async () => {
  await Promise.resolve();
  await element.updateComplete;
  await Promise.resolve();
  await element.updateComplete;
};
const mount = async (label: string) => {
  document.body.append(element);
  if (label === "Play/Pause") {
    await vi.waitFor(() => expect(button("Remote")?.disabled).toBe(false));
    button("Remote").click();
  }
  await vi.waitFor(() => expect(button(label)?.disabled).toBe(false));
};
beforeEach(() => {
  calls = [];
  data = {
    enabled: true,
    allow_launch: true,
    default_player: "1A2B",
    players: [
      { id: "1A2B", name: "Example cinema", model: "Fictional player" },
    ],
    can_manage: true,
    blocked_players: [],
    devices: [],
    pending: [],
  };
  handler = async (message) => {
    const operation = message.type.split("/").slice(1).join("/");
    if (operation === "control/info" || operation === "control/discover")
      return data;
    if (operation === "control/status")
      return {
        player_id: message.player_id || data.default_player,
        power_state: "on",
        readiness: "ready",
        ready: true,
        state: review.before,
      };
    if (operation === "control/input_status") return { active: false };
    if (operation === "control/prepare")
      return { ...review, operation: message.operation };
    if (operation === "control/execute")
      return {
        request_id: message.request_id,
        outcome: "state_observed",
        acknowledged: true,
        exact_version_confirmed: false,
      };
    throw new ApiError("invalid_request");
  };
  element = document.createElement(
    "kaleidescape-device-controls",
  ) as DeviceControls;
  element.scope = { ...info };
  element.client = new JournalClient({
    callWS: async <T>(message: ApiMessage) => {
      calls.push(message);
      return (await handler(message)) as T;
    },
    fetchWithAuth: vi.fn(),
  });
});
afterEach(() => element.remove());

it("lets household users control playback without administrator endpoints", async () => {
  element.scope = {
    ...info,
    permissions: { read: true, edit: false, export: false },
  };
  data.can_manage = false;
  delete data.devices;
  await mount("Play/Pause");
  button("Play/Pause").click();
  await vi.waitFor(() =>
    expect(calls.some((call) => call.type.endsWith("/control/execute"))).toBe(
      true,
    ),
  );
  expect(
    calls.some((call) => /control\/(discover|acknowledge)$/.test(call.type)),
  ).toBe(false);
  expect(
    element.shadowRoot!.querySelector('[name="control_player"]'),
  ).toBeNull();
});
it("sends inline replay only for the selected player through preflight", async () => {
  await mount("Play/Pause");
  await element.transport("replay", "different-player");
  expect(calls.some((call) => call.type.endsWith("/control/prepare"))).toBe(
    false,
  );
  await element.transport("replay", "1A2B");
  expect(
    calls.find((call) => call.type.endsWith("/control/prepare")),
  ).toMatchObject({
    operation: "replay",
    player_id: "1A2B",
  });
  expect(
    calls.filter((call) => call.type.endsWith("/control/execute")),
  ).toHaveLength(1);
});
it("reads readiness without waking or sending a command on load", async () => {
  await mount("Play/Pause");
  expect(calls.map((call) => call.type)).toEqual([
    "kaleidescape_companion/control/info",
    "kaleidescape_companion/control/status",
    "kaleidescape_companion/control/input_status",
  ]);
  button("Play/Pause").click();
  await vi.waitFor(() =>
    expect(
      calls.filter((call) => call.type.endsWith("/control/execute")),
    ).toHaveLength(1),
  );
  expect(
    calls.find((call) => call.type.endsWith("/control/prepare"))!.operation,
  ).toBe("play_pause");
  expect(element.shadowRoot!.textContent).not.toContain(
    "requested playback state was observed",
  );
});
it("starts the selected Library movie with automatic preflight and no confirmation", async () => {
  element.mode = "movie";
  element.versionId = "b".repeat(64);
  await mount("Play");
  button("Play").click();
  await vi.waitFor(() =>
    expect(
      calls.filter((call) => call.type.endsWith("/control/execute")),
    ).toHaveLength(1),
  );
  expect(
    calls.find((call) => call.type.endsWith("/control/prepare")),
  ).toMatchObject({
    title_id: element.versionId,
    player_id: data.default_player,
  });
  expect(element.shadowRoot!.querySelector("dialog")!.open).toBe(false);
  expect(
    calls.find((call) => call.type.endsWith("/control/execute")),
  ).not.toHaveProperty("confirmation");
});
it("keeps the movie action row stable and blocks playback while a new version is checked", async () => {
  element.mode = "movie";
  element.versionId = "a".repeat(64);
  await mount("Play");
  const row = element.shadowRoot!.querySelector(".movie-actions");
  const slot = row!.querySelector("slot");
  const original = handler;
  let resolve!: (value: ControlInfo) => void;
  handler = (message) =>
    message.type.endsWith("/control/info")
      ? new Promise<ControlInfo>((done) => {
          resolve = done;
        })
      : original(message);
  element.versionId = "b".repeat(64);
  await flush();
  expect(element.shadowRoot!.querySelector(".movie-actions")).toBe(row);
  expect(row!.querySelector("slot")).toBe(slot);
  expect(button("Play").disabled).toBe(true);
  button("Play").click();
  expect(calls.some((call) => call.type.endsWith("/control/prepare"))).toBe(
    false,
  );
  resolve(data);
  await vi.waitFor(() => expect(button("Play")?.disabled).toBe(false));
  button("Play").click();
  await vi.waitFor(() =>
    expect(
      calls.find((call) => call.type.endsWith("/control/prepare"))?.title_id,
    ).toBe("b".repeat(64)),
  );
});

it("rechecks active playback before an inline standby and keeps the full Remote one-click", async () => {
  await mount("Play/Pause");
  await element.transport("power_off", "1A2B");
  expect(
    calls.filter((call) => call.type.endsWith("/control/execute")),
  ).toHaveLength(0);
  expect(element.shadowRoot!.textContent).toContain(
    "Refresh Now Playing to confirm standby",
  );
  await element.transport("power_off", "1A2B", true);
  expect(
    calls.filter((call) => call.type.endsWith("/control/execute")),
  ).toHaveLength(1);
  button("Standby").click();
  await vi.waitFor(() =>
    expect(
      calls.filter((call) => call.type.endsWith("/control/execute")),
    ).toHaveLength(2),
  );
});

it("keeps the movie slot in its action row when playback is disabled", async () => {
  element.mode = "movie";
  data.enabled = false;
  document.body.append(element);
  await vi.waitFor(() =>
    expect(
      element.shadowRoot!.querySelector(
        ".movie-actions > slot[name=collection]",
      ),
    ).toBeTruthy(),
  );
  expect(button("Play")).toBeUndefined();
});
it("clears retained controls if version revalidation fails or access is revoked", async () => {
  element.mode = "movie";
  element.versionId = "a".repeat(64);
  await mount("Play");
  let reject!: (error: unknown) => void;
  const original = handler;
  handler = (message) =>
    message.type.endsWith("/control/info")
      ? new Promise<ControlInfo>((_, fail) => {
          reject = fail;
        })
      : original(message);
  element.versionId = "b".repeat(64);
  await flush();
  expect(button("Play").disabled).toBe(true);
  reject(new ApiError("connection_lost"));
  await vi.waitFor(() => expect(button("Play")).toBeUndefined());

  handler = original;
  element.versionId = "c".repeat(64);
  await vi.waitFor(() => expect(button("Play")?.disabled).toBe(false));
  let resolve!: (value: ControlInfo) => void;
  handler = (message) =>
    message.type.endsWith("/control/info")
      ? new Promise<ControlInfo>((done) => {
          resolve = done;
        })
      : original(message);
  element.versionId = "d".repeat(64);
  await flush();
  element.scope = {
    ...info,
    permissions: { read: false, edit: false, export: false },
  };
  await flush();
  resolve(data);
  await flush();
  expect(element.shadowRoot!.querySelector(".movie-actions")).toBeNull();
  expect(calls.some((call) => call.type.endsWith("/control/execute"))).toBe(
    false,
  );
});
it("chooses a player for this launch without changing household settings", async () => {
  element.mode = "movie";
  element.versionId = "b".repeat(64);
  data.players.push({
    id: "other-player",
    name: "Den",
    model: "Fictional player",
  });
  await mount("Play");
  button("Choose Player").click();
  await vi.waitFor(() =>
    expect(element.shadowRoot!.querySelector("dialog")!.open).toBe(true),
  );
  const den = [
    ...element.shadowRoot!.querySelectorAll<HTMLButtonElement>(
      ".player-choice",
    ),
  ].find((item) => item.textContent!.includes("Den"))!;
  den.click();
  await element.updateComplete;
  await vi.waitFor(() => expect(button("Play")?.disabled).toBe(false));
  button("Play").click();
  await vi.waitFor(() =>
    expect(calls.some((call) => call.type.endsWith("/control/execute"))).toBe(
      true,
    ),
  );
  expect(
    calls.find((call) => call.type.endsWith("/control/prepare")),
  ).toMatchObject({ player_id: "other-player" });
  expect(
    calls.some(
      (call) =>
        call.type.includes("settings/") ||
        call.type.endsWith("/control/discover"),
    ),
  ).toBe(false);
});
it("preserves the request ID when checking a lost command response", async () => {
  const original = handler;
  let first = true;
  handler = async (message) => {
    if (message.type.endsWith("/control/execute") && first) {
      first = false;
      throw new ApiError("connection_lost");
    }
    return original(message);
  };
  await mount("Play/Pause");
  button("Play/Pause").click();
  await vi.waitFor(() => expect(button("Check command result")).toBeTruthy());
  button("Check command result").click();
  await vi.waitFor(() =>
    expect(
      calls.filter((call) => call.type.endsWith("/control/execute")),
    ).toHaveLength(2),
  );
  const requests = calls.filter((call) =>
    call.type.endsWith("/control/execute"),
  );
  expect(requests[0].request_id).toBe(requests[1].request_id);
  expect(requests[0].token).toBe(requests[1].token);
});
it("does not open a late player picker after the view loses access", async () => {
  await mount("Choose Player");
  button("Choose Player").click();
  element.scope = {
    ...info,
    permissions: { read: false, edit: false, export: false },
  };
  await flush();
  expect(element.shadowRoot!.querySelector("dialog")).toBeNull();
});
it("drops late preparation when access changes, without executing it", async () => {
  const original = handler;
  let resolve!: (value: ControlReview) => void;
  handler = (message) =>
    message.type.endsWith("/control/prepare")
      ? new Promise<ControlReview>((done) => {
          resolve = done;
        })
      : original(message);
  await mount("Play/Pause");
  button("Play/Pause").click();
  await vi.waitFor(() => expect(resolve).toBeDefined());
  element.scope = {
    ...info,
    permissions: { read: false, edit: false, export: false },
  };
  await flush();
  resolve(review);
  await flush();
  expect(calls.some((call) => call.type.endsWith("/control/execute"))).toBe(
    false,
  );
  expect(element.shadowRoot!.querySelector("button")).toBeNull();
});
it("blocks uncertain writes only for their player and refreshes receipts", async () => {
  data.pending = [
    {
      request_id: "fictional-receipt",
      player_id: "2C3D",
      operation: "stop",
      created_at: "2026-10-30T12:00:00+00:00",
    },
  ];
  await mount("Play/Pause");
  const original = handler;
  handler = async (message) => {
    if (message.type.endsWith("/control/status"))
      return {
        state: review.before,
        power_state: "on",
        readiness: "ready",
        ready: true,
      };
    return original(message);
  };
  data.pending[0].player_id = data.default_player;
  data.blocked_players = [data.default_player];
  button("Refresh player state").click();
  await vi.waitFor(() => expect(button("Play/Pause").disabled).toBe(true));
  data.pending = [];
  data.blocked_players = [];
  await vi.waitFor(() =>
    expect(button("Refresh player state").disabled).toBe(false),
  );
  button("Refresh player state").click();
  await vi.waitFor(() => expect(button("Play/Pause").disabled).toBe(false));
});

it("hides administrator receipt review in Basic mode even for an admin response", async () => {
  element.scope = {
    ...info,
    permissions: { read: true, edit: false, export: false },
  };
  data.blocked_players = [data.default_player];
  data.pending = [
    {
      request_id: "fictional-receipt",
      player_id: data.default_player,
      operation: "stop",
      created_at: "2026-10-30T12:00:00+00:00",
    },
  ];
  document.body.append(element);
  await vi.waitFor(() =>
    expect(element.shadowRoot!.textContent).toContain(
      "Player controls are paused",
    ),
  );
  expect(element.shadowRoot!.textContent).not.toContain(
    "I inspected the player",
  );
  expect(element.shadowRoot!.textContent).not.toContain("Unconfirmed stop");
});
it("discovers explicitly and offers players rather than servers as defaults", async () => {
  element.mode = "settings";
  data.devices = [
    {
      serial: "1A2B",
      name: "Example cinema",
      model: "Fictional player",
      ipaddress: "10.0.0.25",
      is_player: true,
    },
    {
      serial: "2C3D",
      name: "Example server",
      model: "Fictional server",
      ipaddress: "10.0.0.10",
      is_player: false,
    },
  ];
  await mount("Discover devices");
  button("Discover devices").click();
  await vi.waitFor(() =>
    expect(calls.some((call) => call.type.endsWith("/control/discover"))).toBe(
      true,
    ),
  );
  const values = [...element.shadowRoot!.querySelectorAll("option")].map(
    (option) => option.value,
  );
  expect(values).toContain("1A2B");
  expect(values).not.toContain("2C3D");
});

it("hides redundant single-player controls and navigates only after accepted playback", async () => {
  element.mode = "movie";
  element.versionId = "b".repeat(64);
  const started = vi.fn();
  element.addEventListener("playback-started", started);
  await mount("Play");
  expect(button("Choose Player").hidden).toBe(true);
  expect(element.shadowRoot!.querySelector(".player-target")).toBeNull();
  button("Play").click();
  await vi.waitFor(() => expect(started).toHaveBeenCalledTimes(1));
  expect((started.mock.calls[0][0] as CustomEvent).detail).toBe(
    data.default_player,
  );
});
it("wakes once then waits for readiness before allowing an explicit movie launch", async () => {
  element.mode = "movie";
  element.versionId = "b".repeat(64);
  const original = handler;
  let ready = false;
  handler = async (message) =>
    message.type.endsWith("/control/status")
      ? {
          player_id: data.default_player,
          power_state: ready ? "on" : "standby",
          readiness: ready ? "ready" : "idle",
          ready,
          state: review.before,
        }
      : original(message);
  const started = vi.fn();
  element.addEventListener("playback-started", started);
  await mount("Power On");
  vi.useFakeTimers();
  try {
    button("Power On").click();
    await vi.waitFor(() =>
      expect(
        calls.filter((call) => call.type.endsWith("/control/execute")),
      ).toHaveLength(1),
    );
    await flush();
    expect(element.shadowRoot!.textContent).toContain("Starting player");
    expect(
      element.shadowRoot!.querySelector<HTMLButtonElement>(".play-movie")!
        .disabled,
    ).toBe(true);
    expect(
      calls.find((call) => call.type.endsWith("/control/prepare")),
    ).toMatchObject({ operation: "power_on" });
    expect(
      calls.find((call) => call.type.endsWith("/control/prepare")),
    ).not.toHaveProperty("title_id");
    expect(started).not.toHaveBeenCalled();
    ready = true;
    await vi.advanceTimersByTimeAsync(1000);
    await flush();
    expect(button("Play").disabled).toBe(false);
    expect(
      calls.filter((call) => call.type.endsWith("/control/execute")),
    ).toHaveLength(1);
    button("Play").click();
    await vi.waitFor(() => expect(started).toHaveBeenCalledTimes(1));
  } finally {
    vi.useRealTimers();
  }
});
it("keeps uncertain result recovery inside the portrait remote", async () => {
  const original = handler;
  handler = async (message) => {
    if (message.type.endsWith("/control/execute"))
      throw new ApiError("connection_lost");
    return original(message);
  };
  await mount("Play/Pause");
  const dialog = element.shadowRoot!.querySelector("dialog")!;
  expect(dialog.classList.contains("remote-dialog")).toBe(true);
  expect(
    dialog.querySelector('[aria-label="Directional controls"]'),
  ).not.toBeNull();
  button("Play/Pause").click();
  await vi.waitFor(() =>
    expect(dialog.textContent).toContain("Check command result"),
  );
  expect(
    dialog.querySelector("button.primary")?.getAttribute("aria-label"),
  ).toBe("Play/Pause");
});

it("arranges the remote controls and sends the requested commands", async () => {
  await mount("Play/Pause");
  const root = element.shadowRoot!;
  const labels = (selector: string) =>
    [...root.querySelectorAll<HTMLButtonElement>(selector)].map((item) =>
      item.getAttribute("aria-label"),
    );
  expect(labels(".remote-power button")).toEqual([
    "Power on",
    "Screensaver",
    "Standby",
  ]);
  expect(labels(".remote-nav button")).toEqual([
    "Covers",
    "List",
    "Collections",
    "Search",
    "Settings",
  ]);
  expect(labels(".remote-side:first-child button")).toEqual(["Menu", "Back"]);
  expect(labels(".remote-side:last-child button")).toEqual([
    "Page up",
    "Page down",
  ]);
  expect(labels(".remote-transport button")).toEqual([
    "Previous chapter",
    "Scan reverse",
    "Play/Pause",
    "Scan forward",
    "Next chapter",
  ]);
  expect(labels(".remote-bottom button")).toEqual([
    "Replay",
    "Stop",
    "Intermission",
  ]);
  expect(root.querySelector('[aria-label="Resume Playback"]')).toBeNull();
  expect(root.querySelectorAll(".remote-bottom svg")).toHaveLength(3);
  button("Stop").click();
  await vi.waitFor(() =>
    expect(
      calls.some(
        (call) =>
          call.type.endsWith("/control/prepare") && call.operation === "stop",
      ),
    ).toBe(true),
  );
});

it("uses the shared header X for Remote without a redundant heading or footer", async () => {
  await mount("Play/Pause");
  const dialog =
    element.shadowRoot!.querySelector<HTMLDialogElement>("dialog")!;
  expect(dialog.open).toBe(true);
  const icon = dialog.querySelector<HTMLImageElement>(
    "h2 .remote-header-icon",
  )!;
  expect(icon.getAttribute("alt")).toBe("");
  expect(icon.getAttribute("src")).toBeTruthy();
  expect(
    [...dialog.querySelectorAll("h2")].map((node) => node.textContent?.trim()),
  ).toEqual(["Example cinema Remote"]);
  expect(dialog.querySelector(".dialog-footer")).toBeNull();
  const close = dialog.querySelector<HTMLButtonElement>(
    '.card-head [aria-label="Close"]',
  )!;
  expect(close.querySelector("svg")).not.toBeNull();
  close.click();
  expect(dialog.open).toBe(false);
  expect(calls.some((call) => call.type.endsWith("/control/execute"))).toBe(
    false,
  );
});

it("restores the saved default after asynchronous discovery populates the select", async () => {
  element.mode = "settings";
  element.value = "1A2B";
  data.devices = [
    {
      serial: "1A2B",
      name: "Example cinema",
      model: "Fictional player",
      ipaddress: "10.0.0.25",
      is_player: true,
    },
  ];
  await mount("Discover devices");
  const select = element.shadowRoot!.querySelector<HTMLSelectElement>(
    '[name="control_player"]',
  )!;
  expect(select.value).toBe("1A2B");
  expect(select.selectedOptions[0].textContent).toBe("Example cinema (1A2B)");
  button("Discover devices").click();
  await vi.waitFor(() =>
    expect(calls.some((c) => c.type.endsWith("/control/discover"))).toBe(true),
  );
  expect(select.value).toBe("1A2B");
});

it("shows the player search prompt and sends entered text through control receipts", async () => {
  const original = handler;
  handler = async (message) =>
    message.type.endsWith("/control/input_status")
      ? { active: true, prompt: "Search for title", entry: "Existing" }
      : original(message);
  await mount("Play/Pause");
  await vi.waitFor(() =>
    expect(
      element.shadowRoot!.querySelector<HTMLInputElement>("#player-search")
        ?.value,
    ).toBe("Existing"),
  );
  const input =
    element.shadowRoot!.querySelector<HTMLInputElement>("#player-search")!;
  await vi.waitFor(() => expect(element.shadowRoot!.activeElement).toBe(input));
  const done = button("Done");
  done.focus();
  await (element as unknown as { pollInput(): Promise<void> }).pollInput();
  expect(element.shadowRoot!.activeElement).toBe(done);
  input.value = "A: Movie";
  input.dispatchEvent(new Event("input"));
  await flush();
  button("Send").click();
  await vi.waitFor(() =>
    expect(
      calls.some(
        (call) =>
          call.type.endsWith("/control/prepare") &&
          call.operation === "search_text" &&
          call.input_text === "A: Movie",
      ),
    ).toBe(true),
  );
  await vi.waitFor(() =>
    expect(calls.some((call) => call.type.endsWith("/control/execute"))).toBe(
      true,
    ),
  );
});

it("sends coalesced search edits while typing when enabled", async () => {
  const original = handler;
  handler = async (message) =>
    message.type.endsWith("/control/input_status")
      ? { active: true, prompt: "Search", entry: "" }
      : original(message);
  element.liveTyping = true;
  await mount("Play/Pause");
  await vi.waitFor(() =>
    expect(element.shadowRoot!.querySelector("#player-search")).not.toBeNull(),
  );
  const input =
    element.shadowRoot!.querySelector<HTMLInputElement>("#player-search")!;
  input.value = "A";
  input.dispatchEvent(new Event("input"));
  input.value = "Alien";
  input.dispatchEvent(new Event("input"));
  await vi.waitFor(() =>
    expect(
      calls.some(
        (call) =>
          call.type.endsWith("/control/prepare") &&
          call.operation === "search_text" &&
          call.input_text === "Alien",
      ),
    ).toBe(true),
  );
  expect(
    calls.filter(
      (call) =>
        call.type.endsWith("/control/prepare") &&
        call.operation === "search_text",
    ),
  ).toHaveLength(1);
});

it("sends later edits after the previous search update completes", async () => {
  const original = handler;
  let release!: (result: unknown) => void;
  let first = true;
  handler = async (message) => {
    if (message.type.endsWith("/control/input_status"))
      return { active: true, prompt: "Search", entry: "" };
    if (message.type.endsWith("/control/execute") && first) {
      first = false;
      return new Promise((resolve) => {
        release = resolve;
      });
    }
    return original(message);
  };
  element.liveTyping = true;
  await mount("Play/Pause");
  await vi.waitFor(() =>
    expect(element.shadowRoot!.querySelector("#player-search")).not.toBeNull(),
  );
  const input =
    element.shadowRoot!.querySelector<HTMLInputElement>("#player-search")!;
  input.value = "A";
  input.dispatchEvent(new Event("input"));
  await vi.waitFor(() => expect(release).toBeDefined());
  input.value = "Alien";
  input.dispatchEvent(new Event("input"));
  release({
    outcome: "acknowledged",
    acknowledged: true,
    exact_version_confirmed: false,
  });
  await vi.waitFor(() =>
    expect(
      calls
        .filter(
          (call) =>
            call.type.endsWith("/control/prepare") &&
            call.operation === "search_text",
        )
        .map((call) => call.input_text),
    ).toEqual(["A", "Alien"]),
  );
});

it("sends pending search text before completing on Enter", async () => {
  const original = handler;
  handler = async (message) =>
    message.type.endsWith("/control/input_status")
      ? { active: true, prompt: "Search", entry: "" }
      : original(message);
  await mount("Play/Pause");
  await vi.waitFor(() =>
    expect(element.shadowRoot!.querySelector("#player-search")).not.toBeNull(),
  );
  const input =
    element.shadowRoot!.querySelector<HTMLInputElement>("#player-search")!;
  input.value = "Alien";
  input.dispatchEvent(new Event("input"));
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  await vi.waitFor(() =>
    expect(
      calls
        .filter((call) => call.type.endsWith("/control/prepare"))
        .map((call) => call.operation),
    ).toEqual(["search_text", "select"]),
  );
});

it("does not complete search when the text update is rejected", async () => {
  const original = handler;
  handler = async (message) => {
    if (message.type.endsWith("/control/input_status"))
      return { active: true, prompt: "Search", entry: "" };
    if (message.type.endsWith("/control/execute"))
      return {
        outcome: "rejected",
        acknowledged: false,
        exact_version_confirmed: false,
      };
    return original(message);
  };
  await mount("Play/Pause");
  await vi.waitFor(() =>
    expect(element.shadowRoot!.querySelector("#player-search")).not.toBeNull(),
  );
  const input =
    element.shadowRoot!.querySelector<HTMLInputElement>("#player-search")!;
  input.value = "Alien";
  input.dispatchEvent(new Event("input"));
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  await vi.waitFor(() =>
    expect(calls.some((call) => call.type.endsWith("/control/execute"))).toBe(
      true,
    ),
  );
  await flush();
  expect(
    calls.some(
      (call) =>
        call.type.endsWith("/control/prepare") && call.operation === "select",
    ),
  ).toBe(false);
});

it("waits for an in-flight live update before completing on Enter", async () => {
  const original = handler;
  let release!: (value: unknown) => void;
  let first = true;
  handler = async (message) => {
    if (message.type.endsWith("/control/input_status"))
      return { active: true, prompt: "Search", entry: "" };
    if (message.type.endsWith("/control/execute") && first) {
      first = false;
      return new Promise((resolve) => {
        release = resolve;
      });
    }
    return original(message);
  };
  element.liveTyping = true;
  await mount("Play/Pause");
  await vi.waitFor(() =>
    expect(element.shadowRoot!.querySelector("#player-search")).not.toBeNull(),
  );
  const input =
    element.shadowRoot!.querySelector<HTMLInputElement>("#player-search")!;
  input.value = "Alien";
  input.dispatchEvent(new Event("input"));
  await vi.waitFor(() => expect(release).toBeDefined());
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  release({
    outcome: "acknowledged",
    acknowledged: true,
    exact_version_confirmed: false,
  });
  await vi.waitFor(() =>
    expect(
      calls
        .filter((call) => call.type.endsWith("/control/prepare"))
        .map((call) => call.operation),
    ).toEqual(["search_text", "select"]),
  );
});

it("hides Send in live mode and closes search when the player leaves input", async () => {
  const original = handler;
  let active = true;
  handler = async (message) =>
    message.type.endsWith("/control/input_status")
      ? { active, prompt: "Search", entry: "" }
      : original(message);
  element.liveTyping = true;
  await mount("Play/Pause");
  await vi.waitFor(() =>
    expect(element.shadowRoot!.querySelector("#player-search")).not.toBeNull(),
  );
  expect(button("Send")).toBeUndefined();
  expect(button("Done")).toBeDefined();
  active = false;
  await vi.waitFor(
    () =>
      expect(element.shadowRoot!.querySelector("#player-search")).toBeNull(),
    { timeout: 4000 },
  );
});

it("focuses an existing search field when Search is selected again", async () => {
  const original = handler;
  handler = async (message) =>
    message.type.endsWith("/control/input_status")
      ? { active: true, prompt: "Search", entry: "" }
      : original(message);
  await mount("Play/Pause");
  await vi.waitFor(() =>
    expect(element.shadowRoot!.querySelector("#player-search")).not.toBeNull(),
  );
  const input =
    element.shadowRoot!.querySelector<HTMLInputElement>("#player-search")!;
  button("Search").focus();
  button("Search").click();
  await vi.waitFor(() => expect(element.shadowRoot!.activeElement).toBe(input));
});

it("sends the screensaver command from the remote", async () => {
  await mount("Play/Pause");
  button("Screensaver").click();
  await vi.waitFor(() =>
    expect(
      calls.some(
        (call) =>
          call.type.endsWith("/control/prepare") &&
          call.operation === "screensaver",
      ),
    ).toBe(true),
  );
  await vi.waitFor(() =>
    expect(calls.some((call) => call.type.endsWith("/control/execute"))).toBe(
      true,
    ),
  );
});

it("shows collection shortcuts when playback stops and restores transport when it resumes", async () => {
  const original = handler;
  let mode = 2;
  handler = async (message) => {
    if (message.type.endsWith("/control/input_status"))
      return { active: false, playback_mode: mode };
    if (message.type.endsWith("/control/status")) {
      const status = (await original(message)) as Record<string, unknown>;
      return { ...status, state: { ...review.before, mode } };
    }
    return original(message);
  };
  await mount("Play/Pause");
  expect(element.shadowRoot!.querySelector(".remote-transport")).not.toBeNull();
  mode = 0;
  await (element as unknown as { pollInput(): Promise<void> }).pollInput();
  await flush();
  const root = element.shadowRoot!;
  expect(root.querySelector(".remote-transport")).toBeNull();
  expect(
    [...root.querySelectorAll(".remote-collections button")].map((item) =>
      item.getAttribute("aria-label"),
    ),
  ).toEqual(["Paused", "Watch Soon", "New", "Favorites"]);
  button("Watch Soon").click();
  await vi.waitFor(() =>
    expect(
      calls.some(
        (call) =>
          call.type.endsWith("/control/prepare") &&
          call.operation === "collection_watch_soon",
      ),
    ).toBe(true),
  );
  await vi.waitFor(() =>
    expect(calls.some((call) => call.type.endsWith("/control/execute"))).toBe(
      true,
    ),
  );
  mode = 1;
  await vi.waitFor(() => expect(button("Watch Soon")?.disabled).toBe(false));
  await (element as unknown as { pollInput(): Promise<void> }).pollInput();
  await flush();
  expect(root.querySelector(".remote-collections")).toBeNull();
  expect(root.querySelector(".remote-transport")).not.toBeNull();
});

it("hides optional remote controls while preserving basic navigation", async () => {
  await mount("Play/Pause");
  const root = element.shadowRoot!;
  element.remoteVisibility = {
    remote_covers: false,
    remote_movies: false,
    remote_collections: false,
    remote_search: false,
    remote_settings: false,
    remote_screensaver: false,
    remote_transport: false,
    remote_intermission: true,
    remote_collection_shortcuts: false,
  };
  await flush();
  expect(root.querySelector(".remote-nav")).toBeNull();
  expect(button("Screensaver")).toBeUndefined();
  expect(root.querySelector(".remote-transport")).toBeNull();
  expect(button("Replay")).toBeUndefined();
  expect(button("Stop")).toBeUndefined();
  expect(button("Intermission")).toBeDefined();
  for (const label of [
    "Power on",
    "Standby",
    "Menu",
    "Back",
    "Page up",
    "Page down",
    "Up",
    "Down",
    "Left",
    "Right",
    "Select",
  ])
    expect(button(label)).toBeDefined();
  element.remoteVisibility = {
    ...element.remoteVisibility,
    remote_covers: true,
    remote_search: true,
    remote_intermission: false,
  };
  await flush();
  expect(root.querySelector(".remote-nav")?.getAttribute("style")).toContain(
    "--remote-nav-count: 2",
  );
  expect(root.querySelector(".remote-nav")?.hasAttribute("data-few")).toBe(
    true,
  );
  expect(button("Covers")).toBeDefined();
  expect(button("Search")).toBeDefined();
  expect(root.querySelector(".remote-bottom")).toBeNull();
});

it("hides collection shortcuts when that preference is disabled", async () => {
  const original = handler;
  handler = async (message) =>
    message.type.endsWith("/control/input_status")
      ? { active: false, playback_mode: 0 }
      : original(message);
  await mount("Remote");
  button("Remote").click();
  await vi.waitFor(() =>
    expect(
      element.shadowRoot!.querySelector(".remote-collections"),
    ).not.toBeNull(),
  );
  await (element as unknown as { pollInput(): Promise<void> }).pollInput();
  await flush();
  expect(
    element.shadowRoot!.querySelector(".remote-collections"),
  ).not.toBeNull();
  element.remoteVisibility = {
    ...element.remoteVisibility,
    remote_collection_shortcuts: false,
  };
  await flush();
  expect(element.shadowRoot!.querySelector(".remote-collections")).toBeNull();
  expect(button("Select")).toBeDefined();
});

it("shows only unsuccessful remote command outcomes", async () => {
  const original = handler;
  let outcome = "acknowledged";
  handler = async (message) =>
    message.type.endsWith("/control/execute")
      ? {
          request_id: message.request_id,
          outcome,
          acknowledged: outcome === "acknowledged",
          exact_version_confirmed: false,
        }
      : original(message);
  await mount("Play/Pause");
  const dialog =
    element.shadowRoot!.querySelector<HTMLDialogElement>("dialog")!;
  button("List").click();
  await vi.waitFor(() =>
    expect(calls.some((call) => call.type.endsWith("/control/execute"))).toBe(
      true,
    ),
  );
  await vi.waitFor(() => expect(button("List").disabled).toBe(false));
  expect(dialog.textContent).not.toContain("The player accepted the command");
  outcome = "unconfirmed";
  button("List").click();
  await vi.waitFor(() =>
    expect(
      calls.filter((call) => call.type.endsWith("/control/execute")),
    ).toHaveLength(2),
  );
  await vi.waitFor(() => expect(button("List").disabled).toBe(false));
  expect(dialog.textContent).not.toContain("not confirmed");
  expect(dialog.textContent).not.toContain("may have executed");
  outcome = "rejected";
  button("List").click();
  await vi.waitFor(() =>
    expect(dialog.textContent).toContain("The player rejected the command"),
  );
});

it("keeps recovery available without showing an unconfirmed outcome notice", async () => {
  const original = handler;
  handler = async (message) => {
    if (message.type.endsWith("/control/execute")) {
      data.blocked_players = [data.default_player];
      data.pending = [
        {
          request_id: "fictional-receipt",
          player_id: data.default_player,
          operation: "stop",
          created_at: "2026-10-30T12:00:00+00:00",
        },
      ];
      return {
        request_id: message.request_id,
        outcome: "unconfirmed",
        acknowledged: false,
        exact_version_confirmed: false,
      };
    }
    return original(message);
  };
  await mount("Play/Pause");
  button("Stop").click();
  await vi.waitFor(() =>
    expect(element.shadowRoot!.textContent).toContain(
      "Player controls are paused",
    ),
  );
  const text = element.shadowRoot!.textContent!.toLowerCase();
  expect(text).not.toContain("unconfirmed");
  expect(text).not.toContain("not confirmed");
  expect(button("I inspected the player…")).toBeDefined();
});
