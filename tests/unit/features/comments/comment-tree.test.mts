import assert from "node:assert/strict";
import test from "node:test";
import {
  buildThread,
  canReplyAt,
  commentLanding,
  type ThreadNode,
} from "@/features/comments/comment-tree";
import type { CommentRow } from "@/features/comments/comment-types";
import {
  COLLAPSE_AFTER,
  COLLAPSED_SHOWN,
  COMMENT_LEVELS,
  INLINE_LEVELS,
} from "@/features/comments/comments";

/**
 * A thread as every surface draws it (`CommentThread`): placeholders for
 * parents the reader cannot see, three levels in place and "Continuar
 * conversa" below them, more than three replies folded after two, the way
 * opened to a linked comment, and Reply wherever the database takes one.
 */

let clock = 0;
/** A comment, a minute after the one made before it; `parent` by id. */
function row(
  id: string,
  parent: string | null,
  extra: Partial<CommentRow> = {},
): CommentRow {
  clock += 1;
  const at = new Date(Date.UTC(2026, 9, 25, 12, clock)).toISOString();
  return {
    id,
    public_id: `p-${id}`,
    parent_id: parent,
    author_id: "author",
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

const deleted = { deleted_at: "2026-10-25T13:00:00.000Z", body: "" };

/** The drawn tree as `id(children...)`, folds and continuations marked. */
function shape(nodes: ThreadNode[]): string {
  return nodes
    .map((node) => {
      const name = node.row ? node.id : `?${node.id}`;
      const marks = [
        node.folded ? `+${node.folded}@${node.foldAt}` : "",
        node.continued ? `>${node.continued}` : "",
      ].join("");
      const inner = node.replies.length ? `(${shape(node.replies)})` : "";
      return `${name}${marks}${inner}`;
    })
    .join(" ");
}

test("the constants are the decided ones", () => {
  assert.equal(INLINE_LEVELS, 3);
  assert.equal(COLLAPSE_AFTER, 3);
  assert.equal(COLLAPSED_SHOWN, 2);
  assert.deepEqual(COMMENT_LEVELS, { content: 6, profile: 6 });
});

test("the first level is newest first, replies oldest first, and the page's first level oldest first", () => {
  const rows = [row("a", null), row("b", null), row("a1", "a"), row("a2", "a")];
  assert.equal(shape(buildThread(rows)), "b a(a1 a2)");
  assert.equal(
    shape(buildThread(rows, { order: "oldest-first" })),
    "a(a1 a2) b",
  );
  // Under an opened comment its replies are the first level.
  assert.equal(
    shape(
      buildThread(rows.slice(2), { rootParent: "a", order: "oldest-first" }),
    ),
    "a1 a2",
  );
});

test("a reply whose parent the reader cannot see hangs under a placeholder", () => {
  // `x` was written by someone the reader blocked: the API leaves it out.
  const rows = [
    row("a", null),
    row("x1", "x"),
    row("x2", "x"),
    row("x1a", "x1"),
  ];
  const tree = buildThread(rows);
  assert.equal(shape(tree), "?x(x1(x1a) x2) a");
  const placeholder = tree[0];
  assert.equal(placeholder.row, null);
  assert.equal(placeholder.level, 0);
  assert.equal(placeholder.replies[0].level, 1);
  // Never a comment of its own on the first level.
  assert.ok(!tree.some((node) => node.id === "x1"));
});

test("a removed comment stays while a reply under it does, and goes when none does", () => {
  const rows = [
    row("a", null, deleted),
    row("a1", "a"),
    row("b", null, deleted),
    row("c", null),
    row("c1", "c", deleted),
    row("c1a", "c1", deleted),
  ];
  assert.equal(shape(buildThread(rows)), "c a(a1)");
});

test("three levels are drawn in place, and the third counts what is under it", () => {
  const rows = [
    row("a", null),
    row("b", "a"),
    row("c", "b"),
    row("d", "c"),
    row("e", "d"),
    row("f", "c", deleted),
    row("f1", "f"),
  ];
  const tree = buildThread(rows);
  // d, e and f1 are live under c; f is a tombstone and not counted.
  assert.equal(shape(tree), "a(b(c>3))");
  const c = tree[0].replies[0].replies[0];
  assert.equal(c.level, INLINE_LEVELS - 1);
  assert.deepEqual(c.replies, []);
});

test("more than three replies fold after two, and open in place", () => {
  const four = [
    row("a", null),
    row("a1", "a"),
    row("a2", "a"),
    row("a3", "a"),
    row("a4", "a"),
  ];
  assert.equal(shape(buildThread(four)), "a+2@2(a1 a2)");
  assert.equal(
    shape(buildThread(four, { open: new Set(["a"]) })),
    "a(a1 a2 a3 a4)",
  );
  // Three are all shown.
  assert.equal(shape(buildThread(four.slice(0, 4))), "a(a1 a2 a3)");
  // Removed replies with nothing under them are not counted as folded.
  assert.equal(
    shape(buildThread([...four, row("a5", "a", deleted)])),
    "a+2@2(a1 a2)",
  );
});

test("what the reader has just posted is drawn past a fold and below the last level", () => {
  const rows = [
    row("a", null),
    row("a1", "a"),
    row("a2", "a"),
    row("a3", "a"),
    row("a4", "a"),
    row("b", null),
    row("b1", "b"),
    row("b2", "b1"),
    row("b3", "b2"),
    row("b4", "b2"),
  ];
  const tree = buildThread(rows, { pinned: new Set(["a4", "b3"]) });
  // a4 after the fold's row, the one between it and the first two folded;
  // b3 drawn under b2 at the fourth level, b4 still behind the link.
  assert.equal(shape(tree), "b(b1(b2>1(b3))) a+1@2(a1 a2 a4)");
  const b3 = tree[0].replies[0].replies[0].replies[0];
  assert.equal(b3.level, INLINE_LEVELS);
});

test("a link to a comment opens the folds on its way", () => {
  const rows = [
    row("a", null),
    row("a1", "a"),
    row("a2", "a"),
    row("a3", "a"),
    row("a4", "a"),
    row("a4x", "a4"),
  ];
  assert.deepEqual(commentLanding(rows, "p-a"), { kind: "thread", open: [] });
  const landing = commentLanding(rows, "p-a4x");
  assert.deepEqual(landing, { kind: "thread", open: ["a4", "a"] });
  if (landing.kind !== "thread") return;
  // Opened, the linked comment is drawn.
  const tree = buildThread(rows, { open: new Set(landing.open) });
  assert.equal(shape(tree), "a(a1 a2 a3 a4(a4x))");
});

test("a comment below the levels drawn in place, or not loaded on a wall, is opened on its page", () => {
  const rows = [row("a", null), row("b", "a"), row("c", "b"), row("d", "c")];
  assert.deepEqual(commentLanding(rows, "p-c"), {
    kind: "thread",
    open: ["b", "a"],
  });
  assert.deepEqual(commentLanding(rows, "p-d"), { kind: "page" });
  // Not here: an item's thread is whole, so it is nowhere to go to; a wall
  // holds its thirty newest conversations, so the page may have it.
  assert.deepEqual(commentLanding(rows, "p-zz"), { kind: "none" });
  assert.deepEqual(commentLanding(rows, "p-zz", { complete: false }), {
    kind: "page",
  });
  // A removed comment with nothing under it is drawn nowhere.
  assert.deepEqual(commentLanding([...rows, row("e", "a", deleted)], "p-e"), {
    kind: "none",
  });
  // Under a hidden parent, the placeholder is the first level.
  assert.deepEqual(commentLanding([row("y1", "y")], "p-y1"), {
    kind: "thread",
    open: ["y"],
  });
  // Under an opened comment, levels count from its replies.
  assert.deepEqual(commentLanding(rows.slice(1), "p-d", { rootParent: "a" }), {
    kind: "thread",
    open: ["c", "b"],
  });
});

test("Reply shows wherever the database takes a reply", () => {
  // Six levels on both: a reply to the fifth level lands on the sixth, the
  // last; the sixth takes none (the wall offered Reply there).
  for (const kind of ["content", "profile"] as const) {
    assert.equal(canReplyAt(kind, 0), true);
    assert.equal(canReplyAt(kind, COMMENT_LEVELS[kind] - 2), true);
    assert.equal(canReplyAt(kind, COMMENT_LEVELS[kind] - 1), false);
  }
});
