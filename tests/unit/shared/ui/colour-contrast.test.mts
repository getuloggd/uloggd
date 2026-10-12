import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";

/**
 * Whether the text on this site can be read.
 *
 * The first accessibility scan ever run against it came back with the same
 * finding on all six pages it looked at: seventeen or eighteen elements per
 * page below the WCAG AA contrast minimum. Not an edge case, and not one
 * component; two design tokens used everywhere.
 *
 * That scan needs a browser, which means it runs only in CI and takes six
 * minutes. This is the same arithmetic against the same tokens, and it runs
 * in milliseconds, so the next value somebody picks by eye fails here first.
 *
 * The rule is 4.5:1 for ordinary text, and the surface that decides is the
 * least contrasting one the text lands on, not the most.
 */

function luminance(hex: string) {
  const value = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((offset) => {
    const channel = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string) {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Reads one custom property out of one theme block.
 *
 * Bounded by the block's own closing brace, not by a character count. Slicing
 * a fixed window past the end read the next theme's values and reported the
 * dark palette as failing against a light background, which is a pair that
 * never appears on screen.
 */
function token(css: string, blockStart: number, name: string) {
  const end = css.indexOf("\n}", blockStart);
  assert.ok(end > blockStart, "the theme block has no closing brace");
  const block = css.slice(blockStart, end);
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(block);
  assert.ok(match, `--${name} is missing or no longer a plain hex colour`);
  return match[1].toLowerCase();
}

const AA_NORMAL = 4.5;

test("muted text is readable on every surface it lands on", async () => {
  const css = await readProjectCss(
    path.join(process.cwd(), "src/styles/globals.css"),
  );
  // Anchored at the start of each block so the reader stays inside it. The
  // dark colours are not the first `:root {` any more (the measures and
  // layers are, apart, so a toned subtree can redeclare the colours alone):
  // each theme is found by its `color-scheme`, declared ahead of its colours.
  const themes = [
    { name: "dark", at: css.indexOf("color-scheme: dark") },
    { name: "light", at: css.indexOf("color-scheme: light") },
  ];

  const failures: string[] = [];
  for (const theme of themes) {
    assert.ok(theme.at > 0, `could not find the ${theme.name} theme block`);
    const muted = token(css, theme.at, "screen-muted");
    const dim = token(css, theme.at, "screen-dim");
    // Every background muted or dim text is drawn on. Panel and canvas are the
    // common ones; inset is the dimmest, and it is the one that used to fail
    // while the others passed, which is how a value picked against white ships
    // unreadable everywhere else.
    //
    // Raised and hover were missing from this list until 2026-08-05, and the
    // dark theme's muted text was below AA on both the whole time (4.30 and
    // 4.01) while the three surfaces here passed and the suite stayed green.
    // The lesson this file already stated was the exact one it was breaking:
    // a token checked against some of its surfaces has not been checked.
    const surfaces = [
      "console-canvas",
      "console-panel",
      "console-inset",
      "console-raised",
      "console-hover",
    ].map((name) => [name, token(css, theme.at, name)] as const);

    // Not just the two that started this. The gold was corrected once against
    // white and the canvas, passed both, and still failed on the inset in the
    // next browser run: a token checked against some of its surfaces is a
    // token that has not been checked.
    const gold = token(css, theme.at, "achievement-gold");
    const safe = token(css, theme.at, "safe-green");
    const warning = token(css, theme.at, "warning-text");

    for (const [label, text] of [
      ["screen-muted", muted],
      ["screen-dim", dim],
      ["achievement-gold", gold],
      ["safe-green", safe],
      ["warning-text", warning],
    ] as const)
      for (const [surfaceName, surface] of surfaces) {
        const ratio = contrast(text, surface);
        if (ratio < AA_NORMAL)
          failures.push(
            `${theme.name}: --${label} ${text} on --${surfaceName} ${surface} is ${ratio.toFixed(2)}:1, needs ${AA_NORMAL}:1`,
          );
      }
  }

  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

test("the contrast maths agrees with the reference values", async () => {
  // Guards the guard. Without this, a broken luminance function reports
  // everything as passing and the test above becomes decoration.
  assert.equal(contrast("#ffffff", "#000000").toFixed(0), "21");
  assert.equal(contrast("#000000", "#ffffff").toFixed(0), "21");
  assert.equal(contrast("#777777", "#ffffff").toFixed(2), "4.48");
  // The exact pair the browser scan reported, to two decimals.
  assert.equal(contrast("#747984", "#ffffff").toFixed(2), "4.37");
});

test("a toned part of a page redeclares every token its theme changes", async () => {
  // A profile background marks part of a page data-tone="dark" or "light"
  // (tokens.css). A token the light rule sets that the dark-tone rule does
  // not reset leaks the light value into a dark part for light-theme
  // visitors; one gray or onyx sets that the light rule does not leaks
  // their dark value into a light part. Both held when the tones came in;
  // this keeps the next token from breaking them unseen.
  const css = await readProjectCss(
    path.join(process.cwd(), "src/styles/globals.css"),
  );
  const declared = (selector: string) => {
    const start = css.indexOf(selector);
    assert.ok(start >= 0, `could not find the rule ${selector}`);
    const end = css.indexOf("\n}", start);
    return new Set(
      [...css.slice(start, end).matchAll(/^\s*(--[\w-]+)\s*:/gm)].map(
        (match) => match[1],
      ),
    );
  };
  const darkTone = declared('[data-tone="light"] [data-tone="dark"] {');
  const light = declared('[data-tone="light"] {');
  // Found and read, not two empty sets agreeing.
  assert.ok(light.size > 10 && darkTone.size >= light.size);
  const missing = (from: Set<string>, into: Set<string>) =>
    [...from].filter((name) => !into.has(name));

  assert.deepEqual(
    missing(light, darkTone),
    [],
    "light tokens a dark part keeps",
  );
  for (const theme of ["gray", "onyx"])
    assert.deepEqual(
      missing(declared(`:root[data-theme="${theme}"] {`), light),
      [],
      `${theme} tokens a light part keeps`,
    );
});

test("text in a dark-toned part reads over a darkened picture in every theme", async () => {
  // A dark tone sits over a picture the owner darkened, not over a theme's
  // surface, and onyx's muted grey (made for near-black) once read at 1.75:1
  // there. The tone's own text colours are declared after every theme, so
  // they hold in all four. They are checked against the lightest picture
  // that still counts as dark: white darkened by half, the threshold where
  // an automatic tone turns dark (DARK_DIM in the profile's layout grid),
  // where nothing reaches 4.5:1 and all of them must reach 3:1; and white
  // darkened by 60%, the poster's, where the text and its secondary colour
  // must reach 4.5:1.
  const css = await readProjectCss(
    path.join(process.cwd(), "src/styles/globals.css"),
  );
  const selector = ':root[data-theme] [data-tone="dark"] {';
  const at = css.indexOf(selector);
  assert.ok(at >= 0, `could not find the rule ${selector}`);
  // After every theme's own colours, so it wins wherever it applies.
  for (const theme of ["light", "gray", "onyx"])
    assert.ok(
      css.indexOf(`:root[data-theme="${theme}"]`) < at,
      `the ${theme} theme comes after the dark tone's text`,
    );
  const white = token(css, at, "screen-white");
  const dim = token(css, at, "screen-dim");
  const muted = token(css, at, "screen-muted");
  const half = "#808080";
  const poster = "#666666";
  for (const [name, colour] of [
    ["screen-white", white],
    ["screen-dim", dim],
    ["screen-muted", muted],
  ] as const) {
    const ratio = contrast(colour, half);
    assert.ok(
      ratio >= 3,
      `--${name} is ${ratio.toFixed(2)}:1 over ${half}, needs 3:1`,
    );
  }
  for (const [name, colour] of [
    ["screen-white", white],
    ["screen-dim", dim],
  ] as const) {
    const ratio = contrast(colour, poster);
    assert.ok(
      ratio >= AA_NORMAL,
      `--${name} is ${ratio.toFixed(2)}:1 over ${poster}, needs ${AA_NORMAL}:1`,
    );
  }
  // Still three colours: the text, then quieter, then quieter again.
  assert.ok(luminance(white) > luminance(dim));
  assert.ok(luminance(dim) > luminance(muted));
});
