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

/**
 * Every background muted or dim text is drawn on. Panel and canvas are the
 * common ones; inset is the dimmest, and it is the one that used to fail
 * while the others passed, which is how a value picked against white ships
 * unreadable everywhere else.
 *
 * Raised and hover were missing from this list until 2026-08-05, and the
 * dark theme's muted text was below AA on both the whole time (4.30 and
 * 4.01) while the three surfaces here passed and the suite stayed green.
 * The lesson this file already stated was the exact one it was breaking:
 * a token checked against some of its surfaces has not been checked. The
 * page itself (a capture whose file is gone says so on it) and the overlay
 * (menus, popovers, dialogs) joined them on 2026-10-17.
 */
const SURFACES = [
  "console-black",
  "console-canvas",
  "console-panel",
  "console-inset",
  "console-raised",
  "console-hover",
  "overlay-panel",
];

/**
 * The four themes, each as the page sees it. Anchored at the start of each
 * block so the reader stays inside it. The dark colours are not the first
 * `:root {` any more (the measures and layers are, apart, so a toned subtree
 * can redeclare the colours alone): dark and light are found by their
 * `color-scheme`, declared ahead of their colours, gray and onyx by their
 * selector.
 *
 * Gray and onyx were not here until 2026-10-17, and the muted step was
 * below AA in both the whole time: onyx 2.77 to 3.32 on every surface, gray
 * 3.11 to 4.21 on four of them. Small words were moved to the dim step one
 * component at a time (a spoiler cover's hint, Markdown's list markers)
 * while the token stayed wrong. A theme a token is not checked in is a
 * theme it has not been checked in.
 */
function themesOf(css: string) {
  const dark = css.indexOf("color-scheme: dark");
  const themes = [
    { name: "dark", at: dark },
    { name: "light", at: css.indexOf("color-scheme: light") },
    { name: "gray", at: css.indexOf(':root[data-theme="gray"] {') },
    { name: "onyx", at: css.indexOf(':root[data-theme="onyx"] {') },
  ];
  for (const theme of themes)
    assert.ok(theme.at > 0, `could not find the ${theme.name} theme block`);
  return themes.map((theme) => ({
    name: theme.name,
    // What a theme leaves out it takes from the dark rule, which every
    // theme's root also matches: gray and onyx keep its overlay and its
    // semantic colours.
    value: (name: string) => {
      const end = css.indexOf("\n}", theme.at);
      const own = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(
        css.slice(theme.at, end),
      );
      return own ? own[1].toLowerCase() : token(css, dark, name);
    },
  }));
}

test("small text is readable on every surface it lands on, in every theme", async () => {
  const css = await readProjectCss(
    path.join(process.cwd(), "src/styles/globals.css"),
  );

  const failures: string[] = [];
  for (const theme of themesOf(css)) {
    const muted = theme.value("screen-muted");
    const dim = theme.value("screen-dim");
    const surfaces = SURFACES.map((name) => [name, theme.value(name)] as const);

    // Not just the two that started this. The gold was corrected once against
    // white and the canvas, passed both, and still failed on the inset in the
    // next browser run: a token checked against some of its surfaces is a
    // token that has not been checked.
    const gold = theme.value("achievement-gold");
    const safe = theme.value("safe-green");
    const warning = theme.value("warning-text");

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

test("the three text steps stay apart in every theme", async () => {
  // Reaching 4.5:1 on gray's lighter surfaces lifts its muted step close to
  // its dim one, and a lift too far would leave the site with two text
  // colours where it draws three. On every surface the text reads strongest,
  // dim next, muted last, and muted sits at least STEP under dim. The
  // closest two steps the site draws are the dark tone's, about 1.15:1 apart
  // (five points of lightness, see tokens.css), which is where gray's muted
  // landed; STEP is a floor under that, not a target.
  const STEP = 1.1;
  const css = await readProjectCss(
    path.join(process.cwd(), "src/styles/globals.css"),
  );
  const failures: string[] = [];
  for (const theme of themesOf(css)) {
    const fg = theme.value("screen-white");
    const dim = theme.value("screen-dim");
    const muted = theme.value("screen-muted");
    for (const name of SURFACES) {
      const surface = theme.value(name);
      const [a, b, c] = [fg, dim, muted].map((text) => contrast(text, surface));
      if (!(a > b && b > c))
        failures.push(
          `${theme.name}: on --${name} the text, dim and muted read ${a.toFixed(2)}, ${b.toFixed(2)} and ${c.toFixed(2)}:1, out of order`,
        );
    }
    const step = contrast(dim, muted);
    if (step < STEP)
      failures.push(
        `${theme.name}: --screen-muted ${muted} is ${step.toFixed(2)}:1 from --screen-dim ${dim}, needs ${STEP}:1`,
      );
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
  // where nothing reaches 4.5:1 and all of them must reach 3:1; and a
  // picture darkened by 60% (white under 60% of black), where the text and
  // its secondary colour must reach 4.5:1.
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
  const sixty = "#666666";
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
    const ratio = contrast(colour, sixty);
    assert.ok(
      ratio >= AA_NORMAL,
      `--${name} is ${ratio.toFixed(2)}:1 over ${sixty}, needs ${AA_NORMAL}:1`,
    );
  }
  // Still three colours: the text, then quieter, then quieter again.
  assert.ok(luminance(white) > luminance(dim));
  assert.ok(luminance(dim) > luminance(muted));
});

test("the gold edging a completed bingo line reads as gold and holds 3:1 on its panel, in every theme", async () => {
  // Not text, so 3:1 (a graphic, WCAG 1.4.11) against the card's panel,
  // which shows between the cells it edges. Light's text gold is darkened
  // to bronze for 4.5:1, and as the edge it read as brown around a cover
  // under a mark's blue, so light gives the edge a gold of its own, lighter
  // than that text gold; the dark rule names the text gold itself, which
  // dark, gray and onyx keep.
  const css = await readProjectCss(
    path.join(process.cwd(), "src/styles/globals.css"),
  );
  const dark = css.indexOf("color-scheme: dark");
  assert.match(
    css.slice(dark, css.indexOf("\n}", dark)),
    /--achievement-gold-edge:\s*var\(--achievement-gold\);/,
  );
  const light = css.indexOf("color-scheme: light");
  const own = /--achievement-gold-edge:\s*(#[0-9a-fA-F]{6})/.exec(
    css.slice(light, css.indexOf("\n}", light)),
  );
  assert.ok(own, "light declares the edge's own gold as a plain hex colour");
  const failures: string[] = [];
  for (const theme of themesOf(css)) {
    const gold = theme.value("achievement-gold");
    const edge = theme.name === "light" ? own[1].toLowerCase() : gold;
    const panel = theme.value("console-panel");
    const ratio = contrast(edge, panel);
    if (ratio < 3)
      failures.push(
        `${theme.name}: --achievement-gold-edge ${edge} on --console-panel ${panel} is ${ratio.toFixed(2)}:1, needs 3:1`,
      );
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
  const lightTheme = themesOf(css).find((theme) => theme.name === "light")!;
  assert.ok(
    luminance(own[1]) > luminance(lightTheme.value("achievement-gold")),
    "light's edge is lighter than its bronze text gold",
  );
});
