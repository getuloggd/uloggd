import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

/**
 * The check mark in the account menu, and everywhere else.
 *
 * There are two versions of it. `VerifiedBadge` opens a dialog;
 * `VerifiedNameMark` is a picture, for the places a button cannot go (a
 * search result is one link acting as a listbox option, the account trigger
 * is a button). This file used to also pair it with the level's two
 * versions, so a level and a check side by side never had one reacting to a
 * click while the other ignored it; the levels left the site on 2026-10-21
 * (no-levels.test.mts), and what stays here is the menu's badge.
 */
const ROOTS = ["src/components", "src/features", "src/app"];

/** The one file allowed to ask instead of owning its dialog. */
const ASKING_ALLOWED = new Set([
  path.join("src/components/layout/account-menu.tsx"),
]);

async function tsxFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const found: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await tsxFiles(full)));
    else if (entry.name.endsWith(".tsx")) found.push(full);
  }
  return found;
}

test("the account menu's check mark closes the menu and opens its dialog beside it", async () => {
  // A badge inside the menu owned its dialog, so closing the menu would have
  // unmounted the dialog with it, and the menu stayed open under the veil.
  // There the badge only asks (`onOpen`); the menu is controlled, closes,
  // and the dialog lives beside it, giving focus back to the account button.
  const source = await readFile(
    path.join(process.cwd(), "src/components/layout/account-menu.tsx"),
    "utf8",
  );
  assert.match(source, /<DropdownMenu\.Root\s+open=\{menuOpen\}/);
  assert.match(
    source,
    /const openVerifiedDialog = \(\) => \{\s*setMenuOpen\(false\);\s*setVerifiedOpen\(true\);/,
  );
  assert.match(source, /<VerifiedBadge[^>]*onOpen=\{openVerifiedDialog\}/);
  const outside = source.slice(source.indexOf("</DropdownMenu.Root>"));
  assert.match(
    outside,
    /<VerifiedDialog[^>]*finalFocus=\{trigger\}/,
    "VerifiedDialog lives beside the menu and returns focus to its trigger",
  );

  // Everywhere else a badge keeps its own dialog.
  const asking: string[] = [];
  let scanned = 0;
  for (const root of ROOTS)
    for (const file of await tsxFiles(path.join(process.cwd(), root))) {
      const relative = path.relative(process.cwd(), file);
      if (ASKING_ALLOWED.has(relative)) continue;
      const text = await readFile(file, "utf8");
      if (/<VerifiedBadge\b/.test(text)) scanned++;
      if (/<VerifiedBadge\b[^>]*\bonOpen=/.test(text)) asking.push(relative);
    }
  // Guards against the sweep matching nothing and passing on an empty scan.
  assert.ok(scanned > 5, `only ${scanned} files render the badge`);
  assert.deepEqual(asking, []);
});
