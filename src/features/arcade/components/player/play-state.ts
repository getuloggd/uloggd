import type { ArcadeFrameSession } from "@/features/arcade/bridge/host-session";
import type { LaunchResponse } from "@/features/arcade/contracts";
import type { PlayerCover } from "./player-stage";

/** A tab hidden this long has its game closed (`arcade.md` 4.5). */
export const HIDDEN_LIMIT_MS = 5 * 60_000;
export const HIDDEN_LIMIT_AUDIO_MS = 15 * 60_000;
/** How long CLOSING gives a game to save before the frame is removed. */
export const CLOSING_MS = 1_000;

export type Ending = Extract<PlayerCover, { at: "ended" }>["why"];

/** One launched play, from the launch answer to its end. */
export type Play = {
  launch: LaunchResponse;
  session: ArcadeFrameSession | null;
  /** Set once the page chose how this play ends, so the frame's own "closed" is not read as the game's. */
  ending: Ending | "user" | null;
  ended: boolean;
  scopes: string[];
  heartbeat: number;
  lastOk: number;
  inFlight: number;
  activeMs: number;
  visibleSince: number | null;
  hiddenTimer: number;
  guestClosed: (() => void) | null;
};

/**
 * A play from its launch answer, already beating. The heartbeat is what
 * keeps the play's row fresh, so it starts here rather than at the mount: a
 * first-play notice read for minutes would otherwise leave consent and
 * identity refusing the play as inactive (`arcade.md` 4.5).
 */
export function launchedPlay(
  launched: LaunchResponse,
  beat: (current: Play) => void,
): Play {
  const current: Play = {
    launch: launched,
    session: null,
    ending: null,
    ended: false,
    scopes: [...(launched.grant?.scopes ?? [])],
    heartbeat: 0,
    lastOk: Date.now(),
    inFlight: 0,
    activeMs: 0,
    visibleSince: null,
    hiddenTimer: 0,
    guestClosed: null,
  };
  current.heartbeat = window.setInterval(
    () => beat(current),
    Math.max(5, launched.heartbeat_seconds) * 1000,
  );
  return current;
}

/** The tab's state when the page looked, and what the play may still do. */
export type Visibility = {
  hidden: boolean;
  /** False once the page has moved on to another play. */
  live: () => boolean;
  /** Ends the play for the hidden-tab limit. */
  finish: () => void;
};

/**
 * A hidden tab: VISIBILITY_UPDATE at once, the active-time count paused,
 * and the frame closed after five minutes (fifteen with background audio),
 * CLOSING first so the game can save. Shown again in time, the count
 * resumes and the close is called off (`arcade.md` 4.5).
 */
export function followVisibility(current: Play, tab: Visibility) {
  if (current.ended) return;
  const now = Date.now();
  if (tab.hidden && current.visibleSince) {
    current.activeMs += now - current.visibleSince;
    current.visibleSince = null;
  } else if (!tab.hidden && !current.visibleSince && current.session)
    current.visibleSince = now;
  current.session?.dispatch("VISIBILITY_UPDATE", { visible: !tab.hidden });
  window.clearTimeout(current.hiddenTimer);
  if (!tab.hidden || !current.session) return;
  const limit = current.launch.capabilities.includes("background-audio")
    ? HIDDEN_LIMIT_AUDIO_MS
    : HIDDEN_LIMIT_MS;
  current.hiddenTimer = window.setTimeout(() => {
    if (!tab.live() || current.ended) return;
    current.session?.dispatch("CLOSING", {
      reason: "hidden",
      deadlineMs: CLOSING_MS,
    });
    current.hiddenTimer = window.setTimeout(() => {
      if (tab.live() && !current.ended) tab.finish();
    }, CLOSING_MS);
  }, limit);
}

/**
 * The frame is up: active time counts from here, not from the launch, so
 * the notice is never credited as play. A tab hidden while the launch or
 * the notice was being answered mounts the game hidden, and no visibility
 * change is coming to start the hidden-tab limit, so it starts now.
 */
export function frameMounted(current: Play, tab: Visibility) {
  current.visibleSince = tab.hidden ? null : Date.now();
  if (tab.hidden) followVisibility(current, tab);
}
