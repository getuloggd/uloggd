import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  COMMENTS_ANCHOR,
  PROFILE_COMMENTS_ANCHOR,
  commentAnchorTarget,
  linkedCommentId,
} from "@/features/comments/comment-anchors.ts";
import { commentHeadingClass } from "@/features/comments/components/comment-thread-classes.ts";
import { COMMENTS_ANCHOR as BUTTON_ANCHOR } from "@/components/shared/reactions.tsx";

/**
 * Where a link to a conversation lands (owner, 2026-10-22: "nem todos que
 * clico que deveria levar aos comentarios vai"). A card's comment button
 * opened the item's page at the top: following the link, the route's
 * skeleton is drawn first and the router, not finding the thread's heading
 * in it, drops the hash for good. `CommentAnchor` reads the hash instead,
 * waits for the target to be drawn and holds it in place while the page
 * above it streams in. The browser checks are in comments-anchor.spec.ts.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

test("the hashes the site links to name a thread or one comment", () => {
  // The card's button and the anchor read the same name.
  assert.equal(BUTTON_ANCHOR, COMMENTS_ANCHOR);
  assert.deepEqual(commentAnchorTarget(`#${COMMENTS_ANCHOR}`), {
    id: "content-comments-title",
    comment: false,
  });
  assert.deepEqual(commentAnchorTarget(`#${PROFILE_COMMENTS_ANCHOR}`), {
    id: "profile-comments-title",
    comment: false,
  });
  // Notifications, reports and "Copiar link" point at one comment.
  assert.deepEqual(commentAnchorTarget("#comment-9kQ2x_Ab-1"), {
    id: "comment-9kQ2x_Ab-1",
    comment: true,
  });
  // Anything else is somebody else's anchor, or nothing.
  for (const hash of [
    "",
    "#",
    "#developers-faq",
    "#comment-",
    "#comment-a b",
    '#comment-x"]',
    `#comment-${"a".repeat(65)}`,
    "#content-comments",
  ])
    assert.equal(commentAnchorTarget(hash), null, hash);
});

test("each thread's heading carries its anchor and keeps clear of the sticky header", async () => {
  for (const [file, id] of [
    ["src/features/comments/components/content-comments.tsx", COMMENTS_ANCHOR],
    [
      "src/features/comments/components/profile-comments.tsx",
      PROFILE_COMMENTS_ANCHOR,
    ],
  ]) {
    const source = await read(file);
    assert.match(
      source,
      new RegExp(`<h2 id="${id}" className=\\{commentHeadingClass\\}>`),
      file,
    );
  }
  // 96px, the room every other anchor on the site keeps under the 64px
  // header (`[data-pagination-start]`, the settings and safety pages).
  assert.ok(commentHeadingClass.split(" ").includes("scroll-mt-24"));
});

test("a link to one comment names its public id", () => {
  assert.equal(linkedCommentId("#comment-9kQ2x_Ab-1"), "9kQ2x_Ab-1");
  for (const hash of ["", `#${COMMENTS_ANCHOR}`, "#comment-", "#comment-a b"])
    assert.equal(linkedCommentId(hash), null, hash);
});

test("a thread opens the way to a linked comment, or sends the reader to its page", async () => {
  // Owner, 2026-10-25: a comment too deep to draw in place, or on a wall
  // not among the conversations it loaded, opens on its own page, where
  // the wall used to wait fifteen seconds and give up.
  const anchor = await read(
    "src/features/comments/components/comment-anchor.tsx",
  );
  assert.match(
    anchor,
    /export function useCommentLanding\([\s\S]*?commentLanding\(rows, publicId, \{ rootParent, complete \}\)[\s\S]*?router\.replace\(commentHref\(lang, elsewhere\)\)/,
  );
  const thread = await read(
    "src/features/comments/components/comment-thread.tsx",
  );
  assert.match(
    thread,
    /useCommentLanding\(\{ rows, rootParent, complete, lang \}\)/,
  );
  // The wall holds its thirty newest conversations; an item's thread is whole.
  const wall = await read(
    "src/features/comments/components/profile-comments.tsx",
  );
  assert.match(wall, /complete=\{false\}/);
  const item = await read(
    "src/features/comments/components/content-comments.tsx",
  );
  assert.doesNotMatch(item, /complete=/);
});

test("the anchor runs on every page, and the scroll reset leaves it the hash", async () => {
  const layout = await read("src/app/[lang]/layout.tsx");
  assert.match(layout, /<CommentAnchor \/>/);
  const reset = await read("src/components/layout/scroll-reset.tsx");
  assert.match(reset, /if \(window\.location\.hash\) return;/);
  const anchor = await read(
    "src/features/comments/components/comment-anchor.tsx",
  );
  // It reads both kinds of target, not only a comment's.
  assert.match(anchor, /commentAnchorTarget\(window\.location\.hash\)/);
  // A back or forward step, or a reload, goes to the conversation as well:
  // left to the browser, a streamed page came back wherever its height
  // allowed at the time, neither the reader's place nor the thread.
  assert.doesNotMatch(anchor, /"back_forward"|"popstate"/);
  assert.match(anchor, /window\.addEventListener\("hashchange", run\)/);
  // The reader scrolling ends the wait and the hold; a tap does not (a
  // cookie notice dismissed while the page loads is not taking over).
  assert.match(anchor, /\["wheel", "touchmove", "keydown"\]/);
  assert.doesNotMatch(anchor, /"touchstart"/);
  assert.equal(anchor.match(/addEventListener\(type, stop,/g)?.length, 1);
});
