import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UploadBar } from "@/features/screenshots/components/gallery-upload-progress.tsx";

/**
 * The bar the upload cards and the tray share, as it is drawn: a share on
 * a track that shows in every theme, and the server's work as stripes that
 * cannot be read as done, with or without motion.
 */

const bar = (props: Parameters<typeof UploadBar>[0]) =>
  renderToStaticMarkup(createElement(UploadBar, props));

const spans = (html: string) =>
  [...html.matchAll(/<span [^>]*>/g)].map((m) => m[0]);
const width = (span: string) => Number(/width:\s*([\d.]+)%/.exec(span)?.[1]);

test("a share is a solid part on a visible track, its value rounded down", () => {
  const html = bar({ value: 0.427, label: "Envio", valueText: "42%" });
  assert.match(html, /role="progressbar"/);
  assert.match(html, /aria-valuenow="42"/);
  assert.match(html, /aria-valuetext="42%"/);
  // The tray's own border tone, not the inset that vanished on it.
  assert.match(html, /class="[^"]*\bbg-line-strong\b/);
  assert.doesNotMatch(html, /bg-inset/);
  const [solid, ...rest] = spans(html);
  assert.equal(rest.length, 0);
  assert.match(solid, /bg-brand-bright/);
  assert.ok(Math.abs(width(solid) - 42.7) < 1e-6, solid);
  // Never 100 before it is.
  assert.match(
    bar({ value: 0.996, label: "Envio", valueText: "99%" }),
    /aria-valuenow="99"/,
  );
});

test("the server's work is stripes, never a solid bar, and they stand still under reduced motion", () => {
  // One item at the server: no share at all.
  const html = bar({
    value: null,
    label: "Processando",
    valueText: "Processando",
  });
  assert.doesNotMatch(html, /aria-valuenow/);
  assert.match(html, /data-upload-bar="working"/);
  const all = spans(html);
  assert.equal(all.length, 1);
  const [stripes] = all;
  assert.doesNotMatch(stripes, /bg-brand-bright/);
  assert.match(stripes, /data-upload-working/);
  assert.match(
    stripes,
    /repeating-linear-gradient\(-45deg,var\(--brand-blurple-bright\)_0_3px,transparent_3px_6px\)/,
  );
  assert.equal(width(stripes), 100);
  // The stripes are the look; the pulse is only added with motion.
  assert.match(stripes, /animate-pulse motion-reduce:animate-none/);

  // A batch whose last item is at the server: what is published solid,
  // the server's part striped, so 98% does not read as done.
  const batch = bar({
    value: (1 + 0.98) / 2,
    working: 0.98 / 2,
    label: "Envio",
    valueText: "99%",
  });
  const [solid, striped] = spans(batch);
  assert.match(solid, /bg-brand-bright/);
  assert.doesNotMatch(solid, /rounded-full/);
  assert.ok(Math.abs(width(solid) - 50) < 1e-6, solid);
  assert.match(striped, /data-upload-working/);
  assert.ok(Math.abs(width(striped) - 49) < 1e-6, striped);
  assert.match(batch, /aria-valuenow="99"/);
});

/** "#rrggbb" or "rgb(r g b / a%)" over an opaque "#rrggbb". */
function over(colour: string, surface: string): [number, number, number] {
  const base = [1, 3, 5].map((at) => parseInt(surface.slice(at, at + 2), 16));
  if (colour.startsWith("#"))
    return [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)) as [
      number,
      number,
      number,
    ];
  const match = /rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/.exec(colour);
  assert.ok(match, colour);
  const alpha = Number(match[4]) / 100;
  return [0, 1, 2].map(
    (index) => Number(match[index + 1]) * alpha + base[index] * (1 - alpha),
  ) as [number, number, number];
}

function luminance([r, g, b]: [number, number, number]) {
  const [lr, lg, lb] = [r, g, b].map((value) => {
    const channel = value / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function contrast(a: [number, number, number], b: [number, number, number]) {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

test("the empty track shows on the tray and on a card in every theme", async () => {
  const css = await readFile(
    path.join(process.cwd(), "src/styles/tokens.css"),
    "utf8",
  );
  const dark = css.indexOf("color-scheme: dark");
  const blocks = [
    ["dark", dark],
    ["light", css.indexOf("color-scheme: light")],
    ["gray", css.indexOf(':root[data-theme="gray"] {')],
    ["onyx", css.indexOf(':root[data-theme="onyx"] {')],
  ] as const;
  // What a theme leaves out it takes from the dark rule.
  const value = (at: number, name: string) => {
    const read = (from: number) =>
      new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6}|rgb\\([^)]*\\))`).exec(
        css.slice(from, css.indexOf("\n}", from)),
      )?.[1];
    const found = read(at) ?? read(dark);
    assert.ok(found, name);
    return found;
  };
  for (const [theme, at] of blocks) {
    assert.ok(at > 0, theme);
    // The tray is the overlay; an item's card in it is the panel.
    for (const surface of ["overlay-panel", "console-panel"]) {
      const ground = value(at, surface);
      const track = over(value(at, "shell-line-strong"), ground);
      const ratio = contrast(track, over(ground, ground));
      assert.ok(
        ratio >= 1.3,
        `${theme}: the track on --${surface} is ${ratio.toFixed(2)}:1`,
      );
    }
  }
  // What it was: the inset on the dark tray, 1.07:1.
  const inset = contrast(
    over(value(dark, "console-inset"), value(dark, "overlay-panel")),
    over(value(dark, "overlay-panel"), value(dark, "overlay-panel")),
  );
  assert.ok(inset < 1.3, String(inset));
});
