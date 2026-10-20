import assert from "node:assert/strict";
import test from "node:test";
import {
  GALLERY_ACCEPT,
  GALLERY_BATCH_MAX,
  batchCounts,
  clipEncodeRequest,
  clipSignature,
  draftHeir,
  editable,
  galleryFileKind,
  galleryHref,
  galleryUploadReducer,
  hasOwnAudience,
  inFlight,
  landingAfterRun,
  newGalleryItem,
  publishable,
  publishedHref,
  readPublishAnswer,
  refusalReach,
  showsOwnAudience,
  type GalleryItem,
  type GalleryUploadState,
} from "@/features/screenshots/components/gallery-upload-model.ts";

/**
 * The gallery upload form's item state machine, replayed without a browser:
 * what joins a batch, what each action may change, and what the server's
 * answers become.
 */

const file = (name: string, type: string) =>
  new File([new Uint8Array(8)], name, { type });
const shot = (name = "a.png") =>
  newGalleryItem(file(name, "image/png"), "shot", `blob:${name}`);
const clip = (name = "a.webm") =>
  newGalleryItem(file(name, "video/webm"), "clip", `blob:${name}`);
const run = (
  state: GalleryUploadState,
  ...actions: Parameters<typeof galleryUploadReducer>[1][]
) => actions.reduce(galleryUploadReducer, state);
const empty: GalleryUploadState = { items: [] };

test("pictures in four formats are shots; any video is a clip, by type or name", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp", "image/avif"])
    assert.equal(galleryFileKind({ type, name: "x" }), "shot", type);
  assert.equal(galleryFileKind({ type: "image/gif", name: "x.gif" }), null);
  assert.equal(galleryFileKind({ type: "image/heic", name: "x.heic" }), null);
  for (const type of [
    "video/mp4",
    "video/quicktime",
    "video/webm",
    "video/x-matroska",
  ])
    assert.equal(galleryFileKind({ type, name: "x" }), "clip", type);
  // Matroska often comes without a type, or as an application.
  assert.equal(galleryFileKind({ type: "", name: "run.MKV" }), "clip");
  assert.equal(
    galleryFileKind({ type: "application/x-matroska", name: "run.mkv" }),
    "clip",
  );
  assert.equal(galleryFileKind({ type: "", name: "notes.txt" }), null);
  assert.equal(
    galleryFileKind({ type: "application/pdf", name: "a.mp4" }),
    null,
  );
  for (const part of ["image/avif", "video/*", ".mkv", ".mov"])
    assert.ok(GALLERY_ACCEPT.split(",").includes(part), part);
});

test("a batch holds ten, and what is past the room is not taken", () => {
  const many = Array.from({ length: 12 }, (_, index) => shot(`${index}.png`));
  const state = run(empty, { type: "add", items: many });
  assert.equal(GALLERY_BATCH_MAX, 10);
  assert.equal(state.items.length, 10);
  assert.equal(run(state, { type: "add", items: [shot()] }), state);
  // Keys are unique however fast files arrive.
  assert.equal(new Set(state.items.map((item) => item.key)).size, 10);
});

test("an item goes ready, waiting, compressing, sending, published, and stays published", () => {
  const item = clip();
  let state = run(empty, { type: "add", items: [item] });
  assert.equal(editable(state.items[0]), true);
  state = run(state, { type: "queue", keys: [item.key] });
  assert.equal(state.items[0].status.phase, "waiting");
  assert.equal(inFlight(state.items[0]), true);
  assert.equal(editable(state.items[0]), false);
  state = run(
    state,
    {
      type: "status",
      key: item.key,
      status: { phase: "compressing", state: "encoding", progress: 0.4 },
    },
    {
      type: "status",
      key: item.key,
      status: { phase: "sending", progress: 50 },
    },
    {
      type: "status",
      key: item.key,
      status: { phase: "published", id: "abc", kind: "clip" },
    },
  );
  assert.equal(state.items[0].status.phase, "published");
  // Nothing late from a cancelled pass undoes it.
  const after = run(state, {
    type: "status",
    key: item.key,
    status: { phase: "failed", failure: { code: "busy" } },
  });
  assert.equal(after.items[0].status.phase, "published");
  assert.equal(run(after, { type: "remove", key: item.key }), after);
  assert.equal(
    run(after, { type: "edit", key: item.key, edit: { description: "x" } }),
    after,
  );
});

test("fields lock while an item is on its way and open again when it fails", () => {
  const item = shot();
  let state = run(
    empty,
    { type: "add", items: [item] },
    {
      type: "queue",
      keys: [item.key],
    },
  );
  state = run(state, {
    type: "edit",
    key: item.key,
    edit: { description: "late" },
  });
  assert.equal(state.items[0].description, "");
  state = run(state, {
    type: "status",
    key: item.key,
    status: { phase: "failed", failure: { code: "busy" } },
  });
  state = run(state, {
    type: "edit",
    key: item.key,
    edit: { description: "now", spoilers: true },
  });
  assert.equal(state.items[0].description, "now");
  assert.equal(state.items[0].spoilers, true);
  // A failed item keeps what was set on it and is published again.
  assert.deepEqual(publishable(state.items), [item.key]);
});

test("an item being sent cannot be removed; one compressing can", () => {
  const a = clip("a.webm");
  const b = clip("b.webm");
  let state = run(empty, { type: "add", items: [a, b] });
  state = run(
    state,
    { type: "status", key: a.key, status: { phase: "sending", progress: 10 } },
    {
      type: "status",
      key: b.key,
      status: { phase: "compressing", state: "encoding", progress: 0.1 },
    },
  );
  assert.equal(run(state, { type: "remove", key: a.key }), state);
  assert.deepEqual(
    run(state, { type: "remove", key: b.key }).items.map((item) => item.key),
    [a.key],
  );
});

test("the browser's check may raise the mark, never lower one the author set", () => {
  const item = shot();
  let state = run(empty, { type: "add", items: [item] });
  state = run(state, { type: "screened", key: item.key, sensitive: true });
  assert.equal(state.items[0].sensitive, true);
  assert.equal(state.items[0].sensitiveAuto, true);
  state = run(state, {
    type: "edit",
    key: item.key,
    edit: { sensitive: false, sensitiveAuto: false },
  });
  assert.equal(
    run(state, { type: "screened", key: item.key, sensitive: false }),
    state,
  );
  const marked = run(empty, { type: "add", items: [shot()] });
  const own = run(marked, {
    type: "edit",
    key: marked.items[0].key,
    edit: { sensitive: true },
  });
  const checked = run(own, {
    type: "screened",
    key: own.items[0].key,
    sensitive: true,
  });
  assert.equal(checked.items[0].sensitiveAuto, false);
});

test("a video's length opens its trim on the first 30 s; a video the browser cannot show is marked", () => {
  const item = clip();
  const read = run(
    empty,
    { type: "add", items: [item] },
    {
      type: "clipRead",
      key: item.key,
      durationMs: 75_000.4,
    },
  );
  assert.deepEqual(
    {
      startMs: read.items[0].clip?.startMs,
      endMs: read.items[0].clip?.endMs,
      posterMs: read.items[0].clip?.posterMs,
      durationMs: read.items[0].clip?.durationMs,
    },
    { startMs: 0, endMs: 30_000, posterMs: 15_000, durationMs: 75_000 },
  );
  // Read once: a second report does not reset a trim already moved.
  const moved = run(read, {
    type: "trim",
    key: item.key,
    trim: { startMs: 5_000, endMs: 20_000, posterMs: 6_000 },
    posterChosen: true,
  });
  const again = run(moved, {
    type: "clipRead",
    key: item.key,
    durationMs: 75_000,
  });
  assert.equal(again, moved);
  assert.equal(moved.items[0].clip?.posterChosen, true);
  const unplayable = run(empty, { type: "add", items: [clip("b.mkv")] });
  const failed = run(unplayable, {
    type: "clipRead",
    key: unplayable.items[0].key,
    durationMs: null,
  });
  assert.equal(failed.items[0].clip?.unplayable, true);
  assert.equal(failed.items[0].clip?.durationMs, null);
});

test("a compressed clip is kept unless the cut, the sound or the browser's ability changed", () => {
  const settings = {
    startMs: 0,
    endMs: 30_000,
    posterMs: 15_000,
    durationMs: 60_000,
    unplayable: false,
    posterChosen: false,
    removeAudio: false,
  };
  const base = clipSignature(settings, true);
  assert.equal(clipSignature({ ...settings, posterMs: 2_000 }, true), base);
  assert.notEqual(clipSignature({ ...settings, endMs: 29_000 }, true), base);
  assert.notEqual(
    clipSignature({ ...settings, removeAudio: true }, true),
    base,
  );
  assert.equal(clipSignature(settings, false), "original");
  assert.equal(clipSignature({ ...settings, endMs: 1_000 }, false), "original");
  // Before the length is read, the sound still tells two compressions apart,
  // so turning "Remover áudio" on after a failure compresses again.
  const unread = { ...settings, startMs: 0, endMs: 0, durationMs: null };
  assert.notEqual(
    clipSignature({ ...unread, removeAudio: true }, true),
    clipSignature(unread, true),
  );
  assert.notEqual(
    clipSignature({ ...settings, removeAudio: true }, false),
    clipSignature(settings, false),
  );
});

test("the encoder is told to remove the sound even before the video's length is read", () => {
  // A video the browser cannot preview, or a phone that reads nothing until
  // it plays: no cut and no poster yet, and the sound still goes.
  const unread = {
    startMs: 0,
    endMs: 0,
    posterMs: 0,
    durationMs: null,
    unplayable: true,
    posterChosen: false,
    removeAudio: true,
  };
  assert.deepEqual(clipEncodeRequest(unread, true), { removeAudio: true });
  assert.deepEqual(clipEncodeRequest({ ...unread, removeAudio: false }, true), {
    removeAudio: false,
  });
  // Read, the cut and the poster go with it.
  const read = {
    ...unread,
    startMs: 1_000,
    endMs: 2_500,
    posterMs: 2_400,
    durationMs: 3_000,
    unplayable: false,
  };
  assert.deepEqual(clipEncodeRequest(read, true), {
    startMs: 1_000,
    endMs: 2_500,
    removeAudio: true,
    posterMs: 2_400,
  });
  // Where nothing can cut, the original goes whole or not at all, and a
  // sound it was asked to lose has it refused rather than sent.
  assert.deepEqual(clipEncodeRequest(read, false), {
    removeAudio: true,
    posterMs: 2_400,
  });
});

test("a draft whose picture is removed goes to the first shot still to go, never a clip", () => {
  const draft = { ...shot("draft.png"), key: "draft", file: null };
  const video = clip();
  const sent = {
    ...shot("sent.png"),
    status: { phase: "sending" as const, progress: 40 },
  };
  const done = {
    ...shot("done.png"),
    status: { phase: "published" as const, id: "s1", kind: "shot" as const },
  };
  const next = shot("next.png");
  const failed = {
    ...shot("failed.png"),
    status: { phase: "failed" as const, failure: { code: "network" } },
  };
  assert.equal(draftHeir([draft, video, sent, done, next], "draft"), next.key);
  assert.equal(draftHeir([draft, failed, next], "draft"), failed.key);
  // None listed: the next shot added takes it.
  assert.equal(draftHeir([draft, video, sent, done], "draft"), null);
  assert.equal(draftHeir([draft], "draft"), null);
});

test("a card shows its own audience with several items, or while it has its own", () => {
  const plain = shot();
  assert.equal(hasOwnAudience(plain), false);
  assert.equal(showsOwnAudience(plain, true), true);
  assert.equal(showsOwnAudience(plain, false), false);
  // Two items, the batch private and this one public: the other removed,
  // the card still says what it goes out as.
  const own = { ...plain, visibility: "PUBLIC" as const };
  assert.equal(hasOwnAudience(own), true);
  assert.equal(showsOwnAudience(own, false), true);
  const ownComments = { ...plain, commentsScope: "NOBODY" as const };
  assert.equal(showsOwnAudience(ownComments, false), true);
});

test("the route's answers: an id and kind, an old replica's id alone, or a code with its details", () => {
  assert.deepEqual(
    readPublishAnswer(true, { id: "p1", kind: "clip" }, "clip"),
    {
      published: { id: "p1", kind: "clip" },
    },
  );
  // A replica on the build before clips answers without a kind.
  assert.deepEqual(readPublishAnswer(true, { id: "p2" }, "shot"), {
    published: { id: "p2", kind: "shot" },
  });
  assert.deepEqual(readPublishAnswer(false, { error: "clip_codec" }, "clip"), {
    failure: { code: "clip_codec" },
  });
  assert.deepEqual(
    readPublishAnswer(
      false,
      { error: "clip_quota_daily", retry_after: "3600.2" },
      "clip",
    ),
    { failure: { code: "clip_quota_daily", retryAfter: 3601 } },
  );
  assert.deepEqual(
    readPublishAnswer(
      false,
      { error: "clip_quota_total", limit: "bytes" },
      "clip",
    ),
    { failure: { code: "clip_quota_total", limit: "bytes" } },
  );
  assert.deepEqual(readPublishAnswer(false, null, "shot"), {
    failure: { code: "unknown" },
  });
  assert.deepEqual(readPublishAnswer(true, { id: "" }, "shot"), {
    failure: { code: "unknown" },
  });
});

test("the hourly limit stands for every item, the clip quotas for every clip", () => {
  assert.equal(refusalReach({ code: "rate_limited" }), "all");
  assert.equal(
    refusalReach({ code: "clip_quota_daily", retryAfter: 9 }),
    "clips",
  );
  assert.equal(refusalReach({ code: "clip_quota_total" }), "clips");
  for (const code of ["busy", "clip_codec", "network", "screening_unavailable"])
    assert.equal(refusalReach({ code }), null, code);
  // A session that ended, or a browser now on another account: nothing
  // after it may go, or it would go up as somebody else.
  assert.equal(refusalReach({ code: "unauthorized" }), "all");
  assert.equal(refusalReach({ code: "account_changed" }), "all");
});

test("an item called back mid-send is cancelled: not editable, not on its way, removable", () => {
  const item: GalleryItem = { ...shot(), status: { phase: "cancelled" } };
  assert.equal(editable(item), false);
  assert.equal(inFlight(item), false);
  assert.deepEqual(publishable([item]), []);
  const state = run({ items: [item] }, { type: "remove", key: item.key });
  assert.deepEqual(state.items, []);
});

test("one item published goes to its page; several stay; the gallery opens on the kind posted", () => {
  const published = (item: GalleryItem, kind: "shot" | "clip", id: string) => ({
    ...item,
    status: { phase: "published" as const, id, kind },
  });
  const one = [published(clip(), "clip", "c1")];
  assert.equal(landingAfterRun(one, "pt-BR"), "/pt-BR/clip/c1");
  assert.equal(
    landingAfterRun([published(shot(), "shot", "s1")], "en"),
    "/en/shot/s1",
  );
  assert.equal(landingAfterRun([shot()], "en"), null);
  const several = [
    published(shot(), "shot", "s1"),
    published(clip(), "clip", "c1"),
  ];
  assert.equal(landingAfterRun(several, "es"), null);
  assert.equal(galleryHref(several, "es"), "/es/gallery?kind=shots");
  assert.equal(
    galleryHref([published(clip(), "clip", "c1"), clip()], "en"),
    "/en/gallery?kind=clips",
  );
  assert.equal(galleryHref([shot(), clip()], "en"), null);
  assert.equal(publishedHref("en", { id: "x", kind: "shot" }), "/en/shot/x");
  assert.deepEqual(batchCounts([shot(), clip(), clip()]), {
    shots: 1,
    clips: 2,
  });
});
