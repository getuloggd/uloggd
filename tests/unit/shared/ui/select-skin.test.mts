import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CommunityScopeSelect } from "@/components/shared/community-scope-select.tsx";
import { VisibilitySelect } from "@/components/shared/visibility-select.tsx";
import {
  selectIndicatorClass,
  selectItemClass,
  selectPopupClass,
} from "@/components/ui/select.tsx";
import { filesUnder, openingTags, squash } from "../../../helpers/jsx-source";

/**
 * Every select is one list, and its icons follow one rule (2026-10-21, the
 * owner: "ja vi select menus com cores diferentes em outros locais e
 * seguindo padroes diferentes, deveria ser tudo a mesma cor").
 *
 * Each caller drew its own list: the menu's white panel in the workspaces,
 * `composer.css`'s grey panel with a grey chosen row and a dark tick in the
 * forms (the review's "Como você quer avaliar?"), and a third from the
 * library's sheet. The skin is the primitive's now (`components/ui/select.tsx`)
 * and no caller paints over it. Some selects had icons and others not, and
 * the way to rate wore the same gauge on all five rows: a fixed set gives
 * each option its own mark, a list from data gives none, and no select
 * repeats one mark on every row.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const classes = (value: string) => value.split(/\s+/).filter(Boolean);
const has = (value: string, ...wanted: string[]) => {
  for (const one of wanted)
    assert.ok(
      classes(value).includes(one),
      `${one} is missing from "${value}"`,
    );
};

/** The value of a tag's attribute, an expression taken whole. */
function attribute(tag: string, name: string) {
  const at = tag.search(new RegExp(`\\b${name}=`));
  if (at < 0) return null;
  const rest = tag.slice(at + name.length + 1);
  if (!rest.startsWith("{")) return rest.slice(0, rest.indexOf('"', 1) + 1);
  let depth = 0;
  let end = 0;
  for (; end < rest.length; end += 1) {
    if (rest[end] === "{") depth += 1;
    else if (rest[end] === "}" && --depth === 0) break;
  }
  return rest.slice(0, end + 1);
}

const literals = (code: string) =>
  [...code.matchAll(/"([^"]*)"|`([^`]*)`/g)].flatMap((match) =>
    classes(match[1] ?? match[2]),
  );

/** A class without its variants and its important mark: what it sets. */
function utilityOf(name: string) {
  let depth = 0;
  let start = 0;
  for (let at = 0; at < name.length; at += 1) {
    if (name[at] === "[" || name[at] === "(") depth += 1;
    else if (name[at] === "]" || name[at] === ")") depth -= 1;
    else if (name[at] === ":" && depth === 0) start = at + 1;
  }
  return name.slice(start).replace(/^!|!$/g, "");
}

/**
 * What a caller may not set on a select's list or rows: the fill, the text's
 * colour and size, the edge, the corners, the shadow, the rows' height and
 * padding. A list's width and its cap are the caller's.
 */
const PAINT =
  /^(bg|text|border|shadow|rounded|font|outline|ring|opacity|leading|tracking)(-|$)|^(p|px|py|pl|pr|pt|pb)-|^(min-h|h)-/;

/** The legacy classes that drew a select's list or rows from a sheet. */
const LEGACY =
  /\.(?:editor-select-(?:menu|option)|library-sort-|review-mode-|review-platform-menu|review-journey-menu|awards-select-|catalog-sort-)/;

test("every select's list is the menu's panel and rows, the chosen row marked by the accent tick alone", async () => {
  // The menu's panel: the overlay colour (white in light), the control
  // edge, 10px corners and the menu's shadow, as wide as its trigger.
  has(
    selectPopupClass(),
    "bg-overlay",
    "border",
    "border-control",
    "rounded-10",
    "shadow-[0_16px_42px_var(--overlay-shadow)]",
    "min-w-(--anchor-width)",
    "max-h-[min(60dvh,360px)]",
  );
  // The menu's row, its icon at 14px; the chosen one reads in the full
  // colour, never filled.
  const row = selectItemClass();
  has(
    row,
    "min-h-9",
    "text-11",
    "font-medium",
    "text-dim",
    "data-highlighted:bg-hover",
    "data-selected:text-fg",
    "[&>svg]:size-3.5",
  );
  assert.ok(
    !classes(row).some((one) =>
      /^data-selected:(bg|border|shadow|outline|ring)/.test(one),
    ),
    "the chosen row is filled",
  );
  has(selectIndicatorClass(), "ml-auto", "text-brand-bright");
  // A caller's class sizes the list; the skin stays under it.
  has(
    selectPopupClass("w-(--anchor-width)"),
    "bg-overlay",
    "w-(--anchor-width)",
  );

  // And the primitive's parts wear them, whatever a caller passes.
  const source = await read("src/components/ui/select.tsx");
  const tag = (element: string) => {
    const [found] = openingTags(
      source,
      new RegExp(`<${element.replace(".", "\\.")}\\b`, "g"),
    );
    assert.ok(found, element);
    return squash(found.tag);
  };
  assert.ok(
    tag("BaseSelect.Popup").includes(
      "className={withPopupScroll(skin(selectPopupClass,className))}",
    ),
  );
  assert.ok(
    tag("BaseSelect.ItemIndicator").includes(
      "className={skin(selectIndicatorClass,className)}",
    ),
  );
  assert.ok(
    squash(source).includes("className:skin(selectItemClass,className)"),
  );
  // The tick is the site's check, not Base UI's emoji.
  assert.match(source, /\{children \?\? <Check size=\{14\} aria-hidden \/>\}/);
});

test("no caller paints over a select's list, in its classes or in a stylesheet", async () => {
  // The check catches what it is for, behind a variant too.
  for (const name of [
    "bg-raised",
    "data-highlighted:bg-raised",
    "text-12",
    "data-selected:text-brand",
    "rounded-8",
    "border-line",
    "shadow-none",
    "min-h-10.5",
    "px-3",
  ])
    assert.match(utilityOf(name), PAINT, name);
  for (const name of ["w-(--anchor-width)", "max-h-72", "min-w-48", "max-w-80"])
    assert.doesNotMatch(utilityOf(name), PAINT, name);

  const css = (
    await Promise.all(
      (await filesUnder("src", /\.css$/)).map((file) => read(file)),
    )
  )
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap(
    ([, list]) => list.split(",").map((one) => one.trim()),
  );
  // The sheets that drew the forms' grey list and the library's are gone.
  assert.deepEqual(
    selectors.filter((one) => LEGACY.test(one)),
    [],
    "a stylesheet draws a select's list",
  );

  const painted: string[] = [];
  let seen = 0;
  for (const file of await filesUnder("src", /\.tsx$/)) {
    if (file === "src/components/ui/select.tsx") continue;
    const source = await read(file);
    for (const { tag } of openingTags(
      source,
      /<Select\.(Content|Viewport|Item|Option|ItemIndicator)\b/g,
    )) {
      seen += 1;
      const value = attribute(tag, "className");
      if (!value) continue;
      // The skin again, from the menu: it is the primitive's to apply.
      if (/menu(?:Panel|Item)Class\(/.test(value))
        painted.push(`${file}: ${squash(value)}`);
      for (const name of literals(value)) {
        if (PAINT.test(utilityOf(name))) painted.push(`${file}: ${name}`);
        // A class of its own: no rule may name it, since an unlayered rule
        // beats the primitive's utilities.
        if (/^[a-z][a-z0-9-]*$/.test(name) && !PAINT.test(name)) {
          const own = new RegExp(`\\.${name}(?![\\w-])`);
          if (selectors.some((one) => own.test(one)))
            painted.push(`${file}: .${name} is drawn by a stylesheet`);
        }
      }
    }
  }
  assert.deepEqual(painted, [], `\n  ${painted.join("\n  ")}`);
  // The scan found the site's selects (over forty parts when written).
  assert.ok(seen > 40, `only ${seen} select parts found`);
});

test("a select is the primitive: no other popup list picks a value", async () => {
  const strays: string[] = [];
  // The lists that suggest as one types pick a result rather than set a
  // value, so they are not selects: the game search, the collaborator
  // invite list, the people an `@` offers and the emoji a `:` offers in the
  // rich text editors (their own listboxes) and Settings' search (Base UI's
  // Autocomplete, on the menu's panel).
  const suggestions = new Set([
    "src/components/shared/rich-text/emoji-suggestions.tsx",
    "src/components/shared/rich-text/mention-suggestions.tsx",
    "src/features/games/components/game-search.tsx",
    "src/features/lists/components/list-collaborators.tsx",
    "src/features/settings/components/settings-search.tsx",
  ]);
  for (const file of await filesUnder("src", /\.tsx$/)) {
    if (file === "src/components/ui/select.tsx") continue;
    const source = await read(file);
    if (/@base-ui\/react\/(select|combobox)/.test(source))
      strays.push(`${file}: takes Base UI's select or combobox directly`);
    if (/<select\b/.test(source)) strays.push(`${file}: a native <select>`);
    if (
      !suggestions.has(file) &&
      // The attribute, not a selector naming it (`[role="listbox"]`).
      /(?<![[\w])role="listbox"|@base-ui\/react\/autocomplete/.test(source)
    )
      strays.push(`${file}: a list of its own`);
  }
  assert.deepEqual(strays, [], `\n  ${strays.join("\n  ")}`);
});

test("every select's trigger is the shared field look, with its ring", async () => {
  // The review's way to rate had its own (a gold chevron, 11px), the
  // series' order a borderless one, the catalogue's a grey one: each is
  // the shared trigger now, at its row's size, and carries `data-ui` so the
  // legacy control rules leave it alone.
  const own: string[] = [];
  let seen = 0;
  for (const file of await filesUnder("src", /\.tsx$/)) {
    const source = await read(file);
    for (const { tag } of openingTags(source, /<Select\.Trigger\b/g)) {
      seen += 1;
      if (!/className=\{selectTriggerClass\(/.test(squash(tag)))
        own.push(`${file}: ${squash(tag).slice(0, 90)}`);
      else if (!/\bdata-ui\b/.test(tag)) own.push(`${file}: no data-ui`);
    }
  }
  assert.ok(seen > 15, `only ${seen} triggers found`);
  assert.deepEqual(own, [], `\n  ${own.join("\n  ")}`);
});

/** The names a file imports from lucide-react, under the names it uses. */
function lucideNames(source: string) {
  const names = new Set<string>();
  for (const [, list] of source.matchAll(
    /import\s*\{([^}]*)\}\s*from\s*"lucide-react"/g,
  ))
    for (const part of list.split(",")) {
      const one = part.trim();
      if (!one || one.startsWith("type ")) continue;
      names.add(
        one
          .split(/\s+as\s+/)
          .pop()!
          .trim(),
      );
    }
  return names;
}

/**
 * Source with its comments and the insides of its strings blanked, lengths
 * kept, so a bracket in prose ("(opcional)", a comment's aside) is not
 * counted as code. Single quotes are left alone: in JSX text they are
 * apostrophes.
 */
function codeOnly(source: string) {
  return source
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (found) =>
      found.replace(/[^\n]/g, " "),
    )
    .replace(
      /"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g,
      (found) =>
        found[0] + found.slice(1, -1).replace(/[^\n]/g, " ") + found.at(-1),
    );
}

/** Whether a position is inside the callback of a `.map(`. */
function insideMap(code: string, index: number) {
  search: for (const match of code.slice(0, index).matchAll(/\.map\(/g)) {
    let depth = 0;
    for (let at = match.index + 4; at < index; at += 1) {
      if (code[at] === "(") depth += 1;
      else if (code[at] === ")" && --depth === 0) continue search;
    }
    return true;
  }
  return false;
}

/**
 * The same mark on every row: an icon named outright (one lucide-react
 * imports) where the options are mapped, or the same one written on every
 * option of a list.
 */
function repeatedMarks(source: string) {
  const lucide = lucideNames(source);
  const code = codeOnly(source);
  const found: string[] = [];
  const marks = [
    /\bicon(?:=\{|:\s*)<([A-Z]\w*)\b/g,
    /\bicon:\s*([A-Z]\w*)\s*[,}\n]/g,
    /<Select\.(?:Item|Option)\b[^>]*>\s*<([A-Z]\w*)\b/g,
  ];
  // An `icon:` counts in an option, an object with a `value` (not a
  // fallback mark for a row of the log).
  const inOption = (index: number) => {
    let depth = 0;
    let start = index;
    for (; start > 0; start -= 1) {
      if (code[start] === "}") depth += 1;
      else if (code[start] === "{" && --depth < 0) break;
    }
    const end = code.indexOf("}", index);
    return /\bvalue\b/.test(code.slice(start, end));
  };
  for (const pattern of marks)
    for (const match of code.matchAll(pattern))
      if (
        lucide.has(match[1]) &&
        insideMap(code, match.index) &&
        (!match[0].startsWith("icon:") || inOption(match.index))
      )
        found.push(`${match[1]} on every row`);
  for (const match of source.matchAll(/\boptions=\{\[/g)) {
    let depth = 0;
    let end = match.index + "options={".length;
    for (; end < source.length; end += 1) {
      if (source[end] === "[") depth += 1;
      else if (source[end] === "]" && --depth === 0) break;
    }
    const list = source.slice(match.index, end);
    const named = [...list.matchAll(/\bicon(?::\s*<?|=\{<)([A-Z]\w*)\b/g)].map(
      ([, name]) => name,
    );
    if (named.length > 1 && new Set(named).size === 1)
      found.push(`${named[0]} on every option`);
  }
  return found;
}

/**
 * A written list of options where some carry an icon and others do not: the
 * owner's other complaint ("alguns usam icones e outros nao"), now inside a
 * single select.
 */
function partlyMarked(source: string) {
  const found: string[] = [];
  for (const match of source.matchAll(/\boptions=\{\[/g)) {
    let depth = 0;
    let end = match.index + "options={".length;
    for (; end < source.length; end += 1) {
      if (source[end] === "[") depth += 1;
      else if (source[end] === "]" && --depth === 0) break;
    }
    const list = source.slice(match.index, end);
    const options = [...list.matchAll(/\bvalue\s*:/g)].length;
    const icons = [...list.matchAll(/\bicon\s*(?::|=\{)/g)].length;
    if (icons > 0 && icons < options)
      found.push(`${icons} of ${options} options with an icon`);
  }
  return found;
}

test("a written list of options marks all of them or none", async () => {
  for (const bad of [
    "options={[{ value: 'a', icon: Star }, { value: 'b' }]}",
    "options={[{ value: 'a', label: 'A' }, { value: 'b', icon: <Hash /> }]}",
  ])
    assert.notDeepEqual(partlyMarked(bad), [], bad);
  for (const good of [
    "options={[{ value: 'a', icon: Star }, { value: 'b', icon: Hash }]}",
    "options={[{ value: 'a' }, { value: 'b' }]}",
  ])
    assert.deepEqual(partlyMarked(good), [], good);
  const partial: string[] = [];
  for (const file of await filesUnder("src", /\.tsx$/)) {
    const source = await read(file);
    for (const one of partlyMarked(source)) partial.push(`${file}: ${one}`);
  }
  assert.deepEqual(partial, [], `\n  ${partial.join("\n  ")}`);
});

test("a fixed set marks each option with its own icon, and no select repeats one on every row", async () => {
  // The check catches what it is for, and lets a mark that varies by row go.
  const lucide = 'import { CircleGauge, Gamepad2 } from "lucide-react";\n';
  for (const bad of [
    "{modes.map((mode) => (\n<Select.Item value={mode}>\n<CircleGauge size={14} />",
    "{platforms.map((one) => (\n<Select.Option value={one} label={one} icon={<Gamepad2 size={14} />} />",
    "...games.map((game) => ({ value: game.slug, icon: <Gamepad2 size={14} /> }))",
    "options={[{ value: 'a', icon: Gamepad2 }, { value: 'b', icon: Gamepad2 }]}",
  ])
    assert.notDeepEqual(repeatedMarks(lucide + bad), [], bad);
  for (const good of [
    "{modes.map((mode) => (\n<Select.Option value={mode.value} icon={<mode.icon size={14} />} />",
    "{modes.map((mode) => { const Mark = ICONS[mode]; return <Select.Option icon={<Mark size={14} />} /> })}",
    '<Select.Option value="none" label="Nenhuma" icon={<Gamepad2 size={14} />} />',
    "options={[{ value: 'a', icon: Gamepad2 }, { value: 'b', icon: CircleGauge }]}",
  ])
    assert.deepEqual(repeatedMarks(lucide + good), [], good);

  // Every file that builds a select's options.
  const repeated: string[] = [];
  let scanned = 0;
  for (const file of await filesUnder("src", /\.tsx$/)) {
    const source = await read(file);
    if (
      !/components\/ui\/select"|\b(?:FilterSelect|ConsoleSelect|PortalSelect|OptionSelect|AwardSelect|SortSelect)\b|\b(?:FilterOption|ConsoleOption|PortalOption)\b/.test(
        source,
      )
    )
      continue;
    scanned += 1;
    for (const one of repeatedMarks(source)) repeated.push(`${file}: ${one}`);
  }
  assert.ok(scanned > 20, `only ${scanned} files with selects found`);
  assert.deepEqual(repeated, [], `\n  ${repeated.join("\n  ")}`);

  // The way to rate: five marks, one for each.
  const review = await read(
    "src/features/reviews/components/review-studio-form.tsx",
  );
  const modes = review.slice(
    review.indexOf("const ratingModes"),
    review.indexOf("function RatingModeSelect"),
  );
  const icons = [...modes.matchAll(/\bicon: (\w+),/g)].map(([, name]) => name);
  assert.equal(icons.length, 5);
  assert.equal(new Set(icons).size, 5, icons.join(", "));

  // The chosen option's mark shows in the trigger, before its name.
  for (const markup of [
    renderToStaticMarkup(
      createElement(VisibilitySelect, {
        value: "PRIVATE",
        onChange: () => {},
        lang: "pt-BR",
      }),
    ),
    renderToStaticMarkup(
      createElement(CommunityScopeSelect, {
        value: "NOBODY",
        onChange: () => {},
        lang: "pt-BR",
      }),
    ),
  ])
    assert.match(markup, /<button[^>]*><svg[^>]*class="lucide[^"]*"/);
});
