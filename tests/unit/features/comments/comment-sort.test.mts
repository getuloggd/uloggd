import assert from "node:assert/strict";
import test from "node:test";
import {
  buildThread,
  compareReplies,
  DEFAULT_REPLY_SORT,
  isReplySort,
  REPLY_SORTS,
  replyCounts,
  replyScore,
  type ReplyRank,
  type ThreadNode,
} from "@/features/comments/comment-tree";
import type { CommentRow } from "@/features/comments/comment-types";

/**
 * The order of a comment's replies on its page, Twitter's "Ordenar
 * respostas" (docs/architecture/frontend-styling.md, "The comment page"):
 * Relevantes by default (the opened comment's author's own replies first,
 * then likes plus twice the replies in the branch, a tie to the newer),
 * Recentes (newest first) and Mais curtidas (likes, a tie to the newer). Only
 * the first level moves; a reply's own branch stays oldest first, and a reply
 * the reader has just posted leads until the conversation is read again.
 * Item threads pass no order and keep theirs.
 */

const OPENED = "opened";
const AUTHOR = "opened-author";

let clock = 0;
/** A comment, a minute after the one made before it; `parent` by id. */
function row(
  id: string,
  parent: string | null,
  extra: Partial<CommentRow> = {},
): CommentRow {
  clock += 1;
  const at = new Date(Date.UTC(2026, 9, 26, 12, clock)).toISOString();
  return {
    id,
    public_id: `p-${id}`,
    parent_id: parent,
    author_id: "reader",
    body: `comment ${id}`,
    deleted_at: null,
    created_at: at,
    updated_at: at,
    username: "ana",
    display_name: null,
    avatar_url: null,
    verified: false,
    like_count: 0,
    liked_by_viewer: false,
    contains_spoilers: false,
    removed_by_staff: false,
    ...extra,
  };
}

/** The first level's ids, and each one's replies in brackets. */
function shape(nodes: ThreadNode[]): string {
  return nodes
    .map((node) => {
      const name = node.row ? node.id : `?${node.id}`;
      const inner = node.replies.length ? `(${shape(node.replies)})` : "";
      return `${name}${inner}`;
    })
    .join(" ");
}

/**
 * Four replies to the opened comment, oldest first:
 * - a: a like, nothing under it (score 1);
 * - b: no like, one reply under it (score 2), whose own two replies keep
 *   their order;
 * - c: by the opened comment's author, nothing under it (score 0);
 * - d: the newest, nothing (score 0).
 */
function conversation() {
  return [
    row("a", OPENED, { like_count: 1 }),
    row("b", OPENED),
    row("c", OPENED, { author_id: AUTHOR }),
    row("b1", "b"),
    row("d", OPENED),
  ];
}

const sorted = (
  rows: CommentRow[],
  by: (typeof REPLY_SORTS)[number],
  pinned: string[] = [],
) =>
  shape(
    buildThread(rows, {
      rootParent: OPENED,
      sort: { by, author: AUTHOR },
      pinned: new Set(pinned),
    }),
  );

test("the orders, their names in code and the default", () => {
  assert.deepEqual(REPLY_SORTS, ["relevant", "recent", "liked"]);
  assert.equal(DEFAULT_REPLY_SORT, "relevant");
  for (const sort of REPLY_SORTS) assert.ok(isReplySort(sort));
  for (const other of ["", "newest", "RELEVANT", null, undefined, 1])
    assert.equal(isReplySort(other), false, String(other));
});

test("relevant: the author's own replies first, then likes and twice the branch, a tie to the newer", () => {
  assert.equal(sorted(conversation(), "relevant"), "c b(b1) a d");
  // Likes count once and replies twice: three likes beat one reply.
  const liked = conversation().map((comment) =>
    comment.id === "a" ? { ...comment, like_count: 3 } : comment,
  );
  assert.equal(sorted(liked, "relevant"), "c a b(b1) d");
  // Among the author's own replies the same measure orders them.
  const two = [
    ...conversation(),
    row("e", OPENED, { author_id: AUTHOR, like_count: 2 }),
  ];
  assert.equal(sorted(two, "relevant"), "e c b(b1) a d");
});

test("recent: newest first", () => {
  assert.equal(sorted(conversation(), "recent"), "d c b(b1) a");
});

test("most liked: likes high first, a tie to the newer", () => {
  assert.equal(sorted(conversation(), "liked"), "a d c b(b1)");
});

test("a branch keeps the thread's order inside, oldest first, under every order", () => {
  const rows = [
    row("x", OPENED),
    row("x1", "x"),
    row("x2", "x", { like_count: 9 }),
    row("x3", "x"),
    row("y", OPENED, { like_count: 4 }),
  ];
  for (const by of REPLY_SORTS) {
    const thread = buildThread(rows, {
      rootParent: OPENED,
      sort: { by, author: AUTHOR },
      open: new Set(["x"]),
    });
    const x = thread.find((node) => node.id === "x");
    assert.deepEqual(
      x?.replies.map((node) => node.id),
      ["x1", "x2", "x3"],
      by,
    );
  }
});

test("a reply the reader has just posted leads under every order, the newest first", () => {
  const rows = [...conversation(), row("mine", OPENED), row("mine2", OPENED)];
  for (const by of REPLY_SORTS)
    assert.match(sorted(rows, by, ["mine", "mine2"]), /^mine2 mine /, by);
  // Read again (nothing pinned), it takes its place in the order.
  assert.equal(sorted(rows, "liked"), "a mine2 mine d c b(b1)");
  // A reply posted deeper down leaves the first level where it was.
  const deeper = [...conversation(), row("b2", "b")];
  assert.equal(sorted(deeper, "recent", ["b2"]), "d c b(b1 b2) a");
});

test("a removed reply ranks by what is left under it, and never as the author's", () => {
  const rows = [
    row("gone", OPENED, {
      author_id: AUTHOR,
      like_count: 5,
      deleted_at: "2026-10-26T13:00:00.000Z",
      body: "",
    }),
    row("gone1", "gone"),
    row("kept", OPENED, { like_count: 1 }),
  ];
  // Its likes no longer count and it is not the author's lead: one reply
  // under it is 2 against the other's 1.
  assert.equal(sorted(rows, "relevant"), "gone(gone1) kept");
  assert.equal(sorted(rows, "liked"), "kept gone(gone1)");
});

test("a reply under a comment the reader cannot see ranks by its branch", () => {
  // `hidden` is missing from the rows, so its reply hangs under a
  // placeholder on the first level, which ranks by what is under it.
  const rows = [row("solo", OPENED, { like_count: 1 }), row("h1", "hidden")];
  assert.equal(
    shape(
      buildThread(rows, {
        rootParent: OPENED,
        sort: { by: "relevant", author: AUTHOR },
      }),
    ),
    "?hidden(h1) solo",
  );
});

test("the measures an order is taken with: likes and the live replies in the branch", () => {
  const rows = [
    ...conversation(),
    row("gone", OPENED, {
      like_count: 4,
      deleted_at: "2026-10-26T13:00:00.000Z",
      body: "",
    }),
    row("gone1", "gone"),
    row("gone2", "gone1"),
    row("h1", "hidden"),
  ];
  const counts = replyCounts(rows, OPENED);
  assert.deepEqual(counts.get("a"), { likes: 1, branch: 0 });
  assert.deepEqual(counts.get("b"), { likes: 0, branch: 1 });
  // A removed reply's likes no longer count; every level under it does.
  assert.deepEqual(counts.get("gone"), { likes: 0, branch: 2 });
  // A hidden comment's placeholder, by the hidden comment's id.
  assert.deepEqual(counts.get("hidden"), { likes: 0, branch: 1 });
  // Only the first level is measured.
  assert.equal(counts.has("b1"), false);
});

test("ranked by the measures it was taken with, the order holds still when the conversation is read again", () => {
  const rows = conversation();
  const counts = replyCounts(rows, OPENED);
  // Read again after the reader answered inside d twice and liked it:
  // ranked by the fresh counts, the branch they are reading would jump.
  const reread = [
    ...rows.map((comment) =>
      comment.id === "d" ? { ...comment, like_count: 3 } : comment,
    ),
    row("d1", "d"),
    row("d2", "d"),
  ];
  const ranked = (by: (typeof REPLY_SORTS)[number], taken?: typeof counts) =>
    shape(
      buildThread(reread, {
        rootParent: OPENED,
        sort: { by, author: AUTHOR, counts: taken },
        pinned: new Set(["d1", "d2"]),
      }),
    );
  assert.equal(ranked("relevant"), "c d(d1 d2) b(b1) a");
  assert.equal(ranked("relevant", counts), "c b(b1) a d(d1 d2)");
  assert.equal(ranked("liked", counts), "a d(d1 d2) c b(b1)");

  // A reply that arrived since is measured as it is now.
  const arrived = [...reread, row("e", OPENED, { like_count: 5 })];
  assert.equal(
    shape(
      buildThread(arrived, {
        rootParent: OPENED,
        sort: { by: "liked", author: AUTHOR, counts },
      }),
    ),
    "e a d(d1 d2) c b(b1)",
  );
});

test("on the page, a reply just posted leads past the measures taken before it, then takes its place", () => {
  // The page's own path: its measures are taken when it loads or the
  // reader picks an order, before the reply exists; read again after the
  // post, the reply is missing from them and pinned.
  const before = conversation();
  const counts = replyCounts(before, OPENED);
  const after = [...before, row("mine", OPENED)];
  const drawn = (by: (typeof REPLY_SORTS)[number]) =>
    shape(
      buildThread(after, {
        rootParent: OPENED,
        sort: { by, author: AUTHOR, counts },
        pinned: new Set(["mine"]),
      }),
    );
  assert.equal(drawn("relevant"), "mine c b(b1) a d");
  assert.equal(drawn("recent"), "mine d c b(b1) a");
  assert.equal(drawn("liked"), "mine a d c b(b1)");
  // The next load: fresh measures and nothing pinned. Under Mais curtidas
  // the liked reply leads and the new one, the newest without a like,
  // comes second.
  assert.equal(
    shape(
      buildThread(after, {
        rootParent: OPENED,
        sort: {
          by: "liked",
          author: AUTHOR,
          counts: replyCounts(after, OPENED),
        },
      }),
    ),
    "a mine d c b(b1)",
  );
});

test("a like count sent as text is read as a number", () => {
  const rows = [
    row("text", OPENED, { like_count: "12" as unknown as number }),
    row("number", OPENED, { like_count: 3 }),
  ];
  assert.equal(sorted(rows, "liked"), "text number");
});

test("without an order a thread keeps its own, as every item's does", () => {
  const rows = conversation();
  assert.equal(shape(buildThread(rows, { rootParent: OPENED })), "d c b(b1) a");
  assert.equal(
    shape(buildThread(rows, { rootParent: OPENED, order: "oldest-first" })),
    "a b(b1) c d",
  );
});

test("the comparison on its own, for a thread that adopts it later", () => {
  const rank = (id: string, extra: Partial<ReplyRank>): ReplyRank => ({
    id,
    at: "2026-10-26T12:00:00.000Z",
    likes: 0,
    branch: 0,
    byAuthor: false,
    pinned: false,
    ...extra,
  });
  assert.equal(replyScore(rank("s", { likes: 3, branch: 2 })), 7);
  const older = rank("older", { at: "2026-10-26T11:00:00.000Z", likes: 2 });
  const newer = rank("newer", { likes: 2 });
  const author = rank("author", {
    byAuthor: true,
    at: "2026-10-26T12:30:00.000Z",
  });
  const pinned = rank("pinned", {
    pinned: true,
    at: "2026-10-26T10:00:00.000Z",
  });
  const order = (by: (typeof REPLY_SORTS)[number]) =>
    [older, newer, author, pinned]
      .sort(compareReplies(by))
      .map(({ id }) => id)
      .join(" ");
  assert.equal(order("relevant"), "pinned author newer older");
  assert.equal(order("recent"), "pinned author newer older");
  assert.equal(order("liked"), "pinned newer older author");
});
