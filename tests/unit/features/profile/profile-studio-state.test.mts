import assert from "node:assert/strict";
import test from "node:test";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import { updateBlockConfig } from "@/features/profile/layout/layout-operations.ts";
import type { ProfileLayout } from "@/features/profile/layout/layout-blocks.ts";
import {
  HISTORY_LIMIT,
  record,
  redo,
  startHistory,
  undo,
} from "@/features/profile/studio/layout-history.ts";
import {
  LayoutSaver,
  type SaveResult,
  type SaveStatus,
} from "@/features/profile/studio/layout-saver.ts";
import { ApiError } from "@/shared/api/api-client.ts";

/**
 * The editor's state outside React: undo history and autosave.
 *
 * The saver is where an editor can lie, by saying "saved" before the server
 * agreed, or lose work, by letting an old request land after a new one or
 * dropping an edit on a failure. These tests drive it with manual timers and
 * hand-resolved requests, so every interleaving is chosen, not hoped for.
 */

/** Read through a call, so an assertion on one state does not narrow the next. */
const stateOf = (saver: LayoutSaver): SaveStatus["state"] => saver.status.state;

function titled(layout: ProfileLayout, title: string) {
  const outcome = updateBlockConfig(layout, "recentgames", { title });
  assert.ok(outcome.ok);
  return outcome.layout;
}

test("history: undo and redo walk the steps and a new edit drops the future", () => {
  const a = defaultLayout();
  const b = titled(a, "b");
  const c = titled(b, "c");
  let history = record(startHistory(a), b, { at: 0 });
  history = record(history, c, { at: 10_000 });
  history = undo(history);
  assert.equal(history.present, b);
  history = undo(history);
  assert.equal(history.present, a);
  assert.equal(undo(history), history, "nothing left to undo");
  history = redo(history);
  assert.equal(history.present, b);
  const d = titled(b, "d");
  history = record(history, d, { at: 20_000 });
  assert.equal(history.future.length, 0);
  assert.equal(redo(history), history);
});

test("history: edits to the same thing in quick succession are one step", () => {
  const a = defaultLayout();
  let history = startHistory(a);
  let layout = a;
  for (const [index, title] of ["G", "Ga", "Gam", "Game"].entries()) {
    layout = titled(layout, title);
    history = record(history, layout, {
      key: "title:recentgames",
      at: index * 200,
    });
  }
  assert.equal(history.past.length, 1);
  assert.equal(undo(history).present, a);
  // The same key after a pause is a new step.
  history = record(history, titled(layout, "Games"), {
    key: "title:recentgames",
    at: 10_000,
  });
  assert.equal(history.past.length, 2);
});

test("history: bounded", () => {
  let layout = defaultLayout();
  let history = startHistory(layout);
  for (let index = 0; index < HISTORY_LIMIT + 20; index++) {
    layout = titled(layout, `t${index}`);
    history = record(history, layout, { at: index * 10_000 });
  }
  assert.equal(history.past.length, HISTORY_LIMIT);
});

/** Timers the test fires by hand, and a save whose answers the test gives. */
function harness(version = 0) {
  const queue: { ms: number; run: () => void; id: number }[] = [];
  let next = 0;
  const timers = {
    setTimeout: (run: () => void, ms: number) => {
      const id = ++next;
      queue.push({ ms, run, id });
      return id;
    },
    clearTimeout: (id: unknown) => {
      const at = queue.findIndex((timer) => timer.id === id);
      if (at >= 0) queue.splice(at, 1);
    },
  };
  const requests: {
    layout: ProfileLayout;
    version: number;
    resolve: (result: SaveResult) => void;
    reject: (error: unknown) => void;
  }[] = [];
  const statuses: SaveStatus[] = [];
  const saver = new LayoutSaver({
    version,
    timers,
    onStatus: (status) => statuses.push(status),
    save: (layout, base) =>
      new Promise((resolve, reject) =>
        requests.push({ layout, version: base, resolve, reject }),
      ),
  });
  const tick = async () => {
    const timer = queue.shift();
    assert.ok(timer, "a timer should be waiting");
    timer.run();
    await new Promise((resolve) => setImmediate(resolve));
  };
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return { saver, requests, statuses, queue, tick, settle };
}

test("saver: debounced, and 'saved' only after the server answers", async () => {
  const { saver, requests, statuses, tick, settle } = harness(0);
  const a = titled(defaultLayout(), "a");
  saver.change(a);
  saver.change(titled(a, "ab"));
  assert.equal(saver.status.state, "pending");
  await tick();
  assert.equal(requests.length, 1, "two quick edits are one save");
  assert.equal(requests[0].version, 0);
  assert.equal(saver.status.state, "saving");
  assert.ok(saver.unsaved);
  requests[0].resolve({ version: 1, updated_at: "2026-10-09T00:00:00Z" });
  await settle();
  assert.deepEqual(statuses.at(-1), {
    state: "saved",
    at: "2026-10-09T00:00:00Z",
  });
  assert.equal(saver.baseVersion, 1);
  assert.equal(saver.unsaved, false);
});

test("saver: an edit during a save is sent after it, on the new version", async () => {
  const { saver, requests, tick, settle } = harness(3);
  const first = titled(defaultLayout(), "first");
  const second = titled(first, "second");
  saver.change(first);
  await tick();
  saver.change(second);
  await tick();
  assert.equal(requests.length, 1, "never two requests at once");
  requests[0].resolve({ version: 4, updated_at: null });
  await settle();
  assert.notEqual(saver.status.state, "saved", "a newer edit is still waiting");
  await tick();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].layout, second);
  assert.equal(requests[1].version, 4);
  requests[1].resolve({ version: 5, updated_at: null });
  await settle();
  assert.equal(saver.status.state, "saved");
});

test("saver: typing that continues through a save still waits for a pause", async () => {
  const { saver, requests, tick, settle, queue } = harness(1);
  let layout = titled(defaultLayout(), "a");
  saver.change(layout);
  await tick();
  assert.equal(requests.length, 1);
  // The owner keeps typing while the first save is in flight.
  layout = titled(layout, "ab");
  saver.change(layout);
  requests[0].resolve({ version: 2, updated_at: null });
  await settle();
  assert.equal(requests.length, 1, "no immediate second save");
  assert.deepEqual(
    queue.map((timer) => timer.ms),
    [1_500],
    "the pending edit keeps its pause timer",
  );
  await tick();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].layout, layout);
  assert.equal(requests[1].version, 2);
});

test("saver: a network failure keeps the edit and retries with backoff", async () => {
  const { saver, requests, tick, settle, queue } = harness(1);
  const edit = titled(defaultLayout(), "kept");
  saver.change(edit);
  await tick();
  requests[0].reject(new TypeError("Failed to fetch"));
  await settle();
  assert.equal(saver.status.state, "retrying");
  assert.ok(saver.unsaved);
  assert.equal(queue[0].ms, 2_000);
  await tick();
  assert.equal(requests[1].layout, edit);
  requests[1].reject(new ApiError("internal", "boom", 500));
  await settle();
  assert.equal(queue[0].ms, 5_000);
  await tick();
  requests[2].resolve({ version: 2, updated_at: null });
  await settle();
  assert.equal(saver.status.state, "saved");
});

test("saver: a conflict stops autosave until the owner chooses", async () => {
  const { saver, requests, tick, settle, queue } = harness(1);
  saver.change(titled(defaultLayout(), "mine"));
  await tick();
  requests[0].reject(new ApiError("conflict", "changed", 409, { version: 7 }));
  await settle();
  assert.deepEqual(saver.status, { state: "conflict", serverVersion: 7 });
  saver.change(titled(defaultLayout(), "still mine"));
  assert.equal(queue.length, 0, "no save scheduled while in conflict");
  assert.equal(await saver.flush(), false);
  saver.overwrite(7);
  await tick();
  assert.equal(requests[1].version, 7);
  requests[1].resolve({ version: 8, updated_at: null });
  await settle();
  assert.equal(saver.status.state, "saved");
});

test("saver: a refused document waits for the next edit; an ended session stops", async () => {
  const { saver, requests, tick, settle, queue } = harness(1);
  saver.change(titled(defaultLayout(), "x"));
  await tick();
  requests[0].reject(
    new ApiError("invalid_request", "Invalid layout.", 400, {
      issues: [{ code: "too_large", message: "big" }],
    }),
  );
  await settle();
  assert.equal(saver.status.state, "invalid");
  assert.equal(queue.length, 0);
  saver.change(titled(defaultLayout(), "y"));
  await tick();
  requests[1].reject(new ApiError("unauthorized", "Sign in.", 401));
  await settle();
  assert.equal(saver.status.state, "denied");
  saver.change(titled(defaultLayout(), "z"));
  assert.equal(queue.length, 0);
  assert.ok(saver.unsaved);
});

test("saver: after signing in again, resume sends the edit the ended session kept", async () => {
  const { saver, requests, tick, settle, queue } = harness(4);
  const edit = titled(defaultLayout(), "kept through sign-in");
  saver.change(edit);
  await tick();
  requests[0].reject(new ApiError("unauthorized", "Sign in.", 401));
  await settle();
  assert.equal(stateOf(saver), "denied");
  saver.retry();
  assert.equal(
    queue.length,
    0,
    "retry alone does not override an ended session",
  );
  saver.resume();
  assert.equal(stateOf(saver), "pending");
  await tick();
  assert.equal(requests[1].layout, edit);
  assert.equal(requests[1].version, 4);
  requests[1].resolve({ version: 5, updated_at: null });
  await settle();
  assert.equal(stateOf(saver), "saved");
  // Resume does nothing unless the session had ended.
  saver.resume();
  assert.equal(stateOf(saver), "saved");
});

test("saver: flush sends what is waiting and reports whether it all arrived", async () => {
  const { saver, requests, settle } = harness(2);
  saver.change(titled(defaultLayout(), "publish me"));
  const flushed = saver.flush();
  await settle();
  assert.equal(requests.length, 1);
  requests[0].resolve({ version: 3, updated_at: null });
  assert.equal(await flushed, true);
  assert.equal(saver.baseVersion, 3);

  saver.change(titled(defaultLayout(), "offline"));
  const failing = saver.flush();
  await settle();
  requests[1].reject(new TypeError("offline"));
  assert.equal(await failing, false);
  assert.ok(saver.unsaved);
});

test("saver: rebase after a reload discards the local pending edit", async () => {
  const { saver, queue } = harness(1);
  saver.change(titled(defaultLayout(), "local"));
  saver.rebase(9, "2026-10-09T01:00:00Z");
  assert.equal(queue.length, 0);
  assert.equal(saver.unsaved, false);
  assert.equal(saver.baseVersion, 9);
  assert.deepEqual(saver.status, {
    state: "saved",
    at: "2026-10-09T01:00:00Z",
  });
});
