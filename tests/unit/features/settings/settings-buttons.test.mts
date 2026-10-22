import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buttonClass } from "@/components/ui/button.ts";
import { checkboxClass } from "@/components/ui/checkbox.tsx";
import { switchClass } from "@/components/ui/switch.tsx";
import { tabClass } from "@/components/ui/tabs.tsx";
import { ProfileImageHistory } from "@/features/settings/components/profile-image-history.tsx";

/**
 * Settings' buttons, as the owner asked for them on 2026-10-21: "nas
 * configurações nem todos os botões têm hover" and "os botões das configs
 * estão sem borda". Each part of that is held here:
 *
 * - the neutral button's hover moves its edge, not only its fill (the edge
 *   it hovered to was the colour it rested in, in every theme);
 * - a switch and a checkbox answer the pointer on and off, and a checkbox
 *   from its label's row too; a tab's ring is not cut off by its bar;
 * - no button in Settings is borderless, a hand-drawn one included, save
 *   the two named links in all but name;
 * - a provider's Conectar keeps its white label readable when hovered;
 * - "Usadas antes" draws its forget controls only in its forgetting mode,
 *   never over a picture, and a forgotten picture keeps its place with its
 *   own Desfazer (the steps themselves are in `image-history.test.mts`).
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

async function themes() {
  const css = await readProjectCss(path.join(ROOT, "src/styles/globals.css"));
  // The dark colours are the root's; the others set what they change on top.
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

/** The variable a colour utility reads (`control` is `--control-border`). */
async function colourVariable(name: string) {
  const css = await read("src/styles/tokens.css");
  const declared = new RegExp(`--color-${name}:\\s*var\\((--[\\w-]+)\\);`).exec(
    css,
  );
  assert.ok(declared, `${name} is not a colour of the theme`);
  return declared[1];
}

/** The one utility of a property in a state, by its exact variants. */
function utility(classes: string, variants: string, property: string) {
  const found = classes
    .split(/\s+/)
    .filter((token) => token.startsWith(variants))
    .map((token) => token.slice(variants.length))
    .filter((rest) => !rest.includes(":"))
    .map((rest) => new RegExp(`^${property}-([a-z-]+)$`).exec(rest)?.[1])
    .filter((name): name is string => Boolean(name));
  assert.equal(found.length, 1, `one ${variants}${property}-* in "${classes}"`);
  return found[0];
}

test("the neutral button's hover moves its edge, in every theme", async () => {
  // It hovered to `border-line-strong`, which is the very value of
  // `--control-border` in every theme: the edge stood still and only the
  // fill stepped, #1c1a20 to #222027 in the dark theme. The hovered edge,
  // over the hovered fill, has to stand apart from the resting edge over
  // the resting fill.
  const neutral = buttonClass({ tone: "neutral" });
  const rest = await colourVariable(utility(neutral, "", "border"));
  const hover = await colourVariable(
    utility(neutral, "hover:not-disabled:", "border"),
  );
  const restFill = await colourVariable(utility(neutral, "", "bg"));
  const hoverFill = await colourVariable(
    utility(neutral, "hover:not-disabled:", "bg"),
  );
  const failures: string[] = [];
  for (const { name, tokens } of await themes()) {
    const value = (variable: string) => parse(tokens, `var(${variable})`);
    const restEdge = over(value(rest), value(restFill).rgb);
    const hoverEdge = over(value(hover), value(hoverFill).rgb);
    const ratio = contrast(restEdge, hoverEdge);
    if (ratio < 1.5)
      failures.push(
        `${name}: ${hover} hovered is ${ratio.toFixed(2)}:1 from ${rest} at rest`,
      );
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

test("a switch and a checkbox answer the pointer on and off", () => {
  const states = (classes: string, prefix: RegExp) => {
    const tokens = classes.split(/\s+/).filter((token) => prefix.test(token));
    const colour = /:(?:border|bg)-[\w()-]+$/;
    return {
      off: tokens.some(
        (token) => /\bnot-data-checked:/.test(token) && colour.test(token),
      ),
      on: tokens.some(
        (token) =>
          /(?<!not-)data-checked:/.test(token) &&
          !/\bnot-data-checked:/.test(token) &&
          colour.test(token),
      ),
    };
  };
  // A switch that was on, or a box that was ticked, had no hover at all.
  assert.deepEqual(states(switchClass, /^hover:/), { off: true, on: true });
  assert.deepEqual(states(checkboxClass, /^hover:/), { off: true, on: true });
  // The label's row is what ticks a box, so hovering it shows on the box,
  // only where the device can hover, as `hover:` does.
  assert.deepEqual(
    states(checkboxClass, /^\[@media\(hover:hover\)\]:in-\[label:hover\]:/),
    { off: true, on: true },
  );
});

test("a tab's focus ring is inside the tab, where its bar cannot clip it", () => {
  // The bar scrolls sideways, so it clips above and below; the site's ring,
  // 3px outside, was cut away and Settings' tabs showed no focus.
  const tab = tabClass();
  for (const part of [
    "focus-visible:outline-solid",
    "focus-visible:outline-2",
    "focus-visible:outline-brand-bright",
  ])
    assert.ok(tab.split(/\s+/).includes(part), part);
  assert.match(tab, /(?:^|\s)focus-visible:-outline-offset-\d+(?:\s|$)/);
});

/** Every source file of Settings, and the Arcade card it shows. */
async function settingsSources() {
  const files: string[] = [];
  for (const dir of [
    "src/features/settings",
    "src/app/[lang]/(platform)/settings",
  ]) {
    const entries = await readdir(path.join(ROOT, dir), { recursive: true });
    for (const entry of entries)
      if (/\.tsx?$/.test(entry))
        files.push(path.join(dir, entry).replaceAll("\\", "/"));
  }
  files.push("src/features/arcade/components/settings/grants-settings.tsx");
  return files;
}

/** Where the `open` at `at` closes, past strings and nested pairs. */
function closing(source: string, at: number, open: string, close: string) {
  let depth = 0;
  let quote: string | null = null;
  for (let index = at; index < source.length; index++) {
    const char = source[index];
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === open) depth++;
    else if (char === close && --depth === 0) return index + 1;
  }
  assert.fail(`no closing ${close} after ${source.slice(at, at + 40)}`);
}

/** A JSX opening tag from its `<`, braces and the strings in them skipped. */
function openingTag(source: string, at: number) {
  for (let index = at; index < source.length; index++) {
    const char = source[index];
    if (char === "{") index = closing(source, index, "{", "}") - 1;
    else if (char === '"') index = source.indexOf('"', index + 1);
    else if (char === ">") return source.slice(at, index + 1);
  }
  assert.fail(`no end to the tag at ${source.slice(at, at + 40)}`);
}

/** The text of a tag's className, `"..."` or `{...}`, or null. */
function classNameOf(tag: string) {
  const found = /\sclassName=/.exec(tag);
  if (!found) return null;
  const start = found.index + found[0].length;
  return tag[start] === '"'
    ? tag.slice(start, tag.indexOf('"', start + 1) + 1)
    : tag.slice(start, closing(tag, start, "{", "}"));
}

/**
 * The shared classes that draw a button with its edge: the site's button,
 * a dialog's actions, a tab in its bar, and Settings' names for them. Their
 * edges are held where they are made (the quiet tone is caught below).
 */
const EDGED_CLASSES = new Set([
  "buttonClass",
  "dialogActionClass",
  "tabClass",
  "settingsButtonClass",
  "settingsRemoveButtonClass",
  "settingsDangerButtonClass",
  "settingsPrimaryButtonClass",
]);

/**
 * A button that is only an icon (close, rename, remove a device) keeps the
 * site's quiet icon button, as it does everywhere: a mark, not a word among
 * buttons. It has no edge, so it is not in the set above; it needs a name.
 */
const ICON_CLASSES = new Set(["settingsIconButtonClass", "dialogCloseClass"]);

/**
 * The only buttons that go without an edge: links in all but name, each
 * wearing the inline link's look (`settingsLinkClass`) inside the sentence
 * or under the field it belongs to. The same two are named in the comment
 * that sets the rule in `settings-card.tsx` (after `settingsButtonClass`);
 * a third is a decision for both places, not a class to reach for.
 */
const LINK_BUTTONS = [
  {
    file: "src/features/settings/components/presence-proof.tsx",
    text: "Usar um código de recuperação",
  },
  {
    file: "src/features/settings/components/username-settings.tsx",
    text: "Tentar de novo",
  },
];

/** A border width of its own: `border`, `border-2`, not a colour alone. */
const EDGE = /(?:^|\s)border(?:-[1-9]\d*)?(?=\s|$)/;
const NO_EDGE = /(?:^|\s)(?:border-transparent|border-0|border-none)(?=\s|$)/;

test("no button in Settings is borderless", async () => {
  // The quiet tone (no edge, no fill until hovered) drew Cancelar, Recusar,
  // "Carregar mais" and the pictures' Trocar and Remover as loose words
  // among bordered buttons. A dialog's cancel may still take it, from its
  // own action class; nothing else in Settings does.
  const files = await settingsSources();
  assert.ok(files.length > 20, "the settings sources were not found");
  const failures: string[] = [];
  const links: string[] = [];
  for (const file of files) {
    const source = await read(file);
    const line = (index: number) =>
      `${file}:${source.slice(0, index).split("\n").length}`;
    for (const match of source.matchAll(/settingsQuietButtonClass/g))
      failures.push(`${line(match.index)} settingsQuietButtonClass`);
    for (const match of source.matchAll(/tone(?::\s*|=)["']quiet["']/g)) {
      const before = source.slice(Math.max(0, match.index - 40), match.index);
      if (!/dialogActionClass\(\{\s*$/.test(before))
        failures.push(`${line(match.index)} the quiet tone`);
    }
    // Every button, whatever draws it. A shared class brings its edge; a
    // class written in place needs a border of its own (a button with none
    // passed the old check, which only caught one that took its edge away).
    for (const match of source.matchAll(/<button\b/g)) {
      const tag = openingTag(source, match.index);
      const className = classNameOf(tag);
      if (className === null) {
        failures.push(`${line(match.index)} a button with no class`);
        continue;
      }
      // The classes written in place, and those of a constant of this file
      // it names (`thumbClass`).
      const written = [...className.matchAll(/"([^"]*)"|`([^`$]*)`/g)].map(
        (literal) => literal[1] ?? literal[2],
      );
      const names = [...className.matchAll(/\b([a-z]\w*Class)\b/g)].map(
        (name) => name[1],
      );
      let shared = false;
      for (const name of names) {
        if (EDGED_CLASSES.has(name)) shared = true;
        else if (ICON_CLASSES.has(name)) {
          if (!/\baria-label=/.test(tag))
            failures.push(`${line(match.index)} an icon button with no name`);
          shared = true;
        } else if (name === "settingsLinkClass") {
          const body = source.slice(
            match.index,
            source.indexOf("</button>", match.index),
          );
          const named = LINK_BUTTONS.find(
            (link) => link.file === file && body.includes(link.text),
          );
          if (named) links.push(named.text);
          else
            failures.push(
              `${line(match.index)} the inline link's look on a button not named as a link`,
            );
          shared = true;
        } else {
          const local = new RegExp(
            `const ${name}\\s*=\\s*\\n?\\s*"([^"]*)"`,
          ).exec(source);
          if (local) written.push(local[1]);
          else
            failures.push(
              `${line(match.index)} ${name} is not a class known to draw an edge`,
            );
        }
      }
      const classes = written.join(" ");
      if (NO_EDGE.test(classes))
        failures.push(`${line(match.index)} a button with its edge taken away`);
      else if (!shared && !EDGE.test(classes))
        failures.push(`${line(match.index)} a hand-drawn button with no edge`);
    }
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
  // Each named exception is still there, once, and the comment that sets
  // the rule names it too.
  assert.deepEqual(
    links.toSorted(),
    LINK_BUTTONS.map((link) => link.text).toSorted(),
  );
  const card = await read("src/features/settings/components/settings-card.tsx");
  for (const { text } of LINK_BUTTONS)
    assert.ok(card.includes(`"${text}"`), `settings-card.tsx names ${text}`);
});

test("a Conectar tile keeps its white label readable under the pointer", async () => {
  // Hovered, the tile went through a brightness filter, which changes the
  // white label with the fill: a quarter lighter took Twitch's violet to
  // 3.62:1, a sixth darker greyed the label to 4.26:1. The hover is a ring
  // now, which leaves both, and each service's fill keeps its white 11px
  // label at 4.5:1.
  const [source, icons] = await Promise.all([
    read("src/features/settings/components/connection-settings.tsx"),
    read("src/components/shared/provider-icons.tsx"),
  ]);
  assert.doesNotMatch(source, /hover:brightness-/);
  assert.match(source, /hover:inset-ring-/);
  const services = [
    ...source.matchAll(/brand:\s*providerTileClass\.(\w+)/g),
  ].map((match) => match[1]);
  assert.ok(services.length >= 2, "the services were not found");
  const failures: string[] = [];
  for (const service of services) {
    const fill = new RegExp(
      `${service}:\\s*"[^"]*bg-\\[(#[0-9a-f]{6})\\]`,
      "i",
    ).exec(icons);
    assert.ok(fill, `${service}'s fill`);
    const ratio = contrast(
      parse(new Map(), fill[1]).rgb as Rgb,
      [255, 255, 255],
    );
    if (ratio < 4.5) failures.push(`${service}: ${ratio.toFixed(2)}:1`);
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

const slots = ["a", "b", "c"].map((id, index) => ({
  id,
  image_url: `https://cdn.imgchest.com/files/e2e-${id}.jpg`,
  created_at: `2026-10-0${index + 1}T12:00:00Z`,
}));

function history(lang: "pt-BR" | "en" | "es") {
  return renderToStaticMarkup(
    createElement(ProfileImageHistory, {
      kind: "AVATAR",
      read: {
        payload: { data: slots },
        error: null,
        loading: false,
        stale: false,
        invalidated: false,
        reload: () => {},
      },
      current: null,
      onSelect: () => {},
      lang,
    }),
  );
}

test("Usadas antes is pictures to use, with nothing drawn over them", () => {
  // Each thumbnail carried an x on its corner, always, whose touch area
  // reached into the picture: a tap meant to use one could forget it.
  const html = history("pt-BR");
  const buttons = [...html.matchAll(/<button\b[^>]*>/g)].map(
    (match) => match[0],
  );
  // Three pictures to use, each named for its place, and the mode's button.
  for (const place of [1, 2, 3])
    assert.ok(
      buttons.some((tag) =>
        tag.includes(`aria-label="Usar a imagem ${place} de 3 novamente"`),
      ),
      `picture ${place}`,
    );
  assert.match(
    html,
    /<button[^>]*data-history-manage[^>]*>Gerenciar<\/button>/,
  );
  assert.equal(buttons.length, 4, "nothing but the pictures and Gerenciar");
  assert.doesNotMatch(html, /Esquecer|data-history-forget|data-forgetting/);
  // The other two languages say it too.
  assert.match(history("en"), />Manage<\/button>/);
  assert.match(history("es"), />Gestionar<\/button>/);
});

test("Usadas antes draws its forget buttons only in its forgetting mode, under each picture", async () => {
  const source = await read(
    "src/features/settings/components/profile-image-history.tsx",
  );
  // The branch of the mode: from `forgetting ? (` to its `) : (`.
  const start = source.indexOf(") : forgetting ? (");
  assert.ok(start >= 0, "the strip has a forgetting mode");
  const end = source.indexOf(") : (", start + 1);
  assert.ok(end > start);
  const mode = source.slice(start, end);
  for (const marker of [
    "forget(slot)",
    "data-history-forget",
    "Esquecer a imagem ${place} de ${total}",
    "Forget image ${place} of ${total}",
    "Olvidar la imagen ${place} de ${total}",
  ]) {
    assert.ok(mode.includes(marker), `${marker} is in the mode`);
    assert.equal(
      source.split(marker).length - 1,
      1,
      `${marker} appears only there`,
    );
  }
  // Under the picture, not over it: no absolute corner badge in the mode,
  // a 32px button (40px under a finger) the picture's own width.
  assert.doesNotMatch(mode, /\babsolute\b|-top-|-right-/);
  assert.match(mode, /buttonClass\(\{\s*size: "sm",/);
  assert.match(mode, /"w-full px-0 /);
  // In the mode a picture is not a control, so no tap there uses it.
  assert.doesNotMatch(mode, /apply\(slot\)/);
  // Concluir and Escape leave it.
  assert.match(source, /tri\(lang, "Concluir", "Done", "Listo"\)/);
  assert.match(source, /if \(forgetting && cancelsRow\(event\)\) finish\(\);/);
  // The delete waits for the undo, as it did.
  assert.match(source, /const UNDO_MS = \d{4};/);
});

test("a forgotten picture keeps its place, with its own Desfazer where its trash was", async () => {
  // A double click on the first trash forgot the picture that slid under
  // the second click, and that second forget sent the first one's delete at
  // once: Desfazer brought back one picture while the other was gone.
  const source = await read(
    "src/features/settings/components/profile-image-history.tsx",
  );
  // The row is every picture not on the profile and not yet deleted: one
  // waiting for its delete is still in it.
  const row = source.slice(
    source.indexOf("const offered = slots.filter("),
    source.indexOf("const forgetting ="),
  );
  assert.match(row, /!sent\.has\(slot\.id\)/);
  assert.doesNotMatch(row, /waiting|pending/);
  // The waiting branch, first: the picture faded in its frame and a button
  // the trash's size in the trash's place, in or out of the mode.
  const start = source.indexOf("{held ? (");
  assert.ok(start >= 0, "a waiting picture has a branch of its own");
  const held = source.slice(start, source.indexOf(") : forgetting ? (", start));
  assert.match(
    held,
    /<span className=\{cn\(thumbClass, width\)\}>\{picture\}<\/span>/,
  );
  assert.match(
    held,
    /buttonClass\(\{\s*size: "sm",\s*className: "w-full px-0",?\s*\}\)/,
  );
  for (const marker of [
    "undo(slot)",
    "data-history-undo",
    "Desfazer: manter a imagem ${place} de ${total}",
    "Undo: keep image ${place} of ${total}",
    "Deshacer: conservar la imagen ${place} de ${total}",
  ])
    assert.ok(held.includes(marker), `${marker} is in the waiting branch`);
  assert.match(held, /tri\(lang, "Desfazer", "Undo", "Deshacer"\)/);
  // The second click of a double click lands on the button now in the same
  // place: neither the undo nor the forget acts on it.
  for (const call of ["undo(slot);", "forget(slot);"]) {
    const at = source.indexOf(call);
    const handler = source.slice(source.lastIndexOf("onClick=", at), at);
    assert.match(handler, /if \(event\.detail > 1\) return;/, call);
  }
  // Each forget runs its own timer, and nothing but its own end (or leaving
  // the page) sends its delete.
  assert.match(source, /timers\.current\.set\(\s*slot\.id,/);
  assert.equal(source.split("commitForget(").length - 1, 2);
  // The line says how many wait, in the three languages.
  assert.match(source, /forgottenLine\(lang, waiting\.length\)/);
});
