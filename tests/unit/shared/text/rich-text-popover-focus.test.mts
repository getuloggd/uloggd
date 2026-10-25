import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

/**
 * The long editor's popovers focus their field without scrolling the page
 * (2026-10-25): `autoFocus` focused the game picker's search as it mounted,
 * while the popover still sat at the page's top left before Base UI placed
 * it, and "+" then "Carrossel de jogos" in the settings' Vitrine sent the
 * page to its top. The forms focus once drawn, with preventScroll, and the
 * popover moves no focus of its own.
 */

const read = (file: string) =>
  readFile(`src/components/shared/rich-text/${file}`, "utf8");

test("the bar's popover forms focus their field once drawn, without scrolling", async () => {
  const hook = await read("focus-when-drawn.ts");
  assert.match(
    hook,
    /requestAnimationFrame\(\(\) =>\s*field\.current\?\.focus\(\{ preventScroll: true \}\),?\s*\)/,
  );
  for (const file of ["game-picker.tsx", "media-form.tsx"]) {
    const form = await read(file);
    assert.doesNotMatch(form, /\bautoFocus\b/, file);
    assert.match(form, /useFocusWhenDrawn\(field\)/, file);
    assert.match(form, /ref=\{field\}/, file);
  }
  const bar = await read("full-editor-toolbar.tsx");
  assert.match(bar, /initialFocus=\{false\}/);
});
