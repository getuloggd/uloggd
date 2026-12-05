import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  appendUnique,
  keptKey,
  readKept,
  unseenItems,
  writeKept,
} from "@/components/shared/infinite-list-memory";
import { paginationItems } from "@/components/shared/pagination";

const source = (file: string) =>
  readFile(path.join(process.cwd(), "src", file), "utf8");

test("a page that overlaps the one before adds each row once", () => {
  const id = (row: { id: string }) => row.id;
  // An offset page shifted by a row that arrived meanwhile starts with the
  // last row already shown; a page can also repeat a row inside itself.
  assert.deepEqual(
    unseenItems(
      [{ id: "a" }, { id: "b" }],
      [{ id: "b" }, { id: "c" }, { id: "c" }],
      id,
    ).map(id),
    ["c"],
  );
  assert.deepEqual(
    appendUnique([{ id: "a" }], [{ id: "a" }, { id: "b" }], id).map(id),
    ["a", "b"],
  );
});

test("what a list kept is read back only while it is fresh and whole", () => {
  const store = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
  const original = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { sessionStorage };
  try {
    const key = keptKey("/pt-BR/gallery/ana?sort=old", "shots");
    assert.notEqual(key, keptKey("/pt-BR/gallery/ana", "shots"));
    writeKept(key, { extra: [{ id: "x" }], next: 3, y: 1800, at: 1_000 });
    assert.deepEqual(readKept(key, 1_000 + 60_000), {
      extra: [{ id: "x" }],
      next: 3,
      y: 1800,
      at: 1_000,
    });
    // Half an hour later it belongs to another visit.
    assert.equal(readKept(key, 1_000 + 31 * 60_000), null);
    store.set(key, "{not json");
    assert.equal(readKept(key, 1_000), null);
  } finally {
    (globalThis as { window?: unknown }).window = original;
  }
});

test("the pager keeps the page and its neighbours on a phone, two each side wider", () => {
  const shape = paginationItems(6, 20).map((item) =>
    item.kind === "gap" ? "…" : `${item.page}${item.wide ? "w" : ""}`,
  );
  assert.deepEqual(shape, ["1w", "…", "4w", "5", "6", "7", "8w", "…", "20w"]);
  assert.deepEqual(
    paginationItems(1, 3).map((item) => item.kind === "page" && item.page),
    [1, 2, 3],
  );
});

test("the growing list keeps a button, a retry and an end for whoever reaches it", async () => {
  const list = await source("components/shared/infinite-list.tsx");
  assert.match(list, /new IntersectionObserver\(/);
  assert.match(list, /typeof IntersectionObserver === "undefined"/);
  assert.match(list, /uiText\(lang\)\.loadMore/);
  assert.match(list, /"Tentar de novo", "Try again", "Intentar de nuevo"/);
  assert.match(list, /aria-disabled=\{loading \|\| undefined\}/);
  assert.match(list, /"Você chegou ao fim\."/);
});

test("the old load-more components are gone, and their places use the shared list", async () => {
  for (const file of [
    "features/activity/components/load-more-activity.tsx",
    "features/connections/components/connections-list.tsx",
    "features/journal/components/profile-journeys.tsx",
    "features/drafts/components/drafts-workspace.tsx",
    "features/screenshots/components/shots-gallery.tsx",
    "features/comments/components/gif-picker.tsx",
    "features/notifications/components/notification-center.tsx",
  ]) {
    const text = await source(file);
    assert.match(text, /useInfiniteList</, file);
    assert.match(text, /<InfiniteListFooter/, file);
    assert.doesNotMatch(text, /load-more-row/, file);
  }
  await assert.rejects(
    source("features/connections/components/load-more-connections.tsx"),
  );
  // The lists index pages by number, with the page in the address.
  const lists = await source("features/lists/components/lists-collection.tsx");
  assert.match(lists, /<Pagination/);
  assert.match(lists, /url\.set\("page", String\(filters\.page\)\)/);
  assert.doesNotMatch(lists, /load-more-row/);
});
