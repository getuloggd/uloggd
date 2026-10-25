import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * The typeface of the share cards: Inter, the site's own (fonts.ts), at the
 * weights the cards draw.
 *
 * next/og bundles one face, Geist Regular, and draws everything in it when
 * no font is passed: every title, number and label asked for at 600 to 850
 * came out at 400. These are Inter 4.1's static TTFs, as released by the
 * project (github.com/rsms/inter, `Inter-4.1.zip`, `extras/ttf/`), under the
 * SIL Open Font License beside them (`fonts/Inter-OFL.txt`). Static faces
 * because the renderer reads neither WOFF2 nor variable fonts. A weight the
 * cards ask for that is not here resolves the CSS way: 650 draws at 700, 750
 * and 850 at 800.
 *
 * Read once per process, on the first card it draws, and kept: about 1.7 MB
 * of font files and what the renderer parses from them. That is code the
 * renderer needs to draw at all, like its WebAssembly, not a cache of
 * anything, so it is the one thing the cards keep in memory. A process that
 * never draws a card never reads them. One array for the life of the
 * process, because the renderer keeps its parsed fonts against this array's
 * identity: a new array per render would parse them again every time.
 *
 * Paths from the working directory, as Next's guide reads its fonts, and
 * spelt out one by one so the bundler's file tracing can see them; the
 * standalone build carries them by `outputFileTracingIncludes` in
 * next.config.ts, and the deploy checks they arrived (verify-deploy-tree.sh).
 */
export type OgFont = {
  name: string;
  data: Buffer;
  weight: 400 | 600 | 700 | 800;
  style: "normal";
};

let loaded:
  { fonts: OgFont[]; covers: (codePoint: number) => boolean } | undefined;

export function ogFonts() {
  if (loaded) return loaded;
  const fonts: OgFont[] = [
    {
      name: "Inter",
      data: readFileSync(
        path.join(process.cwd(), "src/server/seo/fonts/Inter-Regular.ttf"),
      ),
      weight: 400,
      style: "normal",
    },
    {
      name: "Inter",
      data: readFileSync(
        path.join(process.cwd(), "src/server/seo/fonts/Inter-SemiBold.ttf"),
      ),
      weight: 600,
      style: "normal",
    },
    {
      name: "Inter",
      data: readFileSync(
        path.join(process.cwd(), "src/server/seo/fonts/Inter-Bold.ttf"),
      ),
      weight: 700,
      style: "normal",
    },
    {
      name: "Inter",
      data: readFileSync(
        path.join(process.cwd(), "src/server/seo/fonts/Inter-ExtraBold.ttf"),
      ),
      weight: 800,
      style: "normal",
    },
  ];
  // A character counts as drawable only when every weight has it, since any
  // weight may be the one a piece of text is set in.
  const maps = fonts.map((font) => characterRanges(font.data));
  loaded = {
    fonts,
    covers: (codePoint) => maps.every((ranges) => inRanges(ranges, codePoint)),
  };
  return loaded;
}

type Range = [first: number, last: number];

function inRanges(ranges: Range[], codePoint: number) {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const [first, last] = ranges[middle];
    if (codePoint < first) high = middle - 1;
    else if (codePoint > last) low = middle + 1;
    else return true;
  }
  return false;
}

/**
 * The characters a TrueType font draws, from its `cmap` table: the Unicode
 * subtable in format 12 when there is one, else format 4. Only characters
 * mapped to a real glyph count (glyph 0 is the font's "missing" box).
 */
export function characterRanges(font: Buffer): Range[] {
  const tables = font.readUInt16BE(4);
  let cmap = -1;
  for (let index = 0; index < tables; index++) {
    const record = 12 + index * 16;
    if (font.toString("latin1", record, record + 4) === "cmap") {
      cmap = font.readUInt32BE(record + 8);
      break;
    }
  }
  if (cmap < 0) throw new Error("font has no cmap table");
  const subtables = font.readUInt16BE(cmap + 2);
  let format4 = -1;
  let format12 = -1;
  for (let index = 0; index < subtables; index++) {
    const record = cmap + 4 + index * 8;
    const platform = font.readUInt16BE(record);
    const encoding = font.readUInt16BE(record + 2);
    const offset = cmap + font.readUInt32BE(record + 4);
    const format = font.readUInt16BE(offset);
    const unicode =
      platform === 0 || (platform === 3 && [1, 10].includes(encoding));
    if (!unicode) continue;
    if (format === 12 && format12 < 0) format12 = offset;
    if (format === 4 && format4 < 0) format4 = offset;
  }
  const ranges: Range[] = [];
  const add = (first: number, last: number) => {
    const previous = ranges.at(-1);
    if (previous && first <= previous[1] + 1)
      previous[1] = Math.max(previous[1], last);
    else ranges.push([first, last]);
  };
  if (format12 >= 0) {
    const groups = font.readUInt32BE(format12 + 12);
    for (let index = 0; index < groups; index++) {
      const group = format12 + 16 + index * 12;
      const first = font.readUInt32BE(group);
      const last = font.readUInt32BE(group + 4);
      const glyph = font.readUInt32BE(group + 8);
      // A group starting at glyph 0 maps its first character to the box.
      add(glyph === 0 ? first + 1 : first, last);
    }
  } else if (format4 >= 0) {
    const segments = font.readUInt16BE(format4 + 6) / 2;
    const ends = format4 + 14;
    const starts = ends + segments * 2 + 2;
    const deltas = starts + segments * 2;
    const offsets = deltas + segments * 2;
    for (let segment = 0; segment < segments; segment++) {
      const last = font.readUInt16BE(ends + segment * 2);
      const first = font.readUInt16BE(starts + segment * 2);
      const delta = font.readUInt16BE(deltas + segment * 2);
      const rangeOffset = font.readUInt16BE(offsets + segment * 2);
      for (let code = first; code <= last && code !== 0xffff; code++) {
        let glyph: number;
        if (rangeOffset === 0) glyph = (code + delta) & 0xffff;
        else {
          const at = offsets + segment * 2 + rangeOffset + (code - first) * 2;
          glyph = font.readUInt16BE(at);
          if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
        }
        if (glyph !== 0) add(code, code);
      }
    }
  } else throw new Error("font has no Unicode cmap subtable");
  ranges.sort((a, b) => a[0] - b[0]);
  // Merge again after sorting, since subtables need not be in order.
  const merged: Range[] = [];
  for (const [first, last] of ranges) {
    const previous = merged.at(-1);
    if (previous && first <= previous[1] + 1)
      previous[1] = Math.max(previous[1], last);
    else merged.push([first, last]);
  }
  return merged;
}
