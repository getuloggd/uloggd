import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  Checkbox,
  checkboxClass,
  checkboxIndicatorClass,
} from "@/components/ui/checkbox.tsx";
import {
  RadioGroup,
  RadioGroupItem,
  radioItemClass,
} from "@/components/ui/radio-group.tsx";
import {
  Switch,
  switchClass,
  switchThumbClass,
  switchThumbOnClass,
} from "@/components/ui/switch.tsx";
import { Toggle, toggleClass } from "@/components/ui/toggle.tsx";

/**
 * The switch, the checkbox, the radio item and the toggle: their look, and
 * whether each of their states can be seen.
 *
 * Their look came from an unlayered stylesheet in the lists feature
 * (`lists/styles/formats.css`), which beat every utility a caller passed and
 * which other features overrode again. It is utilities in the components
 * now, and no stylesheet names the `ui-*` hooks.
 *
 * The QA of 2026-10-16 found the light theme's switches off could not be
 * told from on at a glance: a white thumb on a pale track, about 1.2:1. The
 * owner's rule since is that every state of these controls holds 3:1 (WCAG
 * 1.4.11) against what it sits on, in every theme. What that means for each:
 *
 * - off or empty, the control is a field: the 3:1 outline over the inset
 *   well (held for every field by `control-border-contrast.test.mts`), and
 *   the switch's thumb 3:1 on that well;
 * - on or ticked, the accent fill edged in a colour that holds 3:1 on every
 *   surface, and the thumb or the tick 3:1 on the fill;
 * - a toggle pressed, its edge 3:1 on every surface (at rest it is a button
 *   with a label, which may keep the quieter edge).
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

type Rgb = [number, number, number];
type Colour = { rgb: Rgb; alpha: number };
type Tokens = Map<string, string>;

function declarations(css: string, selector: string): Tokens {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `could not find the rule ${selector}`);
  const end = css.indexOf("\n}", start);
  return new Map(
    [...css.slice(start, end).matchAll(/^\s*(--[\w-]+)\s*:\s*([^;]+);/gm)].map(
      (match) => [match[1], match[2].trim()] as const,
    ),
  );
}

/** A colour as the root computes it: hex or rgb(), a var() followed. */
function parse(tokens: Tokens, value: string, seen = 0): Colour {
  assert.ok(seen < 8, `${value} refers to itself`);
  const reference = /^var\(--([\w-]+)\)$/.exec(value);
  if (reference) {
    const next = tokens.get(`--${reference[1]}`);
    assert.ok(next, `--${reference[1]} is not declared for this theme`);
    return parse(tokens, next, seen + 1);
  }
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const digits =
      hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join("") : hex[1];
    return {
      rgb: [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16)) as Rgb,
      alpha: 1,
    };
  }
  const rgb =
    /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[/,]\s*([\d.]+)(%?))?\s*\)$/.exec(
      value,
    );
  if (rgb) {
    const alpha =
      rgb[4] === undefined
        ? 1
        : rgb[5] === "%"
          ? Number(rgb[4]) / 100
          : Number(rgb[4]);
    return { rgb: [rgb[1], rgb[2], rgb[3]].map(Number) as Rgb, alpha };
  }
  assert.fail(`${value} is a format this test cannot compute`);
}

function over(top: Colour, below: Rgb): Rgb {
  return top.rgb.map(
    (channel, index) => channel * top.alpha + below[index] * (1 - top.alpha),
  ) as Rgb;
}

function luminance(rgb: Rgb) {
  const [r, g, b] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb) {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * 3:1. A translucent line is held a little over it, as the field outline
 * is: the browser blends it to whole channel values, and screenshots came
 * out up to 0.07 under the sum. An opaque colour renders as computed.
 */
const needed = (colour: Colour) => (colour.alpha < 1 ? 3.1 : 3);

/** The surfaces a control sits on, in each theme. */
const SURFACES = [
  "console-black",
  "console-canvas",
  "console-panel",
  "console-raised",
  "console-inset",
  "console-hover",
  "overlay-panel",
];

async function themes() {
  const css = await readProjectCss(path.join(ROOT, "src/styles/globals.css"));
  // The dark colours are the root's; the others set what they change on top
  // of them, the way the cascade does on <html>.
  const dark = declarations(css, '[data-tone="light"] [data-tone="dark"] {');
  const withTheme = (selector: string) =>
    new Map([...dark, ...declarations(css, selector)]);
  return [
    { name: "dark", tokens: dark },
    { name: "light", tokens: withTheme('[data-tone="light"] {') },
    { name: "gray", tokens: withTheme(':root[data-theme="gray"] {') },
    { name: "onyx", tokens: withTheme(':root[data-theme="onyx"] {') },
  ];
}

/** The utility colour names of the theme (`bg-inset`) and what each reads. */
async function themeColours() {
  const css = await read("src/styles/tokens.css");
  const names = new Map(
    [
      ...css.matchAll(/--color-([\w-]+):\s*(var\(--[\w-]+\)|#[0-9a-f]+);/gi),
    ].map((match) => [match[1], match[2]] as const),
  );
  assert.ok(names.size > 20, "the theme's colour names were not found");
  return names;
}

/**
 * The colour a class string gives one property in one state: `bg` with no
 * state (`bg-inset`), or with one (`data-checked:bg-brand`). Exactly one,
 * so a state that loses its colour, or gains a second, fails here. A
 * variable named in the class (`bg-(--field-fill)`) comes back as that
 * variable's name, `--field-fill`.
 */
function utilityColour(
  classes: string,
  property: "bg" | "border" | "text",
  state: string | null,
) {
  const found = classes
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => token.split(":"))
    .filter((parts) =>
      state === null
        ? parts.length === 1
        : parts.join(":").startsWith(`${state}:`) && parts.length === 2,
    )
    .map((parts) => parts.at(-1)!)
    .map((utility) =>
      new RegExp(
        `^${property}-(?:([a-z-]+)|\\((--[\\w-]+)\\))(?:/(\\d+))?$`,
      ).exec(utility),
    )
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => ({ name: match[1] ?? match[2], alpha: match[3] }))
    // `border-0` and the like are widths, `text-12` a size.
    .filter(({ name }) => !/^\d/.test(name) && name !== "solid");
  assert.equal(
    found.length,
    1,
    `${state ?? "rest"}: expected one ${property} colour in "${classes}"`,
  );
  return found[0];
}

async function resolver() {
  const names = await themeColours();
  return (tokens: Tokens, colour: { name: string; alpha?: string }) => {
    const value = colour.name.startsWith("--")
      ? `var(${colour.name})`
      : colour.name === "white"
        ? "#ffffff"
        : colour.name === "black"
          ? "#000000"
          : names.get(colour.name);
    assert.ok(value, `${colour.name} is not a colour of the theme`);
    const parsed = parse(tokens, value);
    return colour.alpha
      ? { rgb: parsed.rgb, alpha: (parsed.alpha * Number(colour.alpha)) / 100 }
      : parsed;
  };
}

type Check = {
  what: string;
  /** The edge or mark, and the fill it is painted over (none: the surface). */
  line: { name: string; alpha?: string };
  fill?: { name: string; alpha?: string };
  /** Against every surface, or against the fill it sits in. */
  against: "surfaces" | "fill";
};

const CHECKS: Check[] = [
  {
    what: "the switch's track off",
    line: utilityColour(switchClass, "border", null),
    fill: utilityColour(switchClass, "bg", null),
    against: "surfaces",
  },
  {
    what: "the switch's thumb off, on its track",
    line: utilityColour(switchThumbClass, "bg", null),
    fill: utilityColour(switchClass, "bg", null),
    against: "fill",
  },
  {
    what: "the switch's track on",
    line: utilityColour(switchClass, "border", "data-checked"),
    fill: utilityColour(switchClass, "bg", "data-checked"),
    against: "surfaces",
  },
  {
    what: "the switch's thumb on, on its track",
    line: utilityColour(switchThumbOnClass, "bg", null),
    fill: utilityColour(switchClass, "bg", "data-checked"),
    against: "fill",
  },
  {
    what: "an empty checkbox",
    line: utilityColour(checkboxClass, "border", null),
    fill: utilityColour(checkboxClass, "bg", null),
    against: "surfaces",
  },
  {
    what: "a ticked checkbox",
    line: utilityColour(checkboxClass, "border", "data-checked"),
    fill: utilityColour(checkboxClass, "bg", "data-checked"),
    against: "surfaces",
  },
  {
    what: "the tick, on its box",
    line: utilityColour(checkboxClass, "text", "data-checked"),
    fill: utilityColour(checkboxClass, "bg", "data-checked"),
    against: "fill",
  },
  {
    what: "a pressed toggle's edge",
    line: utilityColour(toggleClass, "border", "data-pressed"),
    against: "surfaces",
  },
];

test("every state of a switch, a checkbox and a toggle holds 3:1, in every theme", async () => {
  const colour = await resolver();
  const failures: string[] = [];
  for (const theme of await themes())
    for (const check of CHECKS) {
      const line = colour(theme.tokens, check.line);
      const fill = check.fill && colour(theme.tokens, check.fill);
      if (fill)
        assert.equal(fill.alpha, 1, `${check.what}: its fill is opaque`);
      if (check.against === "fill") {
        assert.ok(fill, `${check.what} names its fill`);
        const ratio = contrast(over(line, fill.rgb), fill.rgb);
        if (ratio < needed(line))
          failures.push(
            `${theme.name}: ${check.what} is ${ratio.toFixed(2)}:1 (${check.line.name} on ${check.fill!.name})`,
          );
        continue;
      }
      for (const name of SURFACES) {
        const surface = parse(theme.tokens, `var(--${name})`).rgb;
        // The edge is painted over the control's own fill, which runs under
        // the border, and seen against the surface around it.
        const inside = fill ? fill.rgb : surface;
        const ratio = contrast(over(line, inside), surface);
        if (ratio < needed(line))
          failures.push(
            `${theme.name}: ${check.what} is ${ratio.toFixed(2)}:1 on --${name} (${check.line.name})`,
          );
      }
    }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

test("the review composer's achievement cards are the Toggle, pressed in a gold edge that holds 3:1", async () => {
  // composer.css drew them as `.review-achievement-toggles button`, which
  // beat the Toggle's utilities (its hover among them, so the cards had
  // none once it carried data-ui) and pressed them at 30% gold, under 3:1.
  const source = await read(
    "src/features/reviews/components/review-studio-form.tsx",
  );
  const classes = /const achievementToggleClass =\s*"([^"]+)"/.exec(
    source,
  )?.[1];
  assert.ok(classes, "the composer names its achievement cards' classes");
  assert.equal(
    [...source.matchAll(/className=\{achievementToggleClass\}/g)].length,
    2,
  );
  const colour = await resolver();
  const edge = utilityColour(classes, "border", "data-pressed");
  const failures: string[] = [];
  for (const theme of await themes())
    for (const name of SURFACES) {
      const surface = parse(theme.tokens, `var(--${name})`).rgb;
      const line = colour(theme.tokens, edge);
      const ratio = contrast(over(line, surface), surface);
      if (ratio < needed(line))
        failures.push(
          `${theme.name}: ${ratio.toFixed(2)}:1 on --${name} (${edge.name})`,
        );
    }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
  for (const file of [
    "src/features/reviews/styles/composer.css",
    "src/styles/state-overrides.css",
  ])
    assert.doesNotMatch(
      (await read(file)).replace(/\/\*[\s\S]*?\*\//g, ""),
      /\.review-achievement-toggles\s+(?:button|strong|small)/,
      file,
    );
});

test("the light theme's switch off shows its thumb", async () => {
  // The case that started the rule, by name: a white thumb on the light
  // theme's pale well was 1.2:1.
  const colour = await resolver();
  const light = (await themes()).find(({ name }) => name === "light")!;
  const thumb = colour(
    light.tokens,
    utilityColour(switchThumbClass, "bg", null),
  );
  const well = colour(light.tokens, utilityColour(switchClass, "bg", null));
  assert.ok(contrast(thumb.rgb, well.rgb) >= 3);
  assert.notEqual(utilityColour(switchThumbClass, "bg", null).name, "white");
});

test("the controls draw their look from utilities and keep their hooks", () => {
  const off = renderToStaticMarkup(
    createElement(Switch, { checked: false, "aria-label": "Off" }),
  );
  const on = renderToStaticMarkup(
    createElement(Switch, { checked: true, "aria-label": "On" }),
  );
  for (const markup of [off, on]) {
    assert.match(markup, /class="ui-switch [^"]*\bborder-field\b/);
    assert.match(markup, /class="ui-switch-thumb [^"]*\bsize-4\b/);
    // Migrated: the legacy hover outline in controls.css leaves it alone.
    assert.match(markup, /<button[^>]*\bdata-ui="true"/);
  }
  assert.doesNotMatch(off, /translate-x-4\.5/);
  assert.match(on, /ui-switch-thumb[^"]*translate-x-4\.5[^"]*bg-white/);
  assert.match(on, /data-checked="true"/);

  const box = renderToStaticMarkup(
    createElement(Checkbox, { checked: true, "aria-label": "Box" }),
  );
  assert.match(box, /class="ui-checkbox [^"]*\bsize-4\.5\b/);
  assert.match(box, /class="ui-checkbox-indicator [^"]*\bopacity-0\b/);

  const group = renderToStaticMarkup(
    createElement(
      RadioGroup,
      { value: "a", "aria-label": "Group" },
      createElement(
        RadioGroupItem,
        { value: "a", className: "rounded-9" },
        "A",
      ),
    ),
  );
  assert.match(group, /class="ui-radio-group min-w-0"/);
  assert.match(
    group,
    /class="ui-radio-item [^"]*\bcursor-pointer\b[^"]*\brounded-9\b/,
  );
  assert.match(group, /class="ui-radio-indicator [^"]*\bopacity-0\b/);

  const toggle = renderToStaticMarkup(
    createElement(Toggle, { pressed: true }, "Tag"),
  );
  assert.match(toggle, /class="ui-toggle [^"]*\brounded-8\b/);
  assert.match(toggle, /\bdata-pressed=""/);

  // Each one rings in the bright step with its style, and dims when off.
  for (const classes of [
    switchClass,
    checkboxClass,
    radioItemClass,
    toggleClass,
  ]) {
    for (const ring of [
      "focus-visible:outline-solid",
      "focus-visible:outline-2",
      "focus-visible:outline-brand-bright",
    ])
      assert.ok(classes.split(" ").includes(ring), `${ring} in "${classes}"`);
    assert.match(classes, /\b(data-)?disabled:opacity-50\b/);
  }
  assert.match(checkboxIndicatorClass, /\bdata-checked:opacity-100\b/);
});

test("no stylesheet styles the controls' hooks", async () => {
  // An unlayered rule beats every utility, so one rule naming a hook would
  // take the look back from the component (and from its caller's classes):
  // the radio's border and font reset is why Settings, the sign-in code and
  // the catalogue's filters drew their options on a box inside the item.
  const hooks =
    /\.ui-(?:checkbox|checkbox-indicator|radio-group|radio-item|radio-indicator|switch|switch-thumb|toggle)\b/;
  const entries = await readdir(path.join(ROOT, "src"), { recursive: true });
  const found: string[] = [];
  for (const entry of entries.filter((one) => one.endsWith(".css"))) {
    const file = path.join("src", entry).replaceAll("\\", "/");
    const css = (await read(file)).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [index, line] of css.split("\n").entries())
      if (hooks.test(line)) found.push(`${file}:${index + 1}: ${line.trim()}`);
  }
  // The create-list dialog's format picker, the last sheet that drew on the
  // radio item, draws its cards with utilities on the skin now.
  assert.deepEqual(found, [], `\n  ${found.join("\n  ")}`);
});
