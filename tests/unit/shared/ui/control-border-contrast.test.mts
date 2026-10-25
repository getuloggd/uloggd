import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import path from "node:path";

/**
 * Whether a form field can be found by its outline, and told apart when it
 * has focus.
 *
 * The QA of 2026-10-14 measured the outline of text boxes, selects and
 * unchecked checkboxes at 1.36:1 against their surface in the dark theme and
 * 1.33:1 in the light one: the shared --control-border, which also draws
 * menus, dialogs and cards. The owner's rule since (2026-10-15) is WCAG
 * 1.4.11, 3:1 for the boundary of a form control, site-wide and in every
 * theme. Fields read --field-border (`border-field`) for it.
 *
 * The outline is translucent, and the browser paints it over the field's
 * own fill (the background runs under the border), not over the surface
 * around it. A field is nearly always darker inside than the card it sits
 * on in the dark themes, so the line came out darker than a sum over the
 * surface said: the QA measured 2.87 to 2.94:1 from screenshots where the
 * first version of this test computed 3.2. So the outline is blended over
 * each fill a field uses, and the result held against each surface the
 * field can sit on: a select in a dialog sits on the overlay, a search box
 * on the header bar, a checkbox in a hovered row on the hover colour. The
 * colour contrast test learned that a token checked against some of its
 * surfaces has not been checked.
 */

const ROOT = process.cwd();

type Rgb = [number, number, number];
type Colour = { rgb: Rgb; alpha: number };
type Tokens = Map<string, string>;

/** The declarations of one rule, bounded by its own closing brace. */
function declarations(css: string, selector: string) {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `could not find the rule ${selector}`);
  const end = css.indexOf("\n}", start);
  assert.ok(end > start, `the rule ${selector} has no closing brace`);
  return new Map(
    [...css.slice(start, end).matchAll(/^\s*(--[\w-]+)\s*:\s*([^;]+);/gm)].map(
      (match) => [match[1], match[2].trim()] as const,
    ),
  );
}

/**
 * A colour as the browser computes it on the root: a var() is followed to
 * the declaration that wins there. The formats the colour tokens use are hex
 * and rgb(), with or without an alpha; anything else (color-mix, oklch)
 * fails here by name rather than being guessed at, so a token rewritten in
 * another format has to bring this reader with it.
 */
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

const colour = (tokens: Tokens, name: string) =>
  parse(tokens, `var(--${name})`);

/** A translucent colour over an opaque one, as the browser blends them. */
function over(top: Colour, below: Rgb): Rgb {
  return top.rgb.map(
    (channel, index) => channel * top.alpha + below[index] * (1 - top.alpha),
  ) as Rgb;
}

function opaque(tokens: Tokens, name: string): Rgb {
  const value = colour(tokens, name);
  assert.equal(value.alpha, 1, `--${name} paints a surface, so it is opaque`);
  return value.rgb;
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
 * 3:1 and a little over. A browser blends to whole channel values, and the
 * QA's measures from screenshots came out up to 0.07 under the sum; a value
 * computed at exactly 3 would render under it.
 */
const NON_TEXT = 3;
const MARGIN = 0.1;
const NEEDED = NON_TEXT + MARGIN;

/** The theme's own surfaces. */
const BASES = [
  "console-black",
  "console-canvas",
  "console-panel",
  "console-raised",
  "console-inset",
  "console-hover",
  "overlay-panel",
];

/** The declaration of one property in the first rule with this selector. */
function ruleValue(css: string, selector: string, property: string) {
  const start = css.indexOf(`\n${selector} {`);
  assert.ok(start >= 0, `could not find ${selector}`);
  const rule = css.slice(start, css.indexOf("\n}", start));
  const value = new RegExp(`\\n\\s*${property}\\s*:\\s*([^;]+);`).exec(rule);
  assert.ok(value, `${selector} has no ${property}`);
  return value[1].trim();
}

type Surface = { name: string; rgb: Rgb };

/**
 * Every surface a field can sit on: the theme's own, the header bar (its
 * glass over whatever scrolls under it, so over each of them), and the
 * review's rating card (a gold wash over the panel), where the QA measured
 * the "Forma de avaliar" select at 2.87:1.
 */
async function surfaces(tokens: Tokens): Promise<Surface[]> {
  const layout = await readFile(
    path.join(ROOT, "src/styles/layout.css"),
    "utf8",
  );
  const header = parse(
    tokens,
    ruleValue(layout, ".content-header", "background"),
  );
  const composer = await readFile(
    path.join(ROOT, "src/features/reviews/styles/composer.css"),
    "utf8",
  );
  const ratingCard = parse(
    tokens,
    ruleValue(composer, ".review-score-stage", "background"),
  );
  return [
    ...BASES.map((name) => ({ name: `--${name}`, rgb: opaque(tokens, name) })),
    ...BASES.map((name) => ({
      name: `the header bar over --${name}`,
      rgb: over(header, opaque(tokens, name)),
    })),
    {
      name: "the rating card",
      rgb: over(ratingCard, opaque(tokens, "console-panel")),
    },
  ];
}

/**
 * The fills under a field's outline, and where each one is found. The
 * shared fill goes everywhere; the two light ones are a few fields' own and
 * are held to the surfaces those fields sit on (a white field on the page's
 * grey would need an outline darker than the rest of the site's). A fill the
 * scan below finds and this table does not know fails that test, so a new
 * one comes here with its surfaces.
 */
const FILLS: {
  fill: string | null;
  on?: string[];
  themes?: string[];
}[] = [
  // The switch's track off, a disabled field or checkbox, the settings,
  // console, portal and sign-in fields, and nearly every sheet.
  { fill: "console-inset" },
  // The shared field and select trigger (`fieldClass`,
  // `selectTriggerClass`), the checkbox and the code cells: the inset in the
  // dark themes, white in light, where the grey well read as disabled.
  // Anywhere a field goes, so light's outline is set for white over its
  // darkest surfaces.
  { fill: "field-fill" },
  // The age gate's date and a member's handle. Darker than the shared fill
  // in every theme, so in the dark ones it is the floor.
  { fill: "console-black" },
  // The console's filter selects, the reviews filter, a journey's name.
  { fill: "console-raised" },
  // A field with no fill of its own shows the surface through it.
  { fill: null },
  // The folder names in the lists' folder dialog: on the inset row being
  // renamed, and in the dialog's footer.
  {
    fill: "console-panel",
    on: ["--console-inset", "--console-panel", "--overlay-panel"],
  },
  // The light theme's white fields (the catalog search, its sort menu, the
  // page-jump box under a paginated list), on the search card and on the
  // page's canvas. The dark themes keep the inset there, and draw
  // --control-focus only under a focused field's accent.
  {
    fill: "control-focus",
    on: ["--console-panel", "--console-canvas"],
    themes: ["light"],
  },
];

async function themes() {
  const css = await readProjectCss(path.join(ROOT, "src/styles/globals.css"));
  // The dark colours are the root's (and a dark-toned part's); every other
  // theme sets what it changes on top of them, the way the cascade does on
  // <html>. A light-toned part takes the light rule, a dark-toned part
  // inside a light page the dark one, so the four cover the tones too.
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

type Pair = { fill: string; surface: string; ratio: number };

/** An outline token as it renders over every fill, on every surface it meets. */
async function rendered(theme: string, tokens: Tokens, name: string) {
  const line = colour(tokens, name);
  const pairs: Pair[] = [];
  for (const surface of await surfaces(tokens))
    for (const { fill, on, themes: only } of FILLS) {
      if (only && !only.includes(theme)) continue;
      if (on && !on.includes(surface.name)) continue;
      const inside = fill ? opaque(tokens, fill) : surface.rgb;
      pairs.push({
        fill: fill ? `--${fill}` : "no fill",
        surface: surface.name,
        ratio: contrast(over(line, inside), surface.rgb),
      });
    }
  return pairs;
}

test("a field's outline holds 3:1 over its fill, on every surface, in every theme", async () => {
  const failures: string[] = [];
  for (const theme of await themes())
    for (const { fill, surface, ratio } of await rendered(
      theme.name,
      theme.tokens,
      "field-border",
    ))
      if (ratio < NEEDED)
        failures.push(
          `${theme.name}: --field-border over ${fill} on ${surface} is ${ratio.toFixed(2)}:1, needs ${NEEDED}:1`,
        );
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

test("hovering a field makes its outline stronger, never fainter", async () => {
  // Fields used to hover to --shell-line-strong, which was their resting
  // colour too; next to the 3:1 outline it would have faded on hover.
  const failures: string[] = [];
  for (const theme of await themes()) {
    const rest = await rendered(theme.name, theme.tokens, "field-border");
    (await rendered(theme.name, theme.tokens, "field-border-hover")).forEach(
      ({ fill, surface, ratio }, index) => {
        if (ratio <= rest[index].ratio || ratio < NEEDED)
          failures.push(
            `${theme.name}: hover over ${fill} on ${surface} is ${ratio.toFixed(2)}:1, rest ${rest[index].ratio.toFixed(2)}:1`,
          );
      },
    );
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

test("a refused field is no fainter than one at rest", async () => {
  // An error draws the danger colour. A translucent red (58%) was fainter
  // than the new outline, so a refused field looked weaker than an idle
  // one; it is solid now, and opaque, so its fill does not change it.
  const failures: string[] = [];
  for (const theme of await themes()) {
    const danger = colour(theme.tokens, "danger-text");
    const below = new Map(
      (await surfaces(theme.tokens)).map((surface) => [
        surface.name,
        surface.rgb,
      ]),
    );
    for (const rest of await rendered(
      theme.name,
      theme.tokens,
      "field-border",
    )) {
      const surface = below.get(rest.surface)!;
      const ratio = contrast(over(danger, surface), surface);
      if (ratio < rest.ratio)
        failures.push(
          `${theme.name}: --danger-text is ${ratio.toFixed(2)}:1 on ${rest.surface}, rest over ${rest.fill} ${rest.ratio.toFixed(2)}:1`,
        );
    }
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

/**
 * The token a theme's focus rings are drawn in: the shared ring's in
 * base.css (`:focus-visible`), or the one a theme's own rule there recolours
 * them to. Gray's accent is 2.2 to 3:1 on its lighter surfaces, so gray
 * draws its rings in the bright step and keeps the accent for fills.
 */
async function ringToken() {
  const base = await read("src/styles/base.css");
  const shared =
    /\n\s*:focus-visible \{\s*outline: 2px solid var\(--([\w-]+)\);/.exec(
      base,
    )?.[1];
  assert.ok(shared, "the shared focus ring is gone from base.css");
  const themed = new Map(
    [
      ...base.matchAll(
        /:root\[data-theme="(\w+)"\][^{}]*\{\s*outline-color: var\(--([\w-]+)\) !important;/g,
      ),
    ].map((match) => [match[1], match[2]] as const),
  );
  return (theme: string) => themed.get(theme) ?? shared;
}

test("every focus ring holds 3:1 on every surface, in every theme", async () => {
  // A focused field draws the accent around it: its ring, and its edge
  // (fields use both --brand-blurple and its bright step). In the dark
  // themes the accent is no lighter than the 3:1 outline, so the edge alone
  // no longer says "focused"; the ring does (the tests below), and has to
  // be seen on the surface it is drawn on. The bright step is a ring's
  // colour in every theme (most rings name it); the accent is the shared
  // ring's and `outline-brand`'s, except where a theme draws them in
  // another (gray, the test after this one).
  const ring = await ringToken();
  const failures: string[] = [];
  for (const theme of await themes()) {
    const states = new Set(["brand-blurple-bright", ring(theme.name)]);
    for (const state of states)
      for (const surface of await surfaces(theme.tokens)) {
        const ratio = contrast(
          over(colour(theme.tokens, state), surface.rgb),
          surface.rgb,
        );
        if (ratio < NON_TEXT)
          failures.push(
            `${theme.name}: --${state} is ${ratio.toFixed(2)}:1 on ${surface.name}`,
          );
      }
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

/** Every source file under src with this extension. */
async function sources(extension: RegExp) {
  const entries = await readdir(path.join(ROOT, "src"), { recursive: true });
  return entries
    .filter((entry) => extension.test(entry))
    .map((entry) => path.join("src", entry).replaceAll("\\", "/"));
}

const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

type Rule = { selectors: string[]; body: string };

/** The rules of a stylesheet, comments out, nested blocks flattened. */
function rules(css: string): Rule[] {
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selectors: match[1]
      .split(",")
      .map((selector) => selector.trim().replace(/\s+/g, " "))
      .filter(Boolean),
    body: match[2],
  }));
}

/**
 * Each place a class string draws the field outline: a constant up to its
 * semicolon, or a className attribute up to its closing quote or brace.
 */
function fieldExpressions(source: string) {
  const found = new Set<string>();
  for (const match of source.matchAll(/\bborder-field\b/g)) {
    const before = source.slice(0, match.index);
    const start = Math.max(
      before.lastIndexOf("className="),
      before.lastIndexOf("const "),
    );
    if (start < 0) continue;
    let end: number;
    if (source.startsWith('className="', start))
      end = source.indexOf('"', start + 11) + 1;
    else if (source.startsWith("className={", start)) {
      let depth = 0;
      end = start + 10;
      do {
        if (source[end] === "{") depth++;
        else if (source[end] === "}") depth--;
        end++;
      } while (depth > 0 && end < source.length);
    } else end = source.indexOf(";", start);
    found.add(source.slice(start, end));
  }
  return [...found];
}

/** The utilities of a class string, each split into its variants. */
function utilities(expression: string) {
  return [...expression.matchAll(/[^\s"'`(),{}]+/g)]
    .map((match) => match[0])
    .filter((token) => /^[\w[\]:&-]+(?:\/[\w.]+)?$/.test(token))
    .map((token) => {
      const parts = token.split(/:(?![^[]*\])/);
      return { token, variants: parts.slice(0, -1), utility: parts.at(-1)! };
    });
}

test("every fill under a field's outline is one the contrast is computed over", async () => {
  // The legacy sheets set a field's fill as a background on the same
  // selector (a theme's own rule included); the utilities as a bg-* class
  // with no variant, beside the outline.
  const theme = await readFile(
    path.join(ROOT, "src/styles/tokens.css"),
    "utf8",
  );
  const known = new Set(FILLS.map(({ fill }) => fill ?? "transparent"));
  const failures: string[] = [];
  for (const file of await sources(/\.css$/)) {
    if (file.endsWith("styles/tokens.css")) continue;
    const sheet = rules(await read(file));
    for (const rule of sheet.filter(({ body }) =>
      body.includes("var(--field-border)"),
    ))
      for (const selector of rule.selectors) {
        const backgrounds = sheet
          .filter(({ selectors }) =>
            selectors.some(
              (other) =>
                other === selector ||
                (other.endsWith(` ${selector}`) && !/:/.test(selector)),
            ),
          )
          .flatMap(({ body }) => [
            ...body.matchAll(/\bbackground(?:-color)?\s*:\s*([^;]+);/g),
          ])
          .map((match) => match[1].trim());
        for (const value of backgrounds) {
          const token = /^var\(--([\w-]+)\)$/.exec(value)?.[1];
          if (!token || !known.has(token))
            failures.push(`${file}: ${selector} is filled with ${value}`);
        }
      }
  }
  for (const file of await sources(/\.tsx?$/)) {
    for (const expression of fieldExpressions(await read(file)))
      for (const { variants, utility } of utilities(expression)) {
        // bg-size-*, bg-[gradient] and the like are not a fill colour; a
        // colour utility is one the theme declares (bg-inset/50 included).
        const name = /^bg-([a-z-]+)(\/\d+)?$/.exec(utility);
        if (variants.length || !name || name[1] === "transparent") continue;
        const declared = new RegExp(
          `--color-${name[1]}:\\s*var\\(--([\\w-]+)\\)`,
        ).exec(theme);
        if (!declared) continue;
        if (name[2] || !known.has(declared[1]))
          failures.push(`${file}: a field is filled with ${utility}`);
      }
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

test("the shared fields draw the field outline, not the quieter edge", async () => {
  // The primitives and class constants most fields come from. A field that
  // goes back to `border-control` is 1.3:1 again, and one that hovers to
  // `border-line-strong` fades on hover.
  const constant = (source: string, name: string) => {
    const start = source.search(new RegExp(`const ${name}\\b`));
    assert.ok(start >= 0, `${name} is gone`);
    return source.slice(start, source.indexOf(";", start));
  };
  const fields: [string, string][] = [
    // The shared field and select trigger (`fieldClass`,
    // `selectTriggerClass`), which the areas' own fields move onto.
    ["src/components/ui/field.ts", "fieldVariants"],
    ["src/components/ui/field.ts", "selectTriggerVariants"],
    ["src/components/ui/otp-input.tsx", "cellClass"],
    ["src/features/developers/components/portal/portal-ui.ts", "portalInput"],
    [
      "src/features/moderation/components/console-classes.ts",
      "consoleFieldClass",
    ],
    ["src/features/profile/studio/studio-ui.ts", "inputClass"],
    [
      "src/features/settings/components/settings-parts.tsx",
      "settingsInputClass",
    ],
    // The sign-in pages' fields (login, username, birth date, new password),
    // calls into `fieldClass`. The username's "@" and the birth date's
    // calendar sit over the field, which draws its own ring, where the
    // `.username-input` and `.birth-date-input` frames drew one around it.
    ["src/features/auth/components/auth-ui.ts", "authFieldClass"],
    ["src/features/auth/components/auth-ui.ts", "authAffixedFieldClass"],
    ["src/features/auth/components/mfa-challenge.tsx", "recoveryFieldClass"],
    ["src/features/arcade/components/store/directory.tsx", "searchFieldClass"],
  ];
  for (const [file, name] of fields) {
    const classes = constant(await read(file), name);
    // A call into the shared field takes its outline from `fieldVariants`
    // above; what it adds is held to the same edge as the rest.
    if (!/=\s*fieldClass\(/.test(classes))
      assert.match(classes, /\bborder-field\b/, `${name} in ${file}`);
    assert.doesNotMatch(classes, /\bborder-control\b/, `${name} in ${file}`);
    assert.doesNotMatch(
      classes,
      /hover:(not-disabled:)?border-line-strong/,
      `${name} in ${file} hovers to a fainter edge`,
    );
  }

  // The checkbox and the switch's track, utilities in their components since
  // the unlayered sheet they came from went: at rest the field outline,
  // hovering stronger (`choice-controls.test.mts` holds their other states).
  // The empty checkbox is filled as a field is, white in light beside the
  // white text fields (2026-10-18: the well there read as disabled), and
  // takes the well back when it is disabled; the switch's track off keeps
  // the well in every theme, the grey an off switch has everywhere.
  const fills = {
    checkboxClass: /[\s"]bg-\(--field-fill\)[\s"]/,
    switchClass: /[\s"]bg-inset[\s"]/,
  } as const;
  for (const [file, name] of [
    ["src/components/ui/checkbox.tsx", "checkboxClass"],
    ["src/components/ui/switch.tsx", "switchClass"],
  ] as const) {
    const classes = constant(await read(file), name);
    assert.match(classes, /[\s"]border-field[\s"]/, `${name} in ${file}`);
    assert.match(classes, fills[name], `${name} in ${file}`);
    assert.match(classes, /\bhover:[\w:-]*:border-field-hover\b/, name);
    assert.doesNotMatch(classes, /\bborder-control\b/, `${name} in ${file}`);
  }
  assert.match(
    constant(await read("src/components/ui/checkbox.tsx"), "checkboxClass"),
    /[\s"]data-disabled:not-data-checked:bg-inset[\s"]/,
    "a disabled empty checkbox takes the well back",
  );
});

test("light's choice cards are drawn by their edge, at the field's 3:1", async () => {
  // Settings' choice cards (`settingsChoiceClass`) are filled as a field is.
  // In the dark themes that fill is darker than the card around them and the
  // quiet card edge is enough; in light it is the card's own white, where the
  // card edge is 1.2:1, so the box has only its edge to show it, at rest and
  // hovered.
  // The appearance tab's tiles are choice cards too: they stayed the grey
  // well in light after the rows went white (2026-10-18), so the two tabs
  // disagreed, and then stayed raised in the dark themes beside the rows'
  // sunken well. They are filled as the rows are, with the rows' edges and
  // corner. `--choice-tile-fill` stays for the library's view switch, a
  // segment raised out of its track, and is held to the same edges below.
  const cards = [
    {
      file: "src/features/settings/components/settings-card.tsx",
      name: "settingsChoiceClass",
      fill: "field-fill",
    },
    {
      file: "src/features/settings/components/appearance-settings.tsx",
      name: "optionBoxClass",
      fill: "field-fill",
    },
  ];
  for (const { file, name, fill } of cards) {
    const source = await read(file);
    const start = source.search(new RegExp(`const ${name}\\b`));
    assert.ok(start >= 0, `${name} is gone`);
    const classes = source.slice(start, source.indexOf(";", start));
    for (const utility of [
      `bg-(--${fill})`,
      "rounded-9",
      "border-(--choice-border)",
      "group-hover:border-(--choice-border-hover)",
      "group-data-checked:border-(--choice-border-checked)",
    ])
      assert.ok(classes.includes(utility), `${name} lost ${utility}`);
  }

  const light = (await themes()).find(({ name }) => name === "light")!;
  const card = opaque(light.tokens, "console-panel");
  for (const fillName of ["field-fill", "choice-tile-fill"]) {
    const fill = opaque(light.tokens, fillName);
    for (const edge of ["choice-border", "choice-border-hover"]) {
      const ratio = contrast(over(colour(light.tokens, edge), fill), card);
      assert.ok(
        ratio >= NEEDED,
        `light: --${edge} over --${fillName} is ${ratio.toFixed(2)}:1 on the card, needs ${NEEDED}:1`,
      );
    }
  }
});

test("the chosen choice card carries the strongest edge in its row, in every theme", async () => {
  // In light the chosen card's edge was the accent at 45% over its wash,
  // #aab1f8, under the unchosen cards' field outline (#797b7f): the options
  // not picked read as the marked ones. The chosen edge, over the wash on
  // the card's fill, has to stand out from the card more than the resting
  // edge over the bare fill does.
  const failures: string[] = [];
  for (const theme of await themes()) {
    const card = opaque(theme.tokens, "console-panel");
    for (const fillName of ["field-fill", "choice-tile-fill"]) {
      const fill = opaque(theme.tokens, fillName);
      const rest = contrast(
        over(colour(theme.tokens, "choice-border"), fill),
        card,
      );
      const washed = over(colour(theme.tokens, "brand-blurple-wash"), fill);
      const chosen = contrast(
        over(colour(theme.tokens, "choice-border-checked"), washed),
        card,
      );
      if (chosen <= rest)
        failures.push(
          `${theme.name}: over --${fillName} the chosen edge is ${chosen.toFixed(2)}:1 on the card, the resting one ${rest.toFixed(2)}:1`,
        );
    }
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

/*
 * Focus. The accent edge a focused field took was 3.7 to 4.6:1 against the
 * old outline and is 1.3 to 1.8:1 against the 3:1 one, and in the dark
 * themes a hovered field's edge is lighter than the accent: a field that
 * showed focus only by its edge's colour stopped showing it. The cue became
 * the site's 2px ring, 2px outside the field; beside the accent border it
 * read as a second outline around the field (2026-10-25, "essa outline
 * triste"). A text field's focus is now one edge, twice as thick as at
 * rest: the accent border and a 1px outline just inside it
 * (`-outline-offset-2`), with no ring outside. What is drawn with the field
 * outline but pressed rather than typed into (a checkbox, a switch, a
 * select's trigger, a drop zone, a share answer: `cursor-pointer`) is a
 * button, and keeps a 2px ring of its own.
 */

// A rich text editor's frame is a field whose input is its editable text:
// it takes the edge when that text has focus (`has-[[contenteditable]:focus]`),
// not when a button in its bar does, which rings itself.
const FOCUS =
  /^(?:focus|focus-visible|focus-within|has-\[(?:\[contenteditable\])?:focus(?:-visible)?\])$/;

test("a text field that has focus draws one accent edge, and a control on the field outline its ring", async () => {
  const failures: string[] = [];
  for (const file of await sources(/\.tsx?$/))
    for (const expression of fieldExpressions(await read(file))) {
      const all = utilities(expression);
      const onFocus = (utility: string) =>
        all.some(
          ({ variants, utility: one }) =>
            variants.some((variant) => FOCUS.test(variant)) && one === utility,
        );
      const what = `${file}: ${expression.slice(0, 70)}...`;
      if (/\bcursor-pointer\b/.test(expression)) {
        if (!onFocus("outline-2"))
          failures.push(`${what} is pressed and has no 2px ring on focus`);
        continue;
      }
      // The edge: the accent border, and the 1px outline inside it.
      for (const utility of [
        "border-brand-bright",
        "outline-solid",
        "outline-1",
        "-outline-offset-2",
        "outline-brand-bright",
      ])
        if (!onFocus(utility))
          failures.push(`${what} has no ${utility} on focus`);
      for (const ring of ["outline-2", "outline-offset-2", "outline-offset-1"])
        if (onFocus(ring))
          failures.push(`${what} draws a ring outside it (${ring})`);

      // Tailwind writes hover before focus, so `focus:` wins over a plain
      // `hover:` and loses to anything that adds a condition to it
      // (`hover:not-disabled:`), and `focus-within:` comes before `hover:`
      // and loses to it outright. A hover edge that would draw over the
      // focus edge stands down while the field has focus instead.
      const focusEdge = all.find(
        ({ variants, utility }) =>
          variants.some((variant) => FOCUS.test(variant)) &&
          /^border-/.test(utility),
      );
      if (!focusEdge) continue;
      for (const hover of all.filter(
        ({ variants, utility }) =>
          variants[0] === "hover" && /^border-/.test(utility),
      )) {
        const standsDown = hover.variants.some((variant) =>
          /^not-focus(?:-within)?$/.test(variant),
        );
        const outranked =
          focusEdge.variants[0] === "focus" && hover.variants.length === 1;
        if (!standsDown && !outranked)
          failures.push(
            `${file}: ${hover.token} draws over ${focusEdge.token} on a focused field`,
          );
      }
    }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

test("a stylesheet that recolours a focused field's edge draws it as the one accent edge", async () => {
  const failures: string[] = [];
  for (const file of await sources(/\.css$/)) {
    if (file.endsWith("styles/tokens.css")) continue;
    const sheet = rules(await read(file));
    const fields = sheet
      .filter(({ body }) => body.includes("var(--field-border)"))
      .flatMap(({ selectors }) => selectors);
    for (const rule of sheet) {
      const focused = rule.selectors.filter((selector) =>
        fields.some((field) =>
          new RegExp(
            `^${field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:(?:focus|focus-within|focus-visible|has\\()`,
          ).test(selector),
        ),
      );
      if (!focused.length || !/\bborder-color\s*:/.test(rule.body)) continue;
      // The bright step on the border and a 1px outline just inside it, as
      // the utilities draw it; never the 2px ring outside the field.
      if (
        !/\bborder-color\s*:\s*var\(--brand-blurple-bright\)/.test(rule.body) ||
        !/\boutline\s*:\s*1px solid var\(--brand-blurple-bright\)/.test(
          rule.body,
        ) ||
        !/\boutline-offset\s*:\s*-2px/.test(rule.body)
      )
        failures.push(
          `${file}: ${focused.join(", ")} is not the field's focus edge`,
        );
    }
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

test("a text field keeps its ring after a click", async () => {
  // base.css hides the focus ring while the last input was a pointer: a
  // ring around a button just clicked, or around a link a dialog handed
  // focus back to, reads as a glitch. A text field is different: the
  // browser always counts its focus as visible, because it is where the
  // typing goes, and its ring is the only clear sign of it. Hidden after a
  // click, a field (a code cell the cursor moved to, a portal input) said
  // it had focus by its edge's colour alone.
  const base = await read("src/styles/base.css");
  const start = base.indexOf(':root[data-input="pointer"]');
  assert.ok(start >= 0, "the pointer rule is gone");
  const rule = base.slice(start, base.indexOf("}", start));
  assert.match(rule, /outline: none !important/);
  const exempt = /:focus-visible:not\(([\s\S]*)\)\s*\{/.exec(rule)?.[1] ?? "";
  assert.match(exempt, /\btextarea\b/, "a textarea loses its ring on click");
  assert.match(exempt, /\binput\b/, "a text input loses its ring on click");
  for (const kind of ["checkbox", "radio", "range"])
    assert.match(
      exempt,
      new RegExp(`\\[type="${kind}"\\]`),
      `a ${kind} is not a text field`,
    );
});

/** A colour a ring may take in place of the accent: the accent itself. */
const ACCENT_RING =
  /^(?:var\(--(?:brand-blurple|brand-blurple-bright|control-hover-border)\)|rgb\(121 131 245 \/ \d+%\))$/;

test("gray draws every accent ring in the bright step, and no other ring", async () => {
  // The rings name the accent in three ways: the shared ring above, the
  // `outline-brand` utility, and var(--brand-blurple) in the legacy sheets,
  // unlayered and more specific. Gray recolours them in one rule, from the
  // base layer with !important, which outranks the utilities and the
  // unlayered sheets (important declarations run the layers backwards).
  const base = await read("src/styles/base.css");
  const start = base.indexOf(':root[data-theme="gray"]');
  assert.ok(start >= 0, "gray's ring rule is gone");
  assert.ok(
    start > base.indexOf("@layer base {") &&
      base.lastIndexOf("@layer", start) === base.indexOf("@layer base {"),
    "gray's ring rule left the base layer",
  );
  const rule = base.slice(start, base.indexOf("}", start));
  assert.match(
    rule,
    /\{\s*outline-color: var\(--brand-blurple-bright\) !important;\s*$/,
  );
  const parts = /:is\(([\s\S]*?)\):not\(([\s\S]*)\)\s*\{/.exec(rule);
  assert.ok(parts, "the rule is no longer :is(...):not(...)");
  const list = (text: string) =>
    text
      .split(/,(?![^(]*\))/)
      .map((one) => one.trim().replace(/\s+/g, " "))
      .filter(Boolean);
  const [reach, spared] = [list(parts[1]), list(parts[2])];

  // A focused element, and a frame that rings the field inside it: the
  // field's parent (the legacy search boxes' label), the form around the
  // label that holds it (the `.search-field-hit` searches, the catalogue's
  // main search), or the frame carrying the ring utility.
  assert.ok(reach.includes(":focus-visible"), reach.join(" | "));
  const FIELD = String.raw`:is\(input, textarea, select, \[role="combobox"\]\):focus-visible`;
  assert.ok(
    reach.some((one) => new RegExp(`^:has\\(> ${FIELD}\\)$`).test(one)),
    reach.join(" | "),
  );
  assert.ok(
    reach.some((one) =>
      new RegExp(`^:has\\( ?> label > ${FIELD} ?\\)$`).test(one),
    ),
    reach.join(" | "),
  );
  const failures: string[] = [];

  // The legacy sheets' frames that draw the accent ring around a field,
  // each checked against its markup for the branch that reaches it: the
  // field's parent, or the parent of the label that holds it. A frame added
  // later fails here until someone checks it the same way; the catalogue's
  // main search was missed by a rule that named `.search-field-hit` alone.
  const LEGACY_FRAMES: Record<string, "parent" | "label"> = {
    ".anonymous-age-form label > span:focus-within": "parent",
    ".awards-search:focus-within": "parent",
    ".catalog-search-main-form:has(input:focus-visible)": "label",
    ".library-copies-search:has(input:focus-visible)": "parent",
    // Only the series workspace's search wears it now, the input directly
    // inside the form.
    ".library-search:focus-within": "parent",
    ".game-list-picker-search:focus-within": "parent",
    ".list-add-game > label:focus-within": "parent",
    ".list-collab-search:focus-within": "parent",
    ".profile-connections-search:focus-within": "label",
    ".catalog-search-field:focus-within": "parent",
    ".tierlist-pool-search:focus-within": "parent",
  };
  for (const file of await sources(/\.css$/)) {
    if (/styles\/(?:tokens|base)\.css$/.test(file)) continue;
    for (const { selectors, body } of rules(await read(file))) {
      const colour = /\boutline(?:-color)?\s*:\s*(?:\d+px\s+solid\s+)?([^;]+);/
        .exec(body)?.[1]
        ?.trim()
        .replace(/\s*!important$/, "");
      if (colour !== "var(--brand-blurple)") continue;
      for (const selector of selectors)
        if (/:focus-within|:has\(/.test(selector) && !LEGACY_FRAMES[selector])
          failures.push(
            `${file}: ${selector} rings a frame in the accent and is not checked against gray's rule`,
          );
    }
  }
  for (const file of await sources(/\.tsx?$/))
    for (const { token, variants, utility } of utilities(await read(file))) {
      if (utility !== "outline-brand") continue;
      const frame = variants.find((variant) =>
        /^(?:focus-within|has-\[:focus(?:-visible)?\])$/.test(variant),
      );
      if (!frame) continue;
      const covered = reach.some((one) => {
        const named = /^\[class\*="([^"]+)"\]/.exec(one)?.[1];
        return named !== undefined && token.includes(named);
      });
      if (!covered) failures.push(`${file}: ${token} is not recoloured`);
    }

  // A ring in another colour keeps it: every one the stylesheets and the
  // markup draw is spared by name.
  for (const file of await sources(/\.css$/)) {
    if (/styles\/(?:tokens|base)\.css$/.test(file)) continue;
    for (const { selectors, body } of rules(await read(file))) {
      const colour = /\boutline(?:-color)?\s*:\s*(?:\d+px\s+solid\s+)?([^;]+);/
        .exec(body)?.[1]
        ?.trim()
        .replace(/\s*!important$/, "");
      if (!colour || /^(?:none|0)$/.test(colour) || ACCENT_RING.test(colour))
        continue;
      for (const selector of selectors) {
        if (!/:focus|\[aria-invalid/.test(selector)) continue;
        const element = selector.replace(/:focus(?:-visible|-within)?$/, "");
        if (!spared.includes(element))
          failures.push(
            `${file}: ${selector} draws ${colour} and is not spared`,
          );
      }
    }
  }
  for (const file of await sources(/\.tsx?$/))
    for (const { token, variants, utility } of utilities(await read(file))) {
      const colour = /^outline-([a-z]+(?:-[a-z]+)*)(?:\/\d+)?$/.exec(
        utility,
      )?.[1];
      if (
        !colour ||
        /^(?:solid|dashed|dotted|double|none|hidden|brand|brand-bright)$/.test(
          colour,
        ) ||
        colour.startsWith("offset")
      )
        continue;
      if (
        !variants.some(
          (variant) => FOCUS.test(variant) || variant === "aria-invalid",
        )
      )
        continue;
      if (!spared.includes(`[class*="outline-${colour}"]`))
        failures.push(`${file}: ${token} is not spared`);
    }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

test("the rich text fields' frames take the one focus edge while their text has focus", async () => {
  // The Markdown editor turned its own outline off, and its frame drew
  // nothing in its place: a focused editor looked like an idle one. The
  // long editor's frame takes a field's focus, the accent border and the
  // 1px outline just inside it, after a click as after Tab, read from the
  // editable itself so the tabs and the bar's buttons inside it do not
  // mark it too. The compact field's frame takes the same edge from the
  // text inside it, never from its emoji or help buttons, which sit
  // outside its element. Neither draws the old 2px ring outside the field
  // (2026-10-25).
  const { compactFrameClass, fullFrameClass } =
    await import("@/components/shared/rich-text/editor-classes.ts");
  const frames: [string, string, string][] = [
    ["long", fullFrameClass, "has-[[contenteditable]:focus]"],
    ["compact", compactFrameClass, "has-[:focus-visible]"],
  ];
  for (const [name, frame, variant] of frames) {
    const classes = frame.split(/\s+/);
    for (const utility of [
      "border-brand-bright",
      "outline-solid",
      "outline-1",
      "-outline-offset-2",
      "outline-brand-bright",
    ])
      assert.ok(
        classes.includes(`${variant}:${utility}`),
        `the ${name} frame lost ${utility} while the text has focus`,
      );
    for (const ring of ["outline-2", "outline-offset-2"])
      assert.ok(
        !classes.includes(`${variant}:${ring}`),
        `the ${name} frame draws a ring outside it (${ring})`,
      );
  }
  assert.ok(
    !fullFrameClass
      .split(/\s+/)
      .some((utility) => utility.includes("focus-within")),
    "a focused toolbar button would mark the whole editor",
  );
});

test("the maths agrees with the reference values", () => {
  // Guards the guard, as the text contrast test does.
  assert.equal(contrast([255, 255, 255], [0, 0, 0]).toFixed(0), "21");
  assert.equal(
    contrast([0x77, 0x77, 0x77], [255, 255, 255]).toFixed(2),
    "4.48",
  );
  // The QA's own measure of the old outline on the dark panel.
  const panel: Rgb = [0x17, 0x15, 0x1b];
  const old = over({ rgb: [255, 255, 255], alpha: 0.11 }, panel);
  assert.equal(contrast(old, panel).toFixed(2), "1.36");
  // And of the first 3:1 outline (37%) on the dark header search: the
  // screenshot's line was rgb(101 100 102) over the inset, on rgb(28 26 32).
  const line = over({ rgb: [255, 255, 255], alpha: 0.37 }, [12, 11, 14]);
  assert.deepEqual(
    line.map((channel) => Math.round(channel)),
    [102, 101, 103],
  );
  assert.ok(contrast([101, 100, 102], [28, 26, 32]) < NON_TEXT);
});

test("a focus ring's width always comes with its style, so outline-none cannot hide it", async () => {
  // Tailwind v4: `outline-none` sets --tw-outline-style: none, and
  // `outline-2` draws with var(--tw-outline-style). A field carrying both
  // drew no ring at all until each ring width named its style; a text
  // field's 1px edge (`outline-1`) and a frame's are held to the same.
  const root = path.join(process.cwd(), "src");
  const files: string[] = [];
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
    }
  };
  await walk(root);
  const missing: string[] = [];
  for (const file of files) {
    const lines = (await readFile(file, "utf8")).split(/\r?\n/);
    lines.forEach((line, index) => {
      for (const prefix of [
        "focus-visible",
        "focus-within",
        "has-[:focus-visible]",
        "has-[[contenteditable]:focus]",
      ]) {
        const width = new RegExp(
          String.raw`(?<![\w:\]\[-])${prefix.replace(/[[\]]/g, "\\$&")}:outline-[12](?![\w-])`,
        );
        if (width.test(line) && !line.includes(`${prefix}:outline-solid`))
          missing.push(`${path.relative(root, file)}:${index + 1}`);
      }
    });
  }
  assert.deepEqual(missing, []);
});
