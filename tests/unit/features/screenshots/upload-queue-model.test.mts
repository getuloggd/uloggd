import assert from "node:assert/strict";
import test from "node:test";
import {
  newGalleryItem,
  type GalleryItem,
} from "@/features/screenshots/components/gallery-upload-model.ts";
import {
  accountChangeLoad,
  emptyGalleryQueue,
  findQueued,
  galleryQueueReducer,
  handedOver,
  itemBeingSent,
  queueSending,
  queueWorking,
  trayBatches,
  unsentItems,
  type GalleryQueueAction,
  type GalleryQueueState,
  type QueuedSend,
} from "@/features/screenshots/upload/upload-queue-model.ts";

/**
 * The gallery's upload queue as a state machine, replayed without a
 * browser: batches attached to a dialog and handed to the tray, items
 * queued in order across batches, one on its way at a time, what each
 * answer does to the rest, and what calling an item back leaves.
 */

const file = (name: string, type: string) =>
  new File([new Uint8Array(8)], name, { type });
const shot = (name = "a.png") =>
  newGalleryItem(file(name, "image/png"), "shot", `blob:${name}`);
const clip = (name = "a.webm") =>
  newGalleryItem(file(name, "video/webm"), "clip", `blob:${name}`);
const game = { id: 7, slug: "e2e-game-1", name: "Game" };
const send: QueuedSend = {
  visibility: "PUBLIC",
  commentsScope: "EVERYONE",
  draft: null,
};
const run = (state: GalleryQueueState, ...actions: GalleryQueueAction[]) =>
  actions.reduce(galleryQueueReducer, state);
const sends = (...items: GalleryItem[]) =>
  Object.fromEntries(items.map((item) => [item.key, send]));
const phase = (state: GalleryQueueState, item: GalleryItem) =>
  findQueued(state, item.key)?.item.status.phase ?? "gone";

/** A dialog open on game 7 with these items listed. */
function opened(id: string, ...items: GalleryItem[]) {
  return run(
    emptyGalleryQueue,
    { type: "attach", batch: { id, game, viewer: "viewer-a", items: [] } },
    { type: "item", id, action: { type: "add", items } },
  );
}

test("publishing queues the items in order and marks them waiting; each goes in turn", () => {
  const a = shot("a.png");
  const b = clip("b.webm");
  const c = shot("c.png");
  let state = opened("one", a, b, c);
  assert.equal(queueWorking(state), false);
  state = run(state, { type: "enqueue", id: "one", sends: sends(a, b) });
  assert.deepEqual(state.pending, [a.key, b.key]);
  assert.equal(phase(state, a), "waiting");
  assert.equal(phase(state, c), "ready");
  assert.deepEqual(state.batches[0].run, { total: 2, done: 0 });
  assert.equal(queueWorking(state), true);
  // Queued twice is queued once.
  assert.equal(
    run(state, { type: "enqueue", id: "one", sends: sends(a) }),
    state,
  );

  // Only the first in line begins.
  assert.equal(run(state, { type: "begin", key: b.key }), state);
  state = run(state, { type: "begin", key: a.key });
  assert.equal(state.current, a.key);
  assert.deepEqual(state.pending, [b.key]);
  // Nothing else begins while one is on its way.
  assert.equal(run(state, { type: "begin", key: b.key }), state);

  state = run(
    state,
    {
      type: "item",
      id: "one",
      action: {
        type: "status",
        key: a.key,
        status: { phase: "sending", progress: 0 },
      },
    },
    { type: "sent", key: a.key, loaded: 100, total: 1_000, now: 1_000 },
    { type: "sent", key: a.key, loaded: 600, total: 1_000, now: 1_500 },
  );
  assert.equal(state.transfers[a.key].loaded, 600);
  assert.deepEqual(findQueued(state, a.key)?.item.status, {
    phase: "sending",
    progress: 60,
  });
  state = run(state, { type: "uploaded", key: a.key });
  assert.equal(state.transfers[a.key].processing, true);
  assert.deepEqual(findQueued(state, a.key)?.item.status, {
    phase: "sending",
    progress: null,
  });
  state = run(state, {
    type: "settle",
    key: a.key,
    outcome: { published: { id: "s1", kind: "shot" } },
  });
  assert.equal(state.current, null);
  assert.equal(phase(state, a), "published");
  assert.deepEqual(state.batches[0].run, { total: 2, done: 1 });
  // The bytes of what went up are kept for the batch's count.
  assert.equal(state.transfers[a.key].total, 1_000);
  // A late count for an item no longer on its way changes nothing.
  assert.equal(
    run(state, { type: "sent", key: a.key, loaded: 1, total: 1_000, now: 9 }),
    state,
  );

  state = run(
    state,
    { type: "begin", key: b.key },
    {
      type: "settle",
      key: b.key,
      outcome: { published: { id: "c1", kind: "clip" } },
    },
  );
  assert.equal(queueWorking(state), false);
  // The run ends once nothing of the batch is waiting or on its way.
  assert.equal(state.batches[0].run, null);
});

test("items go in the order they were queued, across dialogs", () => {
  const a = shot("a.png");
  const b = shot("b.png");
  let state = opened("one", a);
  state = run(
    state,
    { type: "enqueue", id: "one", sends: sends(a) },
    { type: "detach", id: "one" },
    {
      type: "attach",
      batch: { id: "two", game, viewer: "viewer-a", items: [b] },
    },
    { type: "enqueue", id: "two", sends: sends(b) },
  );
  assert.deepEqual(state.pending, [a.key, b.key]);
  assert.deepEqual(
    trayBatches(state).map((batch) => batch.id),
    ["one"],
  );
});

test("the hourly limit fails everything after it; a clip quota only the clips; the session, everything", () => {
  const first = shot("first.png");
  const otherClip = clip("other.webm");
  const otherShot = shot("other.png");
  const queued = run(opened("one", first, otherClip, otherShot), {
    type: "enqueue",
    id: "one",
    sends: sends(first, otherClip, otherShot),
  });
  const refused = (code: string) =>
    run(
      queued,
      { type: "begin", key: first.key },
      { type: "settle", key: first.key, outcome: { failure: { code } } },
    );

  const limited = refused("rate_limited");
  assert.deepEqual(limited.pending, []);
  for (const item of [first, otherClip, otherShot])
    assert.equal(phase(limited, item), "failed");
  assert.equal(limited.batches[0].run, null);

  const quota = refused("clip_quota_daily");
  assert.deepEqual(quota.pending, [otherShot.key]);
  assert.equal(phase(quota, otherClip), "failed");
  assert.equal(phase(quota, otherShot), "waiting");
  assert.deepEqual(quota.batches[0].run, { total: 3, done: 2 });

  for (const code of ["unauthorized", "account_changed"]) {
    const ended = refused(code);
    assert.deepEqual(ended.pending, [], code);
    assert.equal(phase(ended, otherShot), "failed", code);
  }

  // Anything else is the item's own: the rest carry on.
  const busy = refused("busy");
  assert.deepEqual(busy.pending, [otherClip.key, otherShot.key]);
  assert.equal(phase(busy, first), "failed");
  // A failure drops its byte count: it goes again as a new send.
  assert.equal(busy.transfers[first.key], undefined);
});

test("a failed item goes again with what it was queued with, compressed clip and all", () => {
  const a = clip();
  let state = run(
    opened("one", a),
    {
      type: "enqueue",
      id: "one",
      sends: { [a.key]: { ...send, visibility: "PRIVATE" } },
    },
    { type: "begin", key: a.key },
    { type: "settle", key: a.key, outcome: { failure: { code: "busy" } } },
  );
  assert.equal(phase(state, a), "failed");
  state = run(state, { type: "retry", key: a.key });
  assert.equal(phase(state, a), "waiting");
  assert.deepEqual(state.pending, [a.key]);
  assert.equal(state.sends[a.key].visibility, "PRIVATE");
  assert.deepEqual(state.batches[0].run, { total: 1, done: 0 });
  // Retrying something that did not fail does nothing.
  assert.equal(run(state, { type: "retry", key: a.key }), state);
});

test("called back: one waiting leaves; one being compressed or prepared leaves; one whose request left stays, cancelled", () => {
  const a = shot("a.png");
  const b = clip("b.webm");
  const c = shot("c.png");
  let state = run(opened("one", a, b, c), {
    type: "enqueue",
    id: "one",
    sends: sends(a, b, c),
  });
  // c, waiting: out of the queue and the batch, out of the run's count.
  state = run(state, {
    type: "item",
    id: "one",
    action: { type: "remove", key: c.key },
  });
  assert.equal(phase(state, c), "gone");
  assert.deepEqual(state.pending, [a.key, b.key]);
  assert.deepEqual(state.batches[0].run, { total: 2, done: 0 });
  assert.equal(state.sends[c.key], undefined);

  // a, being sent, is called back by the runner: it stays, said so.
  state = run(
    state,
    { type: "begin", key: a.key },
    {
      type: "item",
      id: "one",
      action: {
        type: "status",
        key: a.key,
        status: { phase: "sending", progress: 40 },
      },
    },
  );
  // The reducer never removes the item on its way; the runner calls it back.
  assert.equal(
    run(state, {
      type: "item",
      id: "one",
      action: { type: "remove", key: a.key },
    }),
    state,
  );
  state = run(state, {
    type: "settle",
    key: a.key,
    outcome: { aborted: true, requested: true },
  });
  assert.equal(phase(state, a), "cancelled");
  assert.equal(state.current, null);

  // b, being compressed, is called back: it leaves.
  state = run(
    state,
    { type: "begin", key: b.key },
    {
      type: "item",
      id: "one",
      action: {
        type: "status",
        key: b.key,
        status: { phase: "compressing", state: "encoding", progress: 0.4 },
      },
    },
  );
  assert.ok(state.peaks[b.key] > 0);
  state = run(state, {
    type: "settle",
    key: b.key,
    outcome: { aborted: true },
  });
  assert.equal(phase(state, b), "gone");
  assert.equal(state.peaks[b.key], undefined);

  // A cancelled send may be sent again.
  state = run(state, { type: "retry", key: a.key });
  assert.equal(phase(state, a), "waiting");

  // A shot called back while it is still being prepared reads "Enviando",
  // but its request never left: nothing reached the server, so it leaves
  // rather than saying the server may have it.
  const d = shot("d.png");
  let prepared = run(
    opened("two", d),
    { type: "enqueue", id: "two", sends: sends(d) },
    { type: "begin", key: d.key },
    {
      type: "item",
      id: "two",
      action: {
        type: "status",
        key: d.key,
        status: { phase: "sending", progress: 0 },
      },
    },
  );
  prepared = run(prepared, {
    type: "settle",
    key: d.key,
    outcome: { aborted: true, requested: false },
  });
  assert.equal(phase(prepared, d), "gone");
  assert.equal(prepared.current, null);
});

test("the peak of a compression holds when the encoder starts a second pass", () => {
  const a = clip();
  const at = (state: string, progress: number) =>
    ({
      type: "item",
      id: "one",
      action: {
        type: "status",
        key: a.key,
        status: { phase: "compressing", state, progress },
      },
    }) as GalleryQueueAction;
  const state = run(
    opened("one", a),
    { type: "enqueue", id: "one", sends: sends(a) },
    { type: "begin", key: a.key },
    at("encoding", 0.9),
    at("switching", 0),
  );
  assert.ok(state.peaks[a.key] >= 0.85 * 0.9 - 1e-9);
});

test("closing the dialog drops what was only written, keeps what is going, and forgets a finished batch", () => {
  const written = shot("written.png");
  const going = shot("going.png");
  let state = run(
    opened("one", written, going),
    { type: "enqueue", id: "one", sends: sends(going) },
    { type: "detach", id: "one" },
  );
  assert.equal(phase(state, written), "gone");
  assert.equal(phase(state, going), "waiting");
  assert.equal(state.batches[0].attached, false);
  assert.deepEqual(
    trayBatches(state).map((batch) => batch.id),
    ["one"],
  );
  assert.ok(state.batches[0].items.every(handedOver));

  // A dialog whose items all went up while it was open leaves nothing for
  // the tray: it showed them.
  const shown = shot("shown.png");
  const finished = run(
    opened("two", shown),
    { type: "enqueue", id: "two", sends: sends(shown) },
    { type: "begin", key: shown.key },
    {
      type: "settle",
      key: shown.key,
      outcome: { published: { id: "s9", kind: "shot" } },
    },
    { type: "detach", id: "two" },
  );
  assert.deepEqual(finished.batches, []);
  // Nothing was handed over: nothing stays.
  assert.deepEqual(
    run(opened("three", shot()), { type: "detach", id: "three" }).batches,
    [],
  );
  // Opening the batch again attaches it, and the tray stops showing it.
  state = run(state, {
    type: "attach",
    batch: { id: "one", game, viewer: "viewer-a", items: [] },
  });
  assert.deepEqual(trayBatches(state), []);
});

test("a batch the tray finished with makes room when the next dialog closes", () => {
  const old = shot("old.png");
  const next = shot("next.png");
  const done = run(
    opened("one", old),
    { type: "enqueue", id: "one", sends: sends(old) },
    { type: "detach", id: "one" },
    { type: "begin", key: old.key },
    {
      type: "settle",
      key: old.key,
      outcome: { published: { id: "s1", kind: "shot" } },
    },
  );
  assert.deepEqual(
    trayBatches(done).map((batch) => batch.id),
    ["one"],
  );
  const state = run(
    done,
    {
      type: "attach",
      batch: { id: "two", game, viewer: "viewer-a", items: [next] },
    },
    { type: "enqueue", id: "two", sends: sends(next) },
    { type: "detach", id: "two" },
  );
  assert.deepEqual(
    trayBatches(state).map((batch) => batch.id),
    ["two"],
  );
});

test("dismissing the tray takes what is finished and leaves what is going", () => {
  const a = shot("a.png");
  const b = shot("b.png");
  let state = run(
    opened("one", a),
    { type: "enqueue", id: "one", sends: sends(a) },
    { type: "detach", id: "one" },
    { type: "begin", key: a.key },
    { type: "settle", key: a.key, outcome: { failure: { code: "busy" } } },
    {
      type: "attach",
      batch: { id: "two", game, viewer: "viewer-a", items: [b] },
    },
    { type: "enqueue", id: "two", sends: sends(b) },
    { type: "detach", id: "two" },
  );
  state = run(state, { type: "dismiss" });
  assert.deepEqual(
    state.batches.map((batch) => batch.id),
    ["two"],
  );
  assert.equal(state.sends[a.key], undefined);
});

test("an account change: what has not started leaves, or fails saying why; what fails or goes is unsent", () => {
  const a = shot("a.png");
  const b = shot("b.png");
  const c = shot("c.png");
  const going = run(
    opened("one", a, b, c),
    { type: "enqueue", id: "one", sends: sends(a, b, c) },
    { type: "begin", key: a.key },
    {
      type: "item",
      id: "one",
      action: {
        type: "status",
        key: a.key,
        status: { phase: "sending", progress: 10 },
      },
    },
  );
  assert.deepEqual(
    unsentItems(going).map((item) => item.key),
    [a.key, b.key, c.key],
  );

  // What the question says: two not started, one being sent, none failed.
  assert.deepEqual(accountChangeLoad(going), {
    cancelled: 2,
    sending: "shot",
    failed: 0,
  });
  assert.equal(itemBeingSent(going)?.key, a.key);

  // Asked and agreed: b and c leave; a, already being sent, goes on.
  const cancelled = run(going, { type: "cancelPending" });
  assert.deepEqual(cancelled.pending, []);
  assert.equal(phase(cancelled, b), "gone");
  assert.equal(phase(cancelled, a), "sending");
  assert.equal(cancelled.current, a.key);

  // Another tab moved the browser: b and c fail with the reason.
  const stopped = run(going, {
    type: "stopPending",
    failure: { code: "account_changed" },
  });
  assert.deepEqual(stopped.pending, []);
  assert.deepEqual(findQueued(stopped, c.key)?.item.status, {
    phase: "failed",
    failure: { code: "account_changed" },
  });
  assert.deepEqual(stopped.batches[0].run, { total: 3, done: 2 });
  // Failed items are not "on their way": the question says them apart.
  assert.deepEqual(accountChangeLoad(stopped), {
    cancelled: 0,
    sending: "shot",
    failed: 2,
  });
  // A clip being compressed has sent nothing: it is cancelled, not waited for.
  const e = clip("e.webm");
  const compressing = run(
    opened("three", e),
    { type: "enqueue", id: "three", sends: sends(e) },
    { type: "begin", key: e.key },
    {
      type: "item",
      id: "three",
      action: {
        type: "status",
        key: e.key,
        status: { phase: "compressing", state: "encoding", progress: 0.2 },
      },
    },
  );
  assert.equal(itemBeingSent(compressing), null);
  assert.deepEqual(accountChangeLoad(compressing), {
    cancelled: 1,
    sending: null,
    failed: 0,
  });
  // The screen's clock runs only while bytes go out.
  assert.equal(queueSending(going), false);
  const counting = run(going, {
    type: "sent",
    key: a.key,
    loaded: 10,
    total: 100,
    now: 1_000,
  });
  assert.equal(queueSending(counting), true);
  assert.equal(
    queueSending(run(counting, { type: "uploaded", key: a.key })),
    false,
  );
  assert.equal(
    run(emptyGalleryQueue, { type: "cancelPending" }),
    emptyGalleryQueue,
  );
});
