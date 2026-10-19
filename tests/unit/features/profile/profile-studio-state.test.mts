import assert from "node:assert/strict";
import test from "node:test";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import { updateBlockConfig } from "@/features/profile/layout/layout-operations.ts";
import type { ProfileLayout } from "@/features/profile/layout/layout-blocks.ts";
import {
  HISTORY_LIMIT,
  NO_CORRECTIONS,
  afterCorrection,
  afterPublish,
  amend,
  differsFromPublished,
  record,
  redo,
  startHistory,
  undo,
} from "@/features/profile/studio/layout-history.ts";
import {
  LayoutSaver,
  publishPresent,
  type SaveResult,
  type SaveStatus,
} from "@/features/profile/studio/layout-saver.ts";
import {
  DEFAULT_PANEL_REM,
  PANEL_WIDE_QUERY,
  PANEL_WIDTH,
  PANEL_WIDTH_CLASS,
  clampPanelWidth,
  defaultPanelWidth,
  panelWidth,
  panelWidthStyle,
  parsePanelPrefs,
  stepPanelWidth,
  withPanelWidth,
} from "@/features/profile/studio/studio-panels.ts";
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

test("a correction joins the edit it follows in the history", () => {
  const first = defaultLayout();
  const edited = { ...first, page: { ...first.page, width: "wide" as const } };
  const corrected = {
    ...edited,
    page: { ...edited.page, density: "compact" as const },
  };
  let history = record(startHistory(first), edited, { at: 0 });
  history = amend(history, corrected);
  assert.equal(history.present, corrected);
  assert.equal(history.past.length, 1, "no step of its own");
  // Undo takes the edit and its correction back together.
  assert.equal(undo(history).present, first);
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

// --- panel widths --------------------------------------------------------------

test("panel widths: stored beside the open choice, within the handle's range", () => {
  assert.deepEqual(withPanelWidth({}, "insert", 300), {
    widths: { insert: 300 },
  });
  assert.deepEqual(
    withPanelWidth({ insert: false, widths: { properties: 400 } }, "insert", 9),
    { insert: false, widths: { properties: 400, insert: PANEL_WIDTH.min } },
  );
  assert.deepEqual(withPanelWidth({}, "properties", 9999), {
    widths: { properties: PANEL_WIDTH.max },
  });
  // Forgetting the last width drops the key, so the stored JSON stays as
  // it was before any resize.
  assert.deepEqual(
    withPanelWidth({ insert: true, widths: { insert: 300 } }, "insert", null),
    { insert: true },
  );
  assert.equal(clampPanelWidth(300.4), 300);
  assert.equal(panelWidth("insert", { widths: { insert: 300 } }), 300);
  assert.equal(
    panelWidth("properties", { widths: { insert: 300 } }),
    undefined,
  );
  assert.deepEqual(panelWidthStyle(300), { "--panel-width": "300px" });
  assert.equal(panelWidthStyle(undefined), undefined);
});

test("panel widths: stored widths are read defensively, booleans untouched", () => {
  assert.deepEqual(
    parsePanelPrefs(
      '{"insert":true,"widths":{"insert":300,"properties":"wide"}}',
    ),
    { insert: true, widths: { insert: 300 } },
  );
  // Out of the range (another build's limits, or hand-written): the
  // stylesheet's measure is safer than a clamp.
  assert.deepEqual(parsePanelPrefs('{"widths":{"insert":100}}'), {});
  assert.deepEqual(parsePanelPrefs('{"widths":{"insert":9000}}'), {});
  assert.deepEqual(parsePanelPrefs('{"widths":{"insert":300.6}}'), {
    widths: { insert: 301 },
  });
  assert.deepEqual(parsePanelPrefs('{"widths":"300"}'), {});
  assert.deepEqual(parsePanelPrefs('{"widths":null}'), {});
});

test("panel widths: the default is the one the stylesheet draws at each breakpoint", () => {
  // The classes spell the measures `DEFAULT_PANEL_REM` holds, and nothing
  // else: a measure changed in one place and not the other is a handle that
  // announces a width the panel is not.
  for (const side of ["insert", "properties"] as const) {
    const { base, wide } = DEFAULT_PANEL_REM[side];
    const open = PANEL_WIDTH_CLASS[side].open.split(" ");
    assert.ok(open.includes(`w-[var(--panel-width,${base}rem)]`), side);
    if (wide === base)
      assert.ok(!open.some((name) => name.startsWith("xl:")), side);
    else assert.ok(open.includes(`xl:w-[var(--panel-width,${wide}rem)]`), side);
    assert.deepEqual(PANEL_WIDTH_CLASS[side].auto.split(" "), [
      `xl:w-[var(--panel-width,${wide}rem)]`,
    ]);
  }
  // `wide` is Tailwind's xl, the breakpoint the classes switch at.
  assert.equal(PANEL_WIDE_QUERY, "(min-width: 80rem)");
  // In px at the browser's 16px: the palette is 272 everywhere, the
  // properties 304 between lg and xl and 320 from xl.
  assert.equal(defaultPanelWidth("insert", { wide: false }), 272);
  assert.equal(defaultPanelWidth("insert", { wide: true }), 272);
  assert.equal(defaultPanelWidth("properties", { wide: false }), 304);
  assert.equal(defaultPanelWidth("properties", { wide: true }), 320);
  // A larger reading size makes the rem measure wider; the default follows.
  assert.equal(
    defaultPanelWidth("properties", { wide: false, rootPx: 16 * 1.12 }),
    340,
  );
  assert.equal(
    defaultPanelWidth("properties", { wide: true, rootPx: 16 * 1.24 }),
    397,
  );
  // Between lg and xl the first arrow moves from the 304px on screen: Left
  // widens the properties one step, Right narrows them one step, and the
  // reset (Enter, null) is that same 304 again.
  const drawn = defaultPanelWidth("properties", { wide: false });
  assert.equal(stepPanelWidth("properties", drawn, { key: "ArrowLeft" }), 320);
  assert.equal(stepPanelWidth("properties", drawn, { key: "ArrowRight" }), 288);
  assert.equal(stepPanelWidth("properties", drawn, { key: "Enter" }), null);
});

test("panel widths: the keys move the handle, Shift takes a longer step", () => {
  // The palette's handle is on its right edge: Right widens it.
  assert.equal(stepPanelWidth("insert", 300, { key: "ArrowRight" }), 316);
  assert.equal(stepPanelWidth("insert", 300, { key: "ArrowLeft" }), 284);
  assert.equal(
    stepPanelWidth("insert", 300, { key: "ArrowRight", shiftKey: true }),
    364,
  );
  // The properties' handle is on their left edge: Right narrows them.
  assert.equal(stepPanelWidth("properties", 300, { key: "ArrowRight" }), 284);
  assert.equal(stepPanelWidth("properties", 300, { key: "ArrowLeft" }), 316);
  assert.equal(
    stepPanelWidth("properties", 300, { key: "ArrowLeft", shiftKey: true }),
    364,
  );
  // Up and Down widen and narrow whichever side, for a vertical reading.
  assert.equal(stepPanelWidth("properties", 300, { key: "ArrowUp" }), 316);
  assert.equal(stepPanelWidth("properties", 300, { key: "ArrowDown" }), 284);
  // Never past the ends.
  assert.equal(
    stepPanelWidth("insert", PANEL_WIDTH.max - 4, { key: "ArrowRight" }),
    PANEL_WIDTH.max,
  );
  assert.equal(
    stepPanelWidth("insert", PANEL_WIDTH.min + 4, { key: "ArrowLeft" }),
    PANEL_WIDTH.min,
  );
  assert.equal(stepPanelWidth("insert", 300, { key: "Home" }), PANEL_WIDTH.min);
  assert.equal(stepPanelWidth("insert", 300, { key: "End" }), PANEL_WIDTH.max);
  // Enter forgets the stored width; other keys are not the handle's.
  assert.equal(stepPanelWidth("insert", 300, { key: "Enter" }), null);
  assert.equal(stepPanelWidth("insert", 300, { key: "a" }), undefined);
  assert.equal(stepPanelWidth("insert", 300, { key: "Tab" }), undefined);
});

test("publishing sends what is on screen first, corrections included", async () => {
  // A correction made after the owner's last edit was never handed to the
  // saver: publishing must save the document on screen before it publishes,
  // or the stored, older copy goes live while the editor says published.
  const { saver, requests, settle } = harness(4);
  const stored = defaultLayout();
  const corrected = titled(stored, "corrected");
  let onScreen = corrected;
  const posted: number[] = [];
  const publishing = publishPresent(
    saver,
    () => onScreen,
    async (version) => {
      posted.push(version);
      return { version, published_at: "2026-10-12T00:00:00.000Z" };
    },
  );
  await settle();
  assert.equal(requests.length, 1, "the document on screen is saved first");
  assert.equal(requests[0].layout, corrected);
  assert.deepEqual(posted, [], "nothing is published before it is saved");
  // An edit while that save is in flight is sent after it, then published.
  const later = titled(corrected, "later");
  onScreen = later;
  saver.change(later);
  requests[0].resolve({ version: 5, updated_at: null });
  await settle();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].layout, later);
  requests[1].resolve({ version: 6, updated_at: null });
  const done = await publishing;
  assert.ok(done);
  assert.equal(done.layout, later, "what went live is what was saved last");
  assert.deepEqual(posted, [6]);
});

test("publishing stops when the document on screen cannot be saved", async () => {
  const { saver, requests, settle } = harness(4);
  let posted = false;
  const publishing = publishPresent(
    saver,
    () => titled(defaultLayout(), "x"),
    async () => {
      posted = true;
      return null;
    },
  );
  await settle();
  requests[0].reject(
    Object.assign(new Error("conflict"), { status: 409, code: "conflict" }),
  );
  assert.equal(await publishing, null);
  assert.equal(posted, false);
});

test("corrections: not saved on opening, saved once the owner edits, forgotten by a publish", () => {
  const P = "P";
  // Opening on a draft that is the published copy: the correction is not
  // saved, and the corrected copy still counts as published.
  let step = afterCorrection(NO_CORRECTIONS, {
    before: P,
    after: "P'",
    published: P,
  });
  assert.equal(step.save, false);
  assert.equal(step.corrections.corrected, "P'");
  assert.equal(
    differsFromPublished("P'", P, step.corrections.corrected),
    false,
  );
  // A second correction on top of the first still counts.
  step = afterCorrection(step.corrections, {
    before: "P'",
    after: "P''",
    published: P,
  });
  assert.equal(step.corrections.corrected, "P''");
  // A draft that already differs (saved, not published): a correction on
  // it is not "published".
  const unpublished = afterCorrection(NO_CORRECTIONS, {
    before: "D",
    after: "D'",
    published: P,
  });
  assert.equal(unpublished.corrections.corrected, null);
  assert.equal(differsFromPublished("D'", P, null), true);
  // Once the owner has edited, a correction is saved like an edit (a block
  // resized, then its height measured): it must not be left behind.
  const edited = { ...step.corrections, edited: true };
  const afterEdit = afterCorrection(edited, {
    before: "E",
    after: "E'",
    published: P,
  });
  assert.equal(afterEdit.save, true);
  // Published E': nothing counts as published but E' itself, so undoing
  // back to the corrected opening copy is a difference again.
  const published = afterPublish(afterEdit.corrections);
  assert.equal(published.corrected, null);
  assert.equal(differsFromPublished("P''", "E'", published.corrected), true);
  assert.equal(differsFromPublished("E'", "E'", published.corrected), false);
});
