import type { NowPlayingPlayer } from "../core/api";

export type MarqueeState =
  | "standby"
  | "ready"
  | "playing"
  | "paused"
  | "intermission"
  | "forward"
  | "reverse"
  | "transitioning"
  | "unavailable";

export function marqueeState(
  player: NowPlayingPlayer | null,
  starting: boolean,
): MarqueeState {
  if (!player || player.power_state === "unknown") return "unavailable";
  if (player.power_state === "standby") return "standby";
  if (!player.available) return "unavailable";
  if (starting || player.play_status === "buffering") return "transitioning";
  if (player.location === "intermission") return "intermission";
  switch (player.play_status) {
    case "playing":
    case "paused":
    case "forward":
    case "reverse":
      return player.play_status;
    case "stopped":
    case "none":
      return "ready";
    default:
      return "unavailable";
  }
}

export function showsMovie(state: MarqueeState) {
  return ["playing", "paused", "forward", "reverse", "intermission"].includes(
    state,
  );
}

export const stateLabel: Record<MarqueeState, string> = {
  standby: "Standby",
  ready: "Ready",
  playing: "Playing",
  paused: "Paused",
  intermission: "Intermission",
  forward: "Scanning forward",
  reverse: "Scanning backward",
  transitioning: "Starting",
  unavailable: "Unavailable",
};
