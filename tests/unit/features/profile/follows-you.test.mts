import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FollowsYou } from "@/features/profile/components/layout/blocks/identity-block";
import { libraryShelf } from "@/features/profile/components/layout/blocks/profile-blocks";
import {
  BLOCKS,
  METRICS,
  SHORTCUTS,
  blockConfigs,
} from "@/features/profile/layout/layout-blocks";
import type { ProfileBundle } from "@/features/profile/layout/block-data";

/**
 * The profile header says when its account follows whoever is reading, the
 * way a followers list already did, and the numbers and shortcuts can show
 * the library's shelves. Both read the profile summary, which gained
 * `follows_viewer` and the four shelf counts.
 */

function bundle(
  summary: Record<string, unknown>,
  overrides: Partial<ProfileBundle> = {},
): ProfileBundle {
  return {
    profile: { id: "p1", username: "ana" },
    summary: {
      library: 9,
      follows_viewer: false,
      played: 4,
      playing: 2,
      backlog: 3,
      wishlist: 5,
      ...summary,
    },
    isOwner: false,
    ...overrides,
  } as unknown as ProfileBundle;
}

const chip = (value: ProfileBundle, lang: "pt-BR" | "en" | "es" = "pt-BR") =>
  renderToStaticMarkup(createElement(FollowsYou, { bundle: value, lang }));

test("'Segue você' shows when the account follows the reader", () => {
  assert.match(chip(bundle({ follows_viewer: true })), />Segue você</);
  assert.match(chip(bundle({ follows_viewer: true }), "en"), />Follows you</);
  assert.match(chip(bundle({ follows_viewer: true }), "es"), />Te sigue</);
  // The site's status pill, not a style of its own.
  assert.match(
    chip(bundle({ follows_viewer: true })),
    /class="[^"]*rounded-full/,
  );
});

test("never on your own profile, and not when it does not follow you", () => {
  assert.equal(chip(bundle({ follows_viewer: false })), "");
  assert.equal(chip(bundle({ follows_viewer: true }, { isOwner: true })), "");
  // A summary from before the field existed reads as "does not follow".
  assert.equal(chip(bundle({ follows_viewer: undefined })), "");
});

test("both header shapes put the chip beside the handle", async () => {
  const source = await readFile(
    path.join(
      process.cwd(),
      "src/features/profile/components/layout/blocks/identity-block.tsx",
    ),
    "utf8",
  );
  // The hero: inside the handle's own line, which the phone stacks.
  assert.match(
    source,
    /<p className="profile-handle">[\s\S]{0,200}<FollowsYou bundle=\{bundle\} lang=\{lang\}/,
  );
  // The compact shapes: after a handle that truncates instead.
  assert.match(
    source,
    /<p className="min-w-0 truncate text-11 text-muted">[\s\S]{0,200}<\/p>\s*<FollowsYou bundle=\{bundle\} lang=\{lang\} \/>/,
  );
});

test("each shelf counts from the summary and opens its library filter", () => {
  const value = bundle({});
  assert.deepEqual(libraryShelf("played", value, "pt-BR"), {
    label: "Jogados",
    value: 4,
    href: "/pt-BR/library/ana?filter=completed",
  });
  assert.deepEqual(libraryShelf("playing", value, "en"), {
    label: "Playing",
    value: 2,
    href: "/en/library/ana?filter=playing",
  });
  assert.equal(
    libraryShelf("backlog", value, "es").href,
    "/es/library/ana?filter=backlog",
  );
  assert.equal(libraryShelf("wishlist", value, "es").label, "Lista de deseos");
  // A summary without the counts yet draws zero, not "undefined".
  assert.equal(
    libraryShelf("wishlist", bundle({ wishlist: undefined }), "pt-BR").value,
    0,
  );
});

test("the shelves join the lists without changing a saved layout", () => {
  for (const shelf of ["played", "playing", "backlog", "wishlist"]) {
    assert.ok((METRICS as readonly string[]).includes(shelf), shelf);
    assert.ok((SHORTCUTS as readonly string[]).includes(shelf), shelf);
  }
  // Added at the end: everything a stored layout could name before still
  // parses, in its order.
  assert.deepEqual(METRICS.slice(0, 8), [
    "library",
    "reviews",
    "diary",
    "journeys",
    "lists",
    "screenshots",
    "followers",
    "following",
  ]);
  const before = {
    title: "",
    metrics: ["library", "reviews", "followers", "following"],
    variant: "tiles",
  };
  assert.equal(blockConfigs.stats.safeParse(before).success, true);
  assert.equal(
    blockConfigs.stats.safeParse({ ...before, metrics: ["played", "wishlist"] })
      .success,
    true,
  );
  // A new profile's shortcut row is still the eight it always had.
  assert.deepEqual(BLOCKS.shortcuts.defaults().items, [
    "games",
    "reviews",
    "sessions",
    "lists",
    "shots",
    "wallet",
    "wrapped",
    "numbers",
  ]);
});
