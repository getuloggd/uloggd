import assert from "node:assert/strict";
import test from "node:test";
import type { HeartbeatResponse } from "@/features/arcade/contracts.ts";
import {
  HEARTBEAT_LOST_MS,
  heartbeat,
  type BeatingPlay,
  type HeartbeatEnding,
} from "@/features/arcade/components/player/play-heartbeat.ts";

/**
 * One heartbeat of a play (`arcade.md` 4.5): the frame goes after two
 * minutes without an answer, whether the beats failed or never settled, and
 * an answer read before a consent never takes the new grant away.
 */

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function harness(
  play: Partial<BeatingPlay> = {},
  send: () => Promise<HeartbeatResponse> = () =>
    Promise.resolve({ state: "ok", close_code: null, scopes: [] }),
) {
  const current: BeatingPlay = {
    ended: false,
    scopes: [],
    lastOk: Date.now(),
    inFlight: 0,
    ...play,
  };
  const sent: number[] = [];
  const endings: [HeartbeatEnding, (4003 | 4010)?][] = [];
  const updates: string[][] = [];
  let live = true;
  const beat = () =>
    heartbeat(current, {
      live: () => live,
      send: () => {
        sent.push(Date.now());
        return send();
      },
      finish: (why, code) => {
        endings.push(code ? [why, code] : [why]);
        current.ended = true;
      },
      scopesChanged: (scopes) => updates.push(scopes),
    });
  return {
    current,
    sent,
    endings,
    updates,
    beat,
    leave: () => {
      live = false;
    },
  };
}

test("beats that never settle still end the play after two minutes", async () => {
  // Every request hangs (a stalled connection): none fails, so the rule
  // cannot wait for a failure to be checked.
  const hung = deferred<HeartbeatResponse>();
  const play = harness({}, () => hung.promise);
  void play.beat();
  assert.equal(play.sent.length, 1);
  assert.deepEqual(play.endings, []);

  // Two minutes later, with the first beat still pending, the next tick
  // ends the play instead of sending another request.
  play.current.lastOk = Date.now() - HEARTBEAT_LOST_MS;
  await play.beat();
  assert.deepEqual(play.endings, [["lost"]]);
  assert.equal(play.sent.length, 1);
});

test("a play whose timers were held asks before it gives up", async () => {
  // A phone put the tab away, or a laptop slept, for five minutes: the
  // overdue beat finds the last answer old but nothing in flight, so it is
  // sent, and an answer keeps the game.
  const woken = harness({ lastOk: Date.now() - 5 * 60_000 });
  await woken.beat();
  assert.equal(woken.sent.length, 1);
  assert.deepEqual(woken.endings, []);
  assert.ok(Date.now() - woken.current.lastOk < HEARTBEAT_LOST_MS);
  assert.equal(woken.current.inFlight, 0);

  // A failure after so long without an answer is the rule's case.
  const unreachable = harness({ lastOk: Date.now() - 5 * 60_000 }, () =>
    Promise.reject(new Error("network")),
  );
  await unreachable.beat();
  assert.equal(unreachable.sent.length, 1);
  assert.deepEqual(unreachable.endings, [["lost"]]);
  assert.equal(unreachable.current.inFlight, 0);
});

test("a failed beat within two minutes ends nothing", async () => {
  const play = harness({ lastOk: Date.now() - 1_000 }, () =>
    Promise.reject(new Error("network")),
  );
  await play.beat();
  assert.deepEqual(play.endings, []);
});

test("an answer read before a consent leaves the new grant alone", async () => {
  const answer = deferred<HeartbeatResponse>();
  const play = harness({ scopes: [] }, () => answer.promise);
  const beating = play.beat();
  // The player allows while the beat is in flight: the consent gives the
  // play a new array of scopes.
  play.current.scopes = ["identify"];
  answer.resolve({ state: "ok", close_code: null, scopes: [] });
  await beating;
  assert.deepEqual(play.current.scopes, ["identify"]);
  assert.deepEqual(play.updates, []);
  assert.deepEqual(play.endings, []);
});

test("a grant changed elsewhere reaches the game", async () => {
  const play = harness({ scopes: ["identify"] }, () =>
    Promise.resolve({ state: "ok", close_code: null, scopes: [] }),
  );
  const before = play.current.lastOk;
  await play.beat();
  assert.deepEqual(play.updates, [[]]);
  assert.deepEqual(play.current.scopes, []);
  assert.ok(play.current.lastOk >= before);
});

test("a closed play is closed whenever it was asked", async () => {
  const answer = deferred<HeartbeatResponse>();
  const killed = harness({ scopes: [] }, () => answer.promise);
  const beating = killed.beat();
  killed.current.scopes = ["identify"];
  answer.resolve({ state: "closed", close_code: 4010, scopes: [] });
  await beating;
  assert.deepEqual(killed.endings, [["killed", 4010]]);

  const revoked = harness({ scopes: ["identify"] }, () =>
    Promise.resolve({ state: "closed", close_code: 4003, scopes: [] }),
  );
  await revoked.beat();
  assert.deepEqual(revoked.endings, [["revoked", 4003]]);
});

test("a play the page has left is never touched", async () => {
  const answer = deferred<HeartbeatResponse>();
  const play = harness({ scopes: ["identify"] }, () => answer.promise);
  const beating = play.beat();
  play.leave();
  answer.resolve({ state: "closed", close_code: 4010, scopes: [] });
  await beating;
  assert.deepEqual(play.endings, []);
  assert.deepEqual(play.updates, []);

  const ended = harness({ ended: true });
  await ended.beat();
  assert.equal(ended.sent.length, 0);
});
