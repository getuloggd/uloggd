import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { ArcadeFrameSession } from "@/features/arcade/bridge/host-session.ts";
import type { LaunchResponse } from "@/features/arcade/contracts.ts";
import {
  CLOSING_MS,
  HIDDEN_LIMIT_AUDIO_MS,
  HIDDEN_LIMIT_MS,
  followVisibility,
  frameMounted,
  launchedPlay,
  type Play,
  type Visibility,
} from "@/features/arcade/components/player/play-state.ts";

/**
 * A play's clocks (`arcade.md` 4.5): it beats from its launch answer, before
 * any notice or mount, and a game left in a hidden tab is closed after five
 * minutes (fifteen with background audio), including one that was mounted
 * while the tab was already hidden.
 */

// The player runs in a window; here the window is the global scope, so the
// mocked timers are the ones the play sets.
Object.assign(globalThis, { window: globalThis });

function clock(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 0 });
  return (ms: number) => t.mock.timers.tick(ms);
}

function launch(capabilities: string[] = [], heartbeat_seconds = 30) {
  return {
    instance_id: "instance",
    frame_id: "frame",
    capabilities,
    heartbeat_seconds,
    grant: { scopes: ["identify"], nickname: "Pessoa" },
  } as unknown as LaunchResponse;
}

/** A play whose frame is mounted, and what its frame was sent. */
function mountedPlay(capabilities: string[] = []) {
  const sent: [string, unknown][] = [];
  const current = launchedPlay(launch(capabilities), () => {});
  window.clearInterval(current.heartbeat);
  current.session = {
    dispatch: (event: string, data: unknown) => sent.push([event, data]),
  } as unknown as ArcadeFrameSession;
  return { current, sent };
}

function tab(hidden: boolean, play?: { finished: number; live: boolean }) {
  const state = play ?? { finished: 0, live: true };
  const visibility: Visibility = {
    hidden,
    live: () => state.live,
    finish: () => {
      state.finished += 1;
    },
  };
  return { visibility, state };
}

const closing = ["CLOSING", { reason: "hidden", deadlineMs: CLOSING_MS }];

test("a play beats from its launch, before any notice or mount", (t) => {
  const tick = clock(t);
  const beats: Play[] = [];
  const current = launchedPlay(launch(), (beating) => beats.push(beating));
  assert.equal(current.session, null);
  assert.equal(current.lastOk, 0);
  assert.deepEqual(current.scopes, ["identify"]);
  tick(29_999);
  assert.equal(beats.length, 0);
  tick(1);
  assert.deepEqual(beats, [current]);
  tick(30_000);
  assert.equal(beats.length, 2);
  window.clearInterval(current.heartbeat);

  // Never faster than every five seconds, whatever the launch says.
  const fast: Play[] = [];
  const quick = launchedPlay(launch([], 1), (beating) => fast.push(beating));
  tick(4_999);
  assert.equal(fast.length, 0);
  tick(1);
  assert.equal(fast.length, 1);
  window.clearInterval(quick.heartbeat);
});

test("a game mounted in a hidden tab is closed after five minutes", (t) => {
  // The launch or the notice was answered after the tab was hidden: no
  // visibility change follows, and the limit still runs.
  const tick = clock(t);
  const { current, sent } = mountedPlay();
  const { visibility, state } = tab(true);
  frameMounted(current, visibility);
  assert.equal(current.visibleSince, null);
  assert.deepEqual(sent, [["VISIBILITY_UPDATE", { visible: false }]]);
  tick(HIDDEN_LIMIT_MS - 1);
  assert.equal(sent.length, 1);
  tick(1);
  assert.deepEqual(sent.at(-1), closing);
  // CLOSING gives the game its second to save, then the frame goes.
  tick(CLOSING_MS - 1);
  assert.equal(state.finished, 0);
  tick(1);
  assert.equal(state.finished, 1);
});

test("a game with background audio gets fifteen minutes", (t) => {
  const tick = clock(t);
  const { current, sent } = mountedPlay(["background-audio"]);
  const { visibility, state } = tab(true);
  frameMounted(current, visibility);
  tick(HIDDEN_LIMIT_MS);
  assert.equal(sent.length, 1);
  tick(HIDDEN_LIMIT_AUDIO_MS - HIDDEN_LIMIT_MS);
  assert.deepEqual(sent.at(-1), closing);
  tick(CLOSING_MS);
  assert.equal(state.finished, 1);
});

test("a game mounted in a shown tab counts from the mount and stays", (t) => {
  const tick = clock(t);
  const { current, sent } = mountedPlay();
  tick(4 * 60_000); // the notice, read before the mount
  const { visibility, state } = tab(false);
  frameMounted(current, visibility);
  assert.equal(current.visibleSince, 4 * 60_000);
  assert.deepEqual(sent, []);
  tick(20 * 60_000);
  assert.equal(state.finished, 0);

  // Hidden later: the time shown is counted, and the limit starts.
  followVisibility(current, tab(true, state).visibility);
  assert.equal(current.activeMs, 20 * 60_000);
  assert.equal(current.visibleSince, null);
  tick(HIDDEN_LIMIT_MS);
  tick(CLOSING_MS);
  assert.equal(state.finished, 1);
});

test("a tab shown again in time calls the close off", (t) => {
  const tick = clock(t);
  const { current, sent } = mountedPlay();
  const { visibility, state } = tab(true);
  frameMounted(current, visibility);
  tick(HIDDEN_LIMIT_MS - 1_000);
  followVisibility(current, tab(false, state).visibility);
  assert.deepEqual(sent.at(-1), ["VISIBILITY_UPDATE", { visible: true }]);
  assert.equal(current.visibleSince, HIDDEN_LIMIT_MS - 1_000);
  tick(HIDDEN_LIMIT_AUDIO_MS);
  assert.equal(state.finished, 0);
  assert.ok(!sent.some(([event]) => event === "CLOSING"));
});

test("a play the page left, or that ended, is not closed again", (t) => {
  const tick = clock(t);
  const left = mountedPlay();
  const page = tab(true);
  frameMounted(left.current, page.visibility);
  page.state.live = false;
  tick(HIDDEN_LIMIT_MS);
  tick(CLOSING_MS);
  assert.equal(page.state.finished, 0);
  assert.equal(left.sent.length, 1);

  const ended = mountedPlay();
  const later = tab(true);
  frameMounted(ended.current, later.visibility);
  ended.current.ended = true;
  tick(HIDDEN_LIMIT_MS);
  tick(CLOSING_MS);
  assert.equal(later.state.finished, 0);
});
