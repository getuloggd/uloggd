import assert from "node:assert/strict";
import test from "node:test";
import { stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  artName,
  artNames,
  artOrigin,
  emojiMartWindow,
  loadEmojiData,
  SHEET_SIZES,
  sheetDimensions,
  sheetFile,
  sheetSkins,
  WEBP,
} from "../../../../scripts/maintenance/build-emoji-sheet.mjs";
import { iconId } from "@/shared/text/emoji-match";

/**
 * The emoji picker's sprite sheets (docs/architecture/rich-text.md, section
 * 4): Twemoji 17 art placed where emoji-mart looks for each emoji, and the
 * committed sheets the size that layout gives. Building them downloads the
 * art, so it runs by hand; this holds the layout and the names.
 */

const data = await loadEmojiData();
const skins = sheetSkins(data);
const sheet = data.sheet as { cols: number; rows: number };

test("every skin of every emoji has its own cell on emoji-mart's grid", () => {
  assert.ok(skins.length > 3000, `only ${skins.length} skins`);
  const cells = new Set<string>();
  for (const skin of skins) {
    assert.ok(skin.x >= 0 && skin.x < sheet.cols, skin.id);
    assert.ok(skin.y >= 0 && skin.y < sheet.rows, skin.id);
    cells.add(`${skin.x},${skin.y}`);
  }
  assert.equal(cells.size, skins.length);
});

test("a sheet is its grid of cells two pixels larger than the art", () => {
  assert.deepEqual(sheet, { cols: 61, rows: 61 });
  assert.deepEqual(sheetDimensions(sheet, 32), { width: 2074, height: 2074 });
  assert.deepEqual(sheetDimensions(sheet, 64), { width: 4026, height: 4026 });
});

test("emoji-mart's background math shows exactly the emoji's cell, with its art one pixel in", () => {
  const close = (actual: number, expected: number, label: string) =>
    assert.ok(Math.abs(actual - expected) < 1e-6, `${label}: ${actual}`);
  for (const size of SHEET_SIZES)
    for (const box of [18, 24, 36])
      for (const skin of skins) {
        const cell = size + 2;
        const window = emojiMartWindow(skin, sheet, size, box);
        const label = `${skin.id} at ${size} in ${box}`;
        close(window.left, skin.x * cell, label);
        close(window.top, skin.y * cell, label);
        close(window.width, cell, label);
        close(window.height, cell, label);
        const art = artOrigin(skin, size);
        close(art.left, window.left + 1, label);
        close(art.top, window.top + 1, label);
        close(art.left + size, window.left + window.width - 1, label);
      }
});

test("the art is the file the page draws for that emoji", () => {
  for (const skin of skins) {
    // The rule is the page's own, before its one exception.
    assert.ok(artNames(skin.native).includes(iconId(skin.native)), skin.id);
    assert.equal(artNames(skin.native)[0], artName(skin.native), skin.id);
  }
  const eye = skins.find((skin) => skin.id === "eye-in-speech-bubble");
  assert.ok(eye);
  assert.deepEqual(artNames(eye.native), [
    "1f441-fe0f-200d-1f5e8-fe0f",
    "1f441-200d-1f5e8",
  ]);
  assert.equal(iconId(eye.native), "1f441-200d-1f5e8");
  assert.equal(artName("\u2764\uFE0F"), "2764");
  assert.equal(artName("#\uFE0F\u20E3"), "23-20e3");
});

test("the committed sheets are the grid's size, and small", async () => {
  const budget: Record<number, number> = { 32: 1.5, 64: 3 };
  for (const size of SHEET_SIZES) {
    assert.ok(WEBP[size as keyof typeof WEBP], `${size}`);
    const file = path.join(process.cwd(), sheetFile(size));
    const { format, width, height } = await sharp(file).metadata();
    assert.equal(format, "webp");
    assert.deepEqual({ width, height }, sheetDimensions(sheet, size));
    const { size: bytes } = await stat(file);
    assert.ok(
      bytes < budget[size] * 1024 * 1024,
      `${sheetFile(size)}: ${bytes} bytes`,
    );
  }
});
