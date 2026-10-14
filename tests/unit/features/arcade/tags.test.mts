import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  ARCADE_TAGS,
  listingDraftInputSchema,
} from "@/features/arcade/contracts";
import { arcadeTagLabel, isArcadeTag } from "@/features/arcade/tags";

/**
 * The store's tags are one list in two places: the database refuses any tag
 * outside `private.arcade_tags()`, and the portal offers `ARCADE_TAGS`. If
 * they part, a developer can pick a tag the save then refuses, or never see
 * one the store accepts.
 *
 * The list is read from 0127, where the function is defined. A later
 * migration that replaces `private.arcade_tags()` must point this test at
 * itself, or the test keeps comparing against the old list.
 */
const MIGRATION = path.join(
  process.cwd(),
  "db",
  "migrations",
  "0127_arcade.sql",
);
const LANGS = ["pt-BR", "en", "es"] as const;
const EM_DASH = String.fromCharCode(0x2014);

async function databaseTags() {
  const sql = await readFile(MIGRATION, "utf8");
  const body =
    /FUNCTION private\.arcade_tags\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(sql);
  assert.ok(body, "0127 no longer defines private.arcade_tags()");
  const array = /array\[([\s\S]*?)\]::text\[\]/.exec(body[1]);
  assert.ok(array, "private.arcade_tags() no longer returns an array literal");
  return [...array[1].matchAll(/'([^']*)'/g)].map((match) => match[1]);
}

test("the portal offers exactly the tags the database accepts", async () => {
  assert.deepEqual([...ARCADE_TAGS], await databaseTags());
});

test("a listing takes at most five tags, all from the list", () => {
  const listing = (tags: string[]) =>
    listingDraftInputSchema.shape.tags.safeParse(tags).success;
  assert.ok(listing([]));
  assert.ok(listing(["puzzle", "tower-defense", "visual-novel"]));
  assert.ok(!listing(["made-up"]));
  assert.ok(!listing(["Puzzle"]));
  assert.ok(!listing(["puzzle", "casual", "retro", "word", "idle", "music"]));
});

test("every tag has its own name in each language", () => {
  for (const lang of LANGS) {
    const names = ARCADE_TAGS.map((tag) => arcadeTagLabel(tag, lang));
    assert.equal(new Set(names).size, names.length, `${lang} repeats a name`);
    for (const name of names) {
      assert.ok(name.trim().length > 1, `${lang}: "${name}" is empty`);
      assert.ok(!name.includes(EM_DASH), `${lang}: "${name}" has an em dash`);
    }
  }
  assert.equal(arcadeTagLabel("puzzle", "pt-BR"), "Quebra-cabeça");
  assert.equal(arcadeTagLabel("platformer", "en"), "Platformer");
  assert.equal(arcadeTagLabel("strategy", "es"), "Estrategia");
});

test("a tag this build does not know reads as itself", () => {
  for (const tag of ARCADE_TAGS) assert.ok(isArcadeTag(tag), tag);
  assert.ok(!isArcadeTag("brand-new-genre"));
  assert.ok(!isArcadeTag("toString"));
  assert.equal(arcadeTagLabel("brand-new-genre", "pt-BR"), "brand-new-genre");
});
