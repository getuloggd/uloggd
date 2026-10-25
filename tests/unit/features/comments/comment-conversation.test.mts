import assert from "node:assert/strict";
import test from "node:test";
import { sliceConversation } from "@/features/comments/comment-conversation";

/**
 * One comment cut out of its thread: the chain above it stops at the first
 * comment the reader may not see, every reply below it reachable through
 * visible comments comes along oldest first, and removed comments keep
 * their place. The rows are what the database let the reader read, so a
 * hidden comment is simply absent from them.
 */

type Row = {
  id: string;
  parent_id: string | null;
  created_at: string | Date;
  body?: string;
  deleted_at?: string | null;
};
const at = (minute: number) =>
  `2026-10-25T14:${String(minute).padStart(2, "0")}:00.000Z`;
const row = (
  id: string,
  parent: string | null,
  minute: number,
  extra: Partial<Row> = {},
): Row => ({ id, parent_id: parent, created_at: at(minute), ...extra });
const ids = (rows: Row[]) => rows.map((one) => one.id);

const THREAD = [
  row("root", null, 0),
  row("a", "root", 1),
  row("focal", "a", 2),
  row("b", "focal", 3),
  row("c", "b", 4),
  row("d", "focal", 5),
  row("other", null, 6),
  row("sibling", "a", 7),
];

test("the chain above runs root first, and the replies below oldest first", () => {
  const sliced = sliceConversation(THREAD, "focal");
  assert.ok(sliced);
  assert.equal(sliced.data.id, "focal");
  assert.deepEqual(ids(sliced.ancestors), ["root", "a"]);
  // Every level below, not only the first; nothing beside or above it.
  assert.deepEqual(ids(sliced.replies), ["b", "c", "d"]);
});

test("a root has no chain, and a leaf no replies", () => {
  const root = sliceConversation(THREAD, "root")!;
  assert.deepEqual(ids(root.ancestors), []);
  assert.deepEqual(ids(root.replies), ["a", "focal", "b", "c", "d", "sibling"]);
  const leaf = sliceConversation(THREAD, "c")!;
  assert.deepEqual(ids(leaf.ancestors), ["root", "a", "focal", "b"]);
  assert.deepEqual(leaf.replies, []);
});

test("a comment the reader may not see is absent, and the answer is null", () => {
  assert.equal(sliceConversation(THREAD, "nowhere"), null);
  assert.equal(sliceConversation([], "focal"), null);
});

test("the chain stops at the first comment above that the reader may not see", () => {
  // "a" is hidden from this reader: by a blocked or suspended author.
  const seen = THREAD.filter((one) => one.id !== "a");
  const sliced = sliceConversation(seen, "focal")!;
  assert.deepEqual(sliced.ancestors, []);
  // The comment still names its parent, so a page can say one is missing.
  assert.equal(sliced.data.parent_id, "a");
  // Above a hidden one in the middle of the chain: only what joins up.
  const middle = sliceConversation(
    THREAD.filter((one) => one.id !== "focal"),
    "c",
  )!;
  assert.deepEqual(ids(middle.ancestors), ["b"]);
});

test("a reply under a hidden one cannot be tied to the comment and is left out", () => {
  const seen = THREAD.filter((one) => one.id !== "b");
  assert.deepEqual(ids(sliceConversation(seen, "focal")!.replies), ["d"]);
});

test("removed comments keep their place in the chain and among the replies", () => {
  const removed = { body: "", deleted_at: at(30) };
  const rows = THREAD.map((one) =>
    one.id === "a" || one.id === "b" ? { ...one, ...removed } : one,
  );
  const sliced = sliceConversation(rows, "focal")!;
  assert.deepEqual(ids(sliced.ancestors), ["root", "a"]);
  assert.equal(sliced.ancestors[1].deleted_at, at(30));
  assert.deepEqual(ids(sliced.replies), ["b", "c", "d"]);
  // A removed comment is a page of its own, with its replies.
  const own = sliceConversation(rows, "b")!;
  assert.equal(own.data.body, "");
  assert.deepEqual(ids(own.replies), ["c"]);
});

test("replies come oldest first whatever order the rows came in, and as Dates too", () => {
  const shuffled = [
    row("late", "focal", 9),
    row("focal", null, 0),
    { ...row("early", "focal", 1), created_at: new Date(at(1)) },
    row("tie-1", "focal", 5),
    row("tie-2", "focal", 5),
  ];
  assert.deepEqual(ids(sliceConversation(shuffled, "focal")!.replies), [
    "early",
    "tie-1",
    "tie-2",
    "late",
  ]);
});

test("a parent pointing back down the chain does not keep it walking", () => {
  const loop = [row("x", "y", 0), row("y", "x", 1)];
  const sliced = sliceConversation(loop, "x")!;
  assert.deepEqual(ids(sliced.ancestors), ["y"]);
  assert.deepEqual(ids(sliced.replies), ["y"]);
});
