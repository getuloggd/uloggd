import assert from "node:assert/strict";
import test from "node:test";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import type { ProfileLayout } from "@/features/profile/layout/layout-blocks.ts";
import {
  moveBlock,
  updateBlockConfig,
} from "@/features/profile/layout/layout-operations.ts";
import { ownerLayoutState } from "@/features/profile/server/api/profile-layout-contract.ts";
import { differsFromPublished } from "@/features/profile/studio/layout-history.ts";
import {
  layoutKey,
  readStudioAnswer,
  type StudioInitial,
} from "@/features/profile/studio/use-studio.ts";

/**
 * The editor tells documents apart by `layoutKey`: whether the layout is
 * still the default (the palette offers the templates then) and whether
 * the draft differs from what visitors see (something to publish). The
 * document it holds has been through the stored read, which rebuilds
 * objects with their keys in its own order, so the key has to be the
 * document's value and not the order its keys were written in.
 */

/** The answer as the editor gets it: over the wire, then read by this build. */
function received(state: ReturnType<typeof ownerLayoutState>) {
  return readStudioAnswer(JSON.parse(JSON.stringify(state)) as StudioInitial);
}

/** The same document with every object's keys in reverse order. */
function reversed(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reversed);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, inner]) => [key, reversed(inner)]),
  );
}

test("the key is the document's value, not the order of its keys", () => {
  const layout = defaultLayout();
  assert.equal(layoutKey(reversed(layout) as ProfileLayout), layoutKey(layout));
});

test("a profile that never saved opens as the default, with nothing to publish", () => {
  const read = received(ownerLayoutState(null));
  const defaultKey = layoutKey(defaultLayout());
  assert.equal(layoutKey(read.draft), defaultKey);
  assert.equal(read.published, null);
  assert.equal(
    differsFromPublished(
      layoutKey(read.draft),
      layoutKey(read.published ?? defaultLayout()),
      null,
    ),
    false,
  );
});

test("a stored default, published, is still the default and still published", () => {
  const read = received(
    ownerLayoutState({
      draft: defaultLayout(),
      published: defaultLayout(),
      version: 3,
      published_version: 3,
      published_at: "2026-10-01T12:00:00Z",
      updated_at: "2026-10-01T12:00:00Z",
    }),
  );
  const defaultKey = layoutKey(defaultLayout());
  assert.equal(layoutKey(read.draft), defaultKey);
  assert.equal(layoutKey(read.published!), defaultKey);
});

test("an edit, or the same blocks in another order, is another document", () => {
  const layout = defaultLayout();
  const titled = updateBlockConfig(layout, "recentgames", { title: "Meus" });
  assert.ok(titled.ok);
  assert.notEqual(layoutKey(titled.layout), layoutKey(layout));
  const moved = moveBlock(layout, "activity", {
    columnId: "maincolumn",
    before: "showcase",
  });
  assert.ok(moved.ok);
  assert.notEqual(layoutKey(moved.layout), layoutKey(layout));
});
