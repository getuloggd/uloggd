import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SensitiveCover } from "@/components/shared/sensitive-cover";
import { SpoilerCover } from "@/components/shared/spoiler-cover";
import {
  SpoilerGroupContext,
  SpoilerMark,
} from "@/components/shared/spoiler-mark";

/**
 * Whether the spoiler pattern's small parts can be read and found in every
 * theme. The covers' hint ("Toque/Clique para revelar") and their open row
 * are 11px, and were in the muted step, which in onyx was 3.3:1 on the cover's
 * own inset; and the inline mark's focus ring sat 2px outside a box that is a
 * space away from the words beside it, so it ran into them.
 */

const html = (node: ReactNode) =>
  renderToStaticMarkup(node).replace(/<!-- -->/g, "");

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

/** The block a theme's colours are declared in, up to its closing brace. */
function block(css: string, marker: string) {
  const start = css.indexOf(marker);
  assert.ok(start >= 0, `could not find ${marker}`);
  const end = css.indexOf("\n}", start);
  return css.slice(start, end);
}

function hex(body: string, name: string) {
  return new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(body)?.[1];
}

/**
 * Every theme's value of a property. Gray and onyx declare their own
 * surfaces and text, and take what they leave out (the accent) from dark.
 */
async function themes() {
  const css = await readProjectCss(
    path.join(process.cwd(), "src/styles/globals.css"),
  );
  const dark = block(css, "color-scheme: dark");
  const bodies = {
    dark,
    light: block(css, "color-scheme: light"),
    gray: block(css, ':root[data-theme="gray"] {'),
    onyx: block(css, ':root[data-theme="onyx"] {'),
  };
  // What a colour utility reads: `text-dim` is --color-dim, which points at
  // a theme property.
  const utility = (name: string) => {
    const match = new RegExp(`--color-${name}:\\s*var\\(--([\\w-]+)\\)`).exec(
      css,
    );
    assert.ok(match, `--color-${name} is not a plain var() any more`);
    return match[1];
  };
  const value = (theme: keyof typeof bodies, name: string) => {
    const found = hex(bodies[theme], name) ?? hex(dark, name);
    assert.ok(found, `--${name} is missing in ${theme}`);
    return found.toLowerCase();
  };
  return {
    names: Object.keys(bodies) as (keyof typeof bodies)[],
    utility,
    value,
  };
}

/** Where a cover can sit, and the hover it lightens to. */
const SURFACES = [
  "console-black",
  "console-canvas",
  "console-panel",
  "console-raised",
  "console-inset",
  "console-hover",
];

test("a cover's small words read at 4.5:1 on every surface in every theme", async () => {
  const { names, utility, value } = await themes();
  const covers = [
    html(
      createElement(
        SpoilerCover,
        { kind: "review", lang: "pt-BR" } as Parameters<typeof SpoilerCover>[0],
        "x",
      ),
    ),
    html(
      createElement(
        SensitiveCover,
        { sensitive: true, lang: "pt-BR" } as Parameters<
          typeof SensitiveCover
        >[0],
        "x",
      ),
    ),
  ];
  const failures: string[] = [];
  for (const cover of covers) {
    // The hint under the title, and the summary's own colour, which the open
    // row ("Ocultar spoilers") is drawn in.
    const hint = /<span class="text-11 leading-snug (text-[\w-]+)">/.exec(
      cover,
    )?.[1];
    const summary =
      /<summary[^>]*class="[^"]*?(?:^|\s)(text-(?!\d)[\w-]+)(?=\s)/.exec(
        cover,
      )?.[1];
    assert.ok(hint, "the cover's hint is gone or no longer one colour class");
    assert.ok(summary, "the cover's summary no longer sets its colour");
    for (const colour of [hint, summary]) {
      const property = utility(colour.replace(/^text-/, ""));
      for (const theme of names)
        for (const surface of SURFACES) {
          const ratio = contrast(value(theme, property), value(theme, surface));
          if (ratio < 4.5)
            failures.push(
              `${theme}: ${colour} on --${surface} is ${ratio.toFixed(2)}:1`,
            );
        }
    }
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

test("the inline mark's focus ring is inside its box, and 3:1 against its fill", async () => {
  const hidden = html(createElement(SpoilerMark, { lang: "pt-BR" }, "x"));
  const revealed = html(
    createElement(
      SpoilerGroupContext.Provider,
      { value: { revealed: new Set(["0"]), reveal: () => {} } },
      createElement(SpoilerMark, { lang: "pt-BR", group: "0" }, "x"),
    ),
  );
  assert.match(hidden, /data-spoiler="hidden"/);
  assert.match(revealed, /data-spoiler="revealed"/);
  for (const mark of [hidden, revealed]) {
    const classes = /class="([^"]*)"/.exec(mark)?.[1].split(" ") ?? [];
    // Drawn on the inside edge, so it never reaches the letters beside the
    // mark; still the solid 2px ring every control has.
    assert.ok(classes.includes("focus-visible:-outline-offset-2"), mark);
    assert.ok(
      !classes.some((name) => /^focus-visible:outline-offset-/.test(name)),
    );
    assert.ok(classes.includes("focus-visible:outline-solid"));
    assert.ok(classes.includes("focus-visible:outline-2"));
    assert.ok(classes.includes("focus-visible:outline-brand-bright"));
  }
  // Inside the box, the ring is seen against the mark's own fill (the
  // hidden pill and its hover) and the surface the text is on.
  const { names, utility, value } = await themes();
  const ring = utility("brand-bright");
  const failures: string[] = [];
  for (const theme of names)
    for (const surface of SURFACES) {
      const ratio = contrast(value(theme, ring), value(theme, surface));
      if (ratio < 3)
        failures.push(
          `${theme}: the ring on --${surface} is ${ratio.toFixed(2)}:1`,
        );
    }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});
