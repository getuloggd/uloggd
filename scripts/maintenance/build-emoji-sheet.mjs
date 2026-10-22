#!/usr/bin/env node
/**
 * Builds the emoji picker's sprite sheets, `public/emoji/twemoji-17-32.webp`
 * and `twemoji-17-64.webp` (docs/architecture/rich-text.md, section 4).
 *
 *   node scripts/maintenance/build-emoji-sheet.mjs [--cache <folder>]
 *
 * Run by hand on the workstation after a change of Twemoji or of
 * @emoji-mart/data, then commit the two sheets. The site never builds them.
 *
 * emoji-mart draws every emoji of its grid as a window onto one sheet. The
 * sheet it fetches by default is emoji-datasource-twitter 15.0.1's art, older
 * than the Twemoji 17 the page draws, so a picked emoji would change look
 * once written. This places jdecked Twemoji 17.0.3's art on emoji-mart's own
 * grid instead: each skin of each emoji in `sets/15/twitter.json` at its
 * `x, y`, in cells of size + 2 pixels with the art 1 pixel in from each edge,
 * as emoji-datasource lays its sheets out, which is what emoji-mart's
 * percentage background math reads (`emojiMartWindow` below).
 *
 * The art is the SVG the page itself draws for that emoji (`twemoji.base`,
 * jsDelivr's copy of the v17.0.3 tag), downloaded four at a time and kept in
 * `.cache/twemoji-17.0.3` (git-ignored), so a second run downloads nothing.
 * Nothing else is downloaded. If any emoji in the set has no art, it stops
 * before writing anything and lists them.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import twemoji from "@twemoji/api";
import sharp from "sharp";

export const TWEMOJI_VERSION = "17.0.3";
/** The page's own Twemoji address (`twemoji.base` in @twemoji/api 17.0.3). */
export const ART_BASE = `https://cdn.jsdelivr.net/gh/jdecked/twemoji@${TWEMOJI_VERSION}/assets/svg/`;
/** Cell sizes: 32 for a screen at 1x, 64 for any denser one. */
export const SHEET_SIZES = [32, 64];
/** Downloads at once: jsDelivr is shared with everyone else's pages. */
const CONCURRENCY = 4;
/** The largest Twemoji SVG is a few kilobytes; anything near this is not one. */
const MAX_ART_BYTES = 256 * 1024;

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const ZERO_WIDTH_JOINER = "\u200D";
const VARIATION_SELECTOR = /\uFE0F/g;

/** The public path of the sheet with cells of `size` pixels. */
export const sheetFile = (size) => `public/emoji/twemoji-17-${size}.webp`;

/** emoji-mart's Twitter set, as the picker loads it. */
export async function loadEmojiData() {
  const require = createRequire(import.meta.url);
  const file = require.resolve("@emoji-mart/data/sets/15/twitter.json");
  return JSON.parse(await readFile(file, "utf8"));
}

/**
 * Every skin of every emoji in the set: what it is and where emoji-mart
 * looks for it on the sheet.
 */
export function sheetSkins(data) {
  return Object.values(data.emojis).flatMap((emoji) =>
    emoji.skins.map((skin) => ({
      id: emoji.id,
      unified: skin.unified,
      native: skin.native,
      x: skin.x,
      y: skin.y,
    })),
  );
}

/**
 * The Twemoji file twemoji's own rule names for an emoji, which
 * `iconId` in `src/shared/text/emoji-match.ts` starts from (repeated so the
 * script runs in plain Node; the test holds the two together over the whole
 * set).
 */
export function artName(native) {
  return twemoji.convert.toCodePoint(
    native.includes(ZERO_WIDTH_JOINER)
      ? native
      : native.replace(VARIATION_SELECTOR, ""),
  );
}

/**
 * The names to try for an emoji's art, in order. Twemoji's own rule keeps
 * U+FE0F in a joined sequence, and a few files are named without it (the
 * eye in a speech bubble is `1f441-200d-1f5e8.svg`, not the
 * `1f441-fe0f-200d-1f5e8-fe0f.svg` the rule asks for), so the bare name is
 * the second try. Each one found that way belongs in `RENAMED` in
 * `emoji-match.ts`, or the page asks for a file that does not exist.
 */
export function artNames(native) {
  const named = artName(native);
  const bare = twemoji.convert.toCodePoint(
    native.replace(VARIATION_SELECTOR, ""),
  );
  return bare === named ? [named] : [named, bare];
}

/** A sheet's pixels: `cols` by `rows` cells of `size` + 2. */
export function sheetDimensions({ cols, rows }, size) {
  return { width: cols * (size + 2), height: rows * (size + 2) };
}

/** Where an emoji's art goes: in its cell, 1 pixel in from the top left. */
export function artOrigin({ x, y }, size) {
  return { left: x * (size + 2) + 1, top: y * (size + 2) + 1 };
}

/**
 * The part of the sheet emoji-mart shows for the emoji at `x, y`, in sheet
 * pixels, computed as it does (emoji-mart 5.6.0, `dist/module.js`, the
 * Emoji component): `background-size` is `cols × 100%` by `rows × 100%` of
 * the box, and `background-position` is `100 / (cols − 1) × x` percent
 * across and the same down. A percentage position puts that point of the
 * image on the same point of the box, so the image moves by p × (box −
 * image). Any box size gives the same window; `box` only shows it.
 */
export function emojiMartWindow({ x, y }, sheet, size, box = 24) {
  const { width, height } = sheetDimensions(sheet, size);
  const axis = (index, count, sheetPixels) => {
    const image = count * box;
    const percent = (100 / (count - 1)) * index;
    const offset = (percent / 100) * (box - image);
    const scale = sheetPixels / image;
    return { start: -offset * scale, length: box * scale };
  };
  const across = axis(x, sheet.cols, width);
  const down = axis(y, sheet.rows, height);
  return {
    left: across.start,
    top: down.start,
    width: across.length,
    height: down.length,
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** An SVG document, optionally after an XML declaration. */
const SVG_START = /^\s*(?:<\?xml[^>]*\?>\s*)?<svg[\s>]/;

/**
 * One Twemoji SVG, from the cache or else from jsDelivr. Null when the file
 * does not exist there; a network failure is retried twice, then thrown.
 */
async function art(name, cache) {
  const file = path.join(cache, `${name}.svg`);
  try {
    return await readFile(file);
  } catch {
    // Not downloaded yet.
  }
  for (let attempt = 1; ; attempt += 1) {
    let response;
    try {
      response = await fetch(`${ART_BASE}${name}.svg`, {
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      if (attempt >= 3) throw error;
      await sleep(attempt * 1000);
      continue;
    }
    if (response.status === 404) return null;
    if (!response.ok) {
      if (attempt >= 3)
        throw new Error(`${name}.svg answered ${response.status}`);
      await sleep(attempt * 1000);
      continue;
    }
    const body = Buffer.from(await response.arrayBuffer());
    if (
      body.length > MAX_ART_BYTES ||
      !SVG_START.test(body.subarray(0, 512).toString("utf8"))
    )
      throw new Error(`${name}.svg is not a Twemoji SVG`);
    await writeFile(`${file}.part`, body);
    await rename(`${file}.part`, file);
    return body;
  }
}

/** Runs `task` over `items`, `limit` at a time. */
async function eachLimited(items, limit, task) {
  let next = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (next < items.length) await task(items[next++]);
    }),
  );
}

/** The SVG as `size` × `size` RGBA pixels, drawn at that size. */
async function rasterize(svg, size) {
  const { width = 36, height = 36 } = await sharp(svg).metadata();
  const density = (72 * size) / Math.max(width, height);
  return sharp(svg, { density })
    .resize(size, size, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .raw()
    .toBuffer();
}

/**
 * Lossy WebP per sheet, chosen by comparing crops at the size the picker
 * draws an emoji (24 CSS pixels: 0.7 of a 32 cell at 1x, 0.73 of a 64 cell
 * at 2x) with the lossless sheet. The 64 sheet is always shrunk further, so
 * it takes more loss. Past these the files shrink by under a tenth and the
 * faces start to soften; lossless was 2.8 MB and 5.8 MB.
 */
export const WEBP = {
  32: { quality: 75, alphaQuality: 80, effort: 6, smartSubsample: true },
  64: { quality: 55, alphaQuality: 60, effort: 6, smartSubsample: true },
};

async function buildSheet(sheet, skins, svgs, size) {
  const { width, height } = sheetDimensions(sheet, size);
  const pixels = Buffer.alloc(width * height * 4);
  const row = size * 4;
  for (const skin of skins) {
    const tile = await rasterize(svgs.get(skin), size);
    const { left, top } = artOrigin(skin, size);
    for (let line = 0; line < size; line += 1)
      tile.copy(
        pixels,
        ((top + line) * width + left) * 4,
        line * row,
        (line + 1) * row,
      );
  }
  return sharp(pixels, { raw: { width, height, channels: 4 } })
    .webp(WEBP[size])
    .toBuffer();
}

async function main() {
  const at = process.argv.indexOf("--cache");
  const cache =
    at > 0 && process.argv[at + 1]
      ? path.resolve(process.argv[at + 1])
      : path.join(ROOT, ".cache", `twemoji-${TWEMOJI_VERSION}`);
  await mkdir(cache, { recursive: true });

  const data = await loadEmojiData();
  const skins = sheetSkins(data);
  const svgs = new Map();
  const missing = [];
  const renamed = [];
  let done = 0;
  await eachLimited(skins, CONCURRENCY, async (skin) => {
    const names = artNames(skin.native);
    for (const name of names) {
      const svg = await art(name, cache);
      if (!svg) continue;
      svgs.set(skin, svg);
      if (name !== names[0]) renamed.push(`${skin.id} (${name})`);
      break;
    }
    if (!svgs.has(skin)) missing.push(`${skin.id} ${skin.unified}`);
    done += 1;
    if (done % 500 === 0) console.log(`art: ${done} of ${skins.length}`);
  });
  if (missing.length) {
    console.error(
      `No Twemoji ${TWEMOJI_VERSION} art for ${missing.length} emoji:\n  ${missing.join("\n  ")}`,
    );
    process.exitCode = 1;
    return;
  }
  if (renamed.length)
    console.log(
      `Drawn from the name without U+FE0F (each must be in RENAMED in src/shared/text/emoji-match.ts): ${renamed.join(", ")}`,
    );

  const sheets = [];
  for (const size of SHEET_SIZES)
    sheets.push([size, await buildSheet(data.sheet, skins, svgs, size)]);
  await mkdir(path.join(ROOT, "public", "emoji"), { recursive: true });
  for (const [size, body] of sheets) {
    const target = path.join(ROOT, sheetFile(size));
    await writeFile(`${target}.part`, body);
    await rename(`${target}.part`, target);
    console.log(
      `${sheetFile(size)}: ${(body.length / 1024).toFixed(0)} KB, ${skins.length} emoji`,
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
