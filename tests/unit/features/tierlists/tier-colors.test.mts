import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import {
  readableInk,
  TIER_COLORS,
  TIER_LABEL_MAX,
} from "@/features/tierlists/tier-color.ts";
import {
  tierColorStyle,
  tierLabelStep,
  tierNameClass,
} from "@/features/tierlists/tier-board-classes.ts";

/**
 * A tier's label: the ink over the author's colour, the pill under the
 * name, and the name's size by its length (`tier-board-classes.ts`).
 */

const channel = (value: number) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
function luminance(hex: string) {
  const value = parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((value >> 16) & 255) +
    0.7152 * channel((value >> 8) & 255) +
    0.0722 * channel(value & 255)
  );
}
function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

test("every preset takes the near-black ink, at 5.1:1 or more", () => {
  for (const color of TIER_COLORS) {
    assert.equal(readableInk(color), "#0b0a0d", color);
    // The grey is the lowest, 5.096:1, which is 5.1 to one decimal.
    assert.ok(Math.round(contrast(color, "#0b0a0d") * 10) / 10 >= 5.1, color);
  }
  // The green and the blue had white at 2.85:1 under the old brightness cut.
  assert.equal(readableInk("#57ab5a"), "#0b0a0d");
  assert.equal(readableInk("#539bf5"), "#0b0a0d");
});

test("a dark colour takes white, and any colour the better of the two", () => {
  assert.equal(readableInk("#1f2a44"), "#ffffff");
  assert.equal(readableInk("#0000ff"), "#ffffff");
  for (const color of ["#808080", "#777777", "#888888", "#7a5c3e", "#ff0000"]) {
    const ink = readableInk(color);
    const other = ink === "#ffffff" ? "#0b0a0d" : "#ffffff";
    assert.ok(contrast(color, ink) >= contrast(color, other), color);
  }
  // Something that is not a colour keeps the old default.
  assert.equal(readableInk("tomato"), "#ffffff");
});

test("the label's properties carry the colour, its ink and a pill of the ink's opposite", () => {
  const light = tierColorStyle("#e3b341") as Record<string, string>;
  assert.equal(light["--tier"], "#e3b341");
  assert.equal(light["--tier-ink"], "#0b0a0d");
  assert.match(light["--tier-pill"], /^rgb\(255 255 255 \/ /);
  const dark = tierColorStyle("#1f2a44") as Record<string, string>;
  assert.equal(dark["--tier-ink"], "#ffffff");
  assert.match(dark["--tier-pill"], /^rgb\(0 0 0 \/ /);
});

test("the name steps down by its length and its longest word", () => {
  assert.equal(tierLabelStep("S"), 0);
  assert.equal(tierLabelStep("S+"), 0);
  assert.equal(tierLabelStep("Meh"), 1);
  assert.equal(tierLabelStep("Amei"), 1);
  assert.equal(tierLabelStep("Odiei"), 2);
  assert.equal(tierLabelStep("Bom demais"), 3);
  assert.equal(tierLabelStep("Favoritos"), 3);
  assert.equal(tierLabelStep("Nunca joguei"), 3);
  assert.equal(tierLabelStep("Obrigatório"), 4);
  assert.equal(tierLabelStep("Obra-prima absoluta"), 4);
  assert.equal(tierLabelStep("  S  "), 0);
  assert.equal(tierLabelStep("Larguei no meio do caminho"), 4);
  // A letter is the display letter; the longest names stop at the body's
  // 13px on a phone, never under it.
  assert.match(tierNameClass("S"), /\btext-28\b.*\bsm:text-30\b/);
  const long = tierNameClass("Joguei e não gostei nada");
  assert.match(long, /\btext-13\b/);
  assert.doesNotMatch(long, /\btext-(9|10|11|12)\b/);
});

test("a long name takes the lines the board's row holds, and the row never grows for it", () => {
  // Two lines cut "Larguei no meio do caminho" (26 of the 30 characters a
  // tier may have) after "meio do" at every width.
  const name = tierNameClass("Larguei no meio do caminho");
  assert.doesNotMatch(name, /(^|\s)line-clamp-2(\s|$)/);
  // At each width, the longest names' size and how many lines they may
  // take, from the classes themselves.
  const at = (prefix: string, kind: "text" | "line-clamp") =>
    name.match(new RegExp(`(?:^|\\s)${prefix}${kind}-(\\d+)(?:\\s|$)`))?.[1];
  let size = Number(at("", "text"));
  let lines = Number(at("", "line-clamp"));
  const leading = Number(name.match(/leading-\[([\d.]+)\]/)![1]);
  for (const prefix of ["", "sm:", "lg:"]) {
    size = Number(at(prefix, "text") ?? size);
    lines = Number(at(prefix, "line-clamp") ?? lines);
    assert.ok(size >= 13, `${prefix} under the body's 13px`);
    // A name of 30 characters takes four lines in the phone's 72px block
    // (five in the 56px one under 375px) and three from 621px.
    assert.ok(lines >= (prefix ? 3 : 5), `${prefix} cuts a long name`);
    // The row is at least one cover tall, 124px; the label's padding (16),
    // the gap (6) and the count's pill (18) leave the name 84px.
    assert.ok(
      lines * size * leading <= 124 - 16 - 6 - 18,
      `${prefix} grows the row`,
    );
  }
  // The plot's plates and the card's rows are as tall as their rows.
  assert.match(
    tierNameClass("Larguei no meio do caminho", "plot"),
    /\bline-clamp-2\b/,
  );
  assert.match(
    tierNameClass("Larguei no meio do caminho", "card"),
    /\bline-clamp-2\b/,
  );
});

test("the editor takes as long a name as the database keeps", async () => {
  // The editor stopped at 24 while save_tierlist keeps 30, so a name the
  // board reads whole could not be typed. The last migration that defines
  // the save is the one in force.
  const folder = new URL("../../../../db/migrations/", import.meta.url);
  const files = (await readdir(folder))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  let kept: number | undefined;
  for (const name of files) {
    const sql = await readFile(new URL(name, folder), "utf8");
    for (const [body] of sql.matchAll(
      /FUNCTION public\.save_tierlist\([\s\S]*?\$function\$;/g,
    )) {
      const cut = body.match(/trim\(tier->>'label'\)[^;]*?,\s*(\d+)\)/)?.[1];
      if (cut) kept = Number(cut);
    }
  }
  assert.equal(kept, 30);
  assert.equal(TIER_LABEL_MAX, kept);
});
