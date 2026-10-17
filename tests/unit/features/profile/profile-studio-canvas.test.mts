import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  BLOCK_TYPES,
  createBlock,
  type BlockOf,
} from "@/features/profile/layout/layout-blocks.ts";
import type {
  BlockRequest,
  ProfileBundle,
} from "@/features/profile/layout/block-data.ts";
import {
  blockRequests,
  requestKey,
} from "@/features/profile/layout/block-data.ts";
import { CanvasReads } from "@/features/profile/studio/canvas-data.ts";
import { bodyText, oneLine } from "@/features/profile/studio/studio-blocks.ts";
import { pageGutter } from "@/features/profile/studio/studio-geometry.ts";
import {
  SAVED_QUIET_MS,
  emptyBlockNote,
  emptyBlockText,
  spokenStatus,
  type Spoken,
} from "@/features/profile/studio/studio-text.ts";
import type { UiLang } from "@/shared/i18n/ui-text.ts";

/**
 * The canvas's own rules around the renderer: block data is asked once per
 * read for the whole session (a title edit or a remount asks nothing), an
 * empty block explains itself to the owner in every language, pasted text
 * never trips the layout's text rules, and the device frame carries the
 * page's own margins.
 */

const LANGS: UiLang[] = ["pt-BR", "en", "es"];
const EM_DASH = String.fromCharCode(0x2014);

const bundle = {
  profile: { id: "owner-id", username: "owner" },
  viewerId: "owner-id",
  isOwner: true,
} as unknown as ProfileBundle;

function counting() {
  const asked: string[] = [];
  const settle: Record<string, (value: unknown) => void> = {};
  const fail: Record<string, (error: unknown) => void> = {};
  const read = (request: BlockRequest) => {
    asked.push(request.path);
    return new Promise<unknown>((resolve, reject) => {
      settle[request.path] = resolve;
      fail[request.path] = reject;
    });
  };
  return { asked, settle, fail, read };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a read is asked once, however many blocks or renders want it", async () => {
  const io = counting();
  const reads = new CanvasReads(io.read);
  const shelf = createBlock("games", "gamesblock1") as BlockOf<"games">;
  const requests = Object.values(blockRequests(shelf, bundle));
  assert.ok(requests.length > 0);
  reads.request(requests);
  reads.request(requests);
  // The same shelf with a new title asks the same questions.
  const retitled = { ...shelf, config: { ...shelf.config, title: "Novo" } };
  reads.request(Object.values(blockRequests(retitled, bundle)));
  assert.equal(io.asked.length, requests.length);

  const before = reads.signature(requests);
  for (const request of requests) io.settle[request.path]({ data: [] });
  await flush();
  assert.notEqual(reads.signature(requests), before);
  assert.equal(reads.entry(requests[0])?.state, "ready");

  // A different count is a different read.
  const longer = { ...shelf, config: { ...shelf.config, count: 3 } };
  reads.request(Object.values(blockRequests(longer, bundle)));
  assert.equal(io.asked.length, requests.length + 1);
});

test("an optional read that fails is an answer of nothing; others can be retried", async () => {
  const io = counting();
  const reads = new CanvasReads(io.read);
  const optional: BlockRequest = { path: "/a", base: "v1", optional: true };
  const required: BlockRequest = { path: "/b", base: "v1" };
  reads.request([optional, required]);
  io.fail["/a"](new Error("gone"));
  io.fail["/b"](new Error("down"));
  await flush();
  const answer = reads.entry(optional);
  assert.equal(answer?.state, "ready");
  assert.equal(answer?.state === "ready" ? answer.value : "x", null);
  assert.equal(reads.entry(required)?.state, "error");

  reads.retry([optional, required]);
  assert.deepEqual(io.asked, ["/a", "/b", "/b"]);
  assert.equal(reads.entry(required)?.state, "loading");
});

test("listeners hear every answer and can stop listening", async () => {
  const io = counting();
  const reads = new CanvasReads(io.read);
  let heard = 0;
  const stop = reads.subscribe(() => heard++);
  const request: BlockRequest = { path: "/c", base: "site" };
  reads.request([request]);
  io.settle["/c"]({});
  await flush();
  assert.equal(heard, 2);
  stop();
  reads.retry([request]);
  assert.equal(heard, 2);
  assert.equal(requestKey(request), "site:/c");
});

test("every block that can be empty tells the owner what will show there", () => {
  for (const lang of LANGS) {
    const note = emptyBlockNote(lang);
    assert.ok(note.length > 10);
    assert.ok(!note.includes(EM_DASH));
    for (const type of BLOCK_TYPES) {
      const text = emptyBlockText(lang, createBlock(type, "block00001"));
      assert.ok(text.length > 10, `${type} in ${lang}`);
      assert.ok(!text.includes(EM_DASH), `${type} in ${lang}`);
    }
  }
  const picked = createBlock("games", "gamesblock1") as BlockOf<"games">;
  const none = emptyBlockText("en", {
    ...picked,
    config: { ...picked.config, source: "selected", slugs: [] },
  });
  const missing = emptyBlockText("en", {
    ...picked,
    config: { ...picked.config, source: "selected", slugs: ["zelda"] },
  });
  assert.notEqual(none, missing);
  // The languages are really different sentences.
  const shot = createBlock("image", "imageblock1");
  assert.equal(
    new Set(LANGS.map((lang) => emptyBlockText(lang, shot))).size,
    3,
  );
});

test("pasted text fits the layout's text rules", () => {
  assert.equal(oneLine("Meus\njogos\r\nfavoritos"), "Meus jogos favoritos");
  assert.equal(oneLine("a\tb"), "a b");
  assert.equal(oneLine("a\u0000b\u007fc\u0085d"), "abcd");
  assert.equal(oneLine("sem nada"), "sem nada");
  assert.equal(bodyText("# T\n\n\tlista\r\n"), "# T\n\n\tlista\r\n");
  assert.equal(bodyText("a\u0000b\u000bc\u001bd"), "abcd");
});

test("the device frame carries the public page's margins", () => {
  const page = defaultLayout().page;
  assert.equal(pageGutter("mobile", page), 12);
  assert.equal(pageGutter("tablet", page), 24);
  assert.equal(pageGutter("desktop", page), 32);
  for (const device of ["mobile", "tablet", "desktop"] as const)
    assert.equal(pageGutter(device, { width: "wide" }), 12);
});

test("the canvas draws blocks through the renderer, never its own copy", () => {
  const canvas = readFileSync(
    new URL(
      "../../../../src/features/profile/studio/studio-canvas.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  const body = readFileSync(
    new URL(
      "../../../../src/features/profile/studio/canvas-block-body.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  for (const frame of [
    "LayoutPage",
    "LayoutSection",
    "LayoutColumn",
    "LayoutBlockFrame",
  ])
    assert.ok(canvas.includes(`<${frame}`), frame);
  assert.ok(body.includes("<BlockView"));
  assert.ok(body.includes("<BlockSkeleton"));
  // While editing, the page's content cannot be used.
  assert.match(canvas, /inert=\{/);
});

test("saving is heard when it matters, not at every pause", () => {
  const start: Spoken = { text: "", problem: false, savedAt: 0, n: 0 };
  const at = (ms: number) => new Date(Date.UTC(2026, 0, 1) + ms).toISOString();
  const base = Date.parse(at(0));
  let spoken = spokenStatus({ ...start, savedAt: base }, "en", {
    state: "pending",
  });
  spoken = spokenStatus(spoken, "en", { state: "saving" });
  spoken = spokenStatus(spoken, "en", { state: "saved", at: at(5_000) });
  // Typing, a pause, saved: nothing said.
  assert.equal(spoken.n, 0);
  // Offline: said once, not again for the next attempt.
  spoken = spokenStatus(spoken, "en", {
    state: "retrying",
    attempt: 1,
    delay: 2_000,
  });
  assert.equal(spoken.n, 1);
  assert.equal(spoken.problem, true);
  spoken = spokenStatus(spoken, "en", {
    state: "retrying",
    attempt: 2,
    delay: 5_000,
  });
  assert.equal(spoken.n, 1);
  // Back to saved: the end of the problem is said.
  spoken = spokenStatus(spoken, "en", { state: "saved", at: at(9_000) });
  assert.equal(spoken.n, 2);
  assert.equal(spoken.problem, false);
  // A quiet minute later, "saved" is said again.
  spoken = spokenStatus(spoken, "en", {
    state: "saved",
    at: at(9_000 + SAVED_QUIET_MS),
  });
  assert.equal(spoken.n, 3);
  spoken = spokenStatus(spoken, "en", { state: "conflict", serverVersion: 4 });
  assert.equal(spoken.n, 4);
  assert.ok(spoken.text.length > 0);
});
