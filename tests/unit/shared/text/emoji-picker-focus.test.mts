import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

/**
 * The picker's search box is focused without scrolling the page
 * (2026-10-24): emoji-mart's own autoFocus calls a bare focus() on mount,
 * and opening the picker from a list's comment reply form on a computer
 * scrolled the page to the top. Its autoFocus stays off; the box is
 * focused once drawn, with preventScroll, and only under a fine pointer.
 */
test("the emoji search box is focused without scrolling the page", async () => {
  const source = await readFile(
    "src/components/shared/rich-text/emoji-picker.tsx",
    "utf8",
  );
  assert.match(source, /\bautoFocus: false,/);
  assert.match(
    source,
    /if \(autoFocus\)\s*shadow\s*\.querySelector<HTMLInputElement>\('input\[type="search"\]'\)\s*\?\.focus\(\{ preventScroll: true \}\);/,
  );
});
