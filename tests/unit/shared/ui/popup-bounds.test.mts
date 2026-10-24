import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  popupPositionerClass,
  popupScrollClass,
  withPopupScroll,
} from "@/components/ui/popup-bounds.ts";
import { filesUnder, openingTags, squash } from "../../../helpers/jsx-source";

/**
 * A popup list stays inside the window and scrolls what does not fit.
 *
 * The report dialog's ten reasons and the copy dialog's seventeen stores ran
 * past the bottom of the window, "Outro" and the last stores out of reach
 * (2026-10-20). Base UI measures the room between a trigger and the window's
 * edge and sets it on the positioner as `--available-height`; nothing read
 * it. The select, the menu and the popover now bound their positioner to it
 * and let the popup scroll, so a new one is bounded without asking, and a
 * caller's class cannot take the scroll away.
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

/**
 * Every class a tag's `className` names: its own strings, and those of a
 * constant of the same file it names (`className={PANEL}`,
 * `menuPanelClass(PANEL)`).
 */
function classNamesOf(tag: string, source: string) {
  const value = attribute(tag, "className");
  if (!value) return [];
  const named = [...value.matchAll(/\b([A-Za-z_]\w*)\b/g)].flatMap(
    ([, name]) => {
      const declared = new RegExp(
        `(?:const|let)\\s+${name}\\s*=([\\s\\S]*?);\\s*\\n`,
      ).exec(source);
      return declared ? literals(declared[1]) : [];
    },
  );
  return [...literals(value), ...named];
}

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

// What would take the scroll away from a popup: hide or spill its overflow,
// lift its cap, or hold it taller than the room (`min-h-0` lets it shrink;
// an unlayered `min-height` beats that utility).
const unscrolled =
  /^(overflow|overflow-y)-(hidden|visible|clip)$|^max-h-none$|^h-auto$|^min-h-(?!0$)/;
const unscrolling =
  /(^|[;\s])(overflow|overflow-y)\s*:\s*(hidden|visible|clip)|max-height\s*:\s*none|min-height\s*:(?!\s*0(px)?\s*(;|$))|(^|[;\s])height\s*:(?!\s*auto)/;

test("the positioner is never taller than the room Base UI measured, and the popup scrolls inside it", () => {
  has(popupPositionerClass(), "flex", "flex-col", "max-h-(--available-height)");
  has(
    popupScrollClass(),
    "min-h-0",
    "overflow-y-auto",
    "overflow-x-hidden",
    "overscroll-contain",
    "scroll-py-1.25",
    // The webkit bar without arrow buttons; the standard thin bar only
    // where there is no webkit bar, since setting it turns the webkit one
    // off (the arrows came back on Windows).
    "[&::-webkit-scrollbar]:w-2",
    "[&::-webkit-scrollbar-button]:hidden",
    "[&::-webkit-scrollbar-thumb]:bg-(--shell-line-strong)",
    "supports-[not_selector(::-webkit-scrollbar)]:[scrollbar-width:thin]",
    "supports-[not_selector(::-webkit-scrollbar)]:[scrollbar-color:var(--shell-line-strong)_transparent]",
  );
  // The positioner keeps its own hook beside the bounds.
  has(popupPositionerClass("ui-select-positioner"), "ui-select-positioner");
  // A caller's own cap still applies under the room, after the scroll's.
  has(popupScrollClass("max-h-[min(60dvh,360px)]"), "max-h-[min(60dvh,360px)]");
  has(withPopupScroll("editor-select-menu") as string, "overflow-y-auto");
  const byState = withPopupScroll<{ open: boolean }>((state) =>
    state.open ? "is-open" : undefined,
  ) as (state: { open: boolean }) => string;
  has(byState({ open: true }), "is-open", "overflow-y-auto");
});

test("the select, the menu and the popover all draw through them", async () => {
  // Read as the code says it, however it is wrapped.
  const tag = async (file: string, element: string) => {
    const name = new RegExp(`<${element.replace(".", "\\.")}\\b`, "g");
    const [found] = openingTags(await read(file), name);
    assert.ok(found, `${element} in ${file}`);
    return squash(found.tag);
  };
  const select = "src/components/ui/select.tsx";
  const positioner = await tag(select, "BaseSelect.Positioner");
  assert.ok(
    positioner.includes(
      'className={popupPositionerClass("ui-select-positioner")}',
    ),
  );
  // Beside the trigger unless a caller names the other mode: Base UI's
  // default laid the list over the trigger for a mouse and beside it for a
  // finger. And 12px clear of the window's edge, as most callers asked.
  assert.ok(
    positioner.includes('alignItemWithTrigger={position==="item-aligned"}'),
  );
  // The scroll over the list's skin and the caller's classes
  // (`select-skin.test.mts` holds the skin).
  assert.ok(
    (await tag(select, "BaseSelect.Popup")).includes(
      "className={withPopupScroll(skin(selectPopupClass,className))}",
    ),
  );
  const selectSource = squash(await read(select));
  assert.ok(selectSource.includes('position="popper"'));
  assert.ok(selectSource.includes("collisionPadding=12,"));

  const menu = "src/components/ui/dropdown-menu.tsx";
  assert.ok(
    (await tag(menu, "BaseMenu.Positioner")).includes(
      'className={popupPositionerClass("z-(--layer-popover)")}',
    ),
  );
  assert.ok(
    (await tag(menu, "BaseMenu.Popup")).includes(
      "menuPanelClass(popupScrollClass(extra))",
    ),
  );

  const popover = "src/components/ui/popover.tsx";
  assert.ok(
    (await tag(popover, "BasePopover.Positioner")).includes(
      'className={popupPositionerClass("ui-popover-positioner")}',
    ),
  );
  assert.ok(
    (await tag(popover, "BasePopover.Popup")).includes(
      "className={withPopupScroll(className)}",
    ),
  );
});

test("no caller takes the scroll away, in its classes or in a stylesheet", async () => {
  // The check catches what it is for, behind a variant or an important mark
  // too, and in a stylesheet.
  for (const name of [
    "overflow-hidden",
    "sm:overflow-hidden",
    "data-open:overflow-visible",
    "data-[side=none]:overflow-y-clip",
    "overflow-hidden!",
    "!overflow-hidden",
    "max-h-none",
    "min-h-40",
  ])
    assert.match(utilityOf(name), unscrolled, name);
  for (const name of ["min-h-0", "overflow-y-auto", "max-h-72", "w-60"])
    assert.doesNotMatch(utilityOf(name), unscrolled, name);
  for (const body of [
    "overflow: hidden;",
    "padding: 5px; overflow-y: visible;",
    "max-height: none;",
    "min-height: 120px;",
    "height: 300px;",
  ])
    assert.match(body, unscrolling, body);
  for (const body of [
    "max-height: var(--available-height); overflow-y: auto;",
    "min-height: 0;",
    "height: auto;",
    "padding: 5px; text-overflow: ellipsis;",
  ])
    assert.doesNotMatch(body, unscrolling, body);
  assert.deepEqual(
    classNamesOf(
      "<Select.Content className={menuPanelClass(PANEL)}>",
      'const PANEL = cn(\n  "w-60 sm:overflow-hidden",\n);\n',
    ),
    ["w-60", "sm:overflow-hidden"],
  );

  const css = (
    await Promise.all(
      (await filesUnder("src", /\.css$/)).map((file) => read(file)),
    )
  )
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
    ([, selectors, body]) => ({ selectors, body }),
  );
  let seen = 0;
  for (const file of await filesUnder("src", /\.tsx$/)) {
    const source = await read(file);
    for (const { tag } of openingTags(
      source,
      /<(Select|DropdownMenu|Popover)\.(Content|SubContent)\b/g,
    )) {
      seen += 1;
      for (const name of classNamesOf(tag, source)) {
        assert.doesNotMatch(utilityOf(name), unscrolled, `${file}: ${name}`);
        // A legacy class on the popup: no rule on it may undo the scroll,
        // since an unlayered rule beats the primitive's utilities.
        if (!/^[a-z][a-z0-9-]*$/.test(name)) continue;
        const own = new RegExp(`\\.${name}(?![\\w-])[^\\s>+~]*$`);
        for (const { selectors, body } of rules)
          if (selectors.split(",").some((one) => own.test(one.trim())))
            assert.doesNotMatch(body, unscrolling, `${file}: .${name}`);
      }
    }
  }
  // The scan found the site's popups (over fifty when written).
  assert.ok(seen > 40, `only ${seen} popups found`);
});

test("the popups built from Base UI's own parts stay inside the window too", async () => {
  // Everything else goes through components/ui; these two take Base UI's
  // parts directly, and a new one has to be bounded and named here.
  const direct = new Set<string>();
  for (const file of await filesUnder("src", /\.tsx$/)) {
    if (file.startsWith("src/components/ui/")) continue;
    const source = await read(file);
    if (/@base-ui\/react/.test(source) && /\.Positioner\b/.test(source))
      direct.add(file);
  }
  assert.deepEqual([...direct].sort(), [
    "src/features/context-menu/components/site-context-menu.tsx",
    "src/features/settings/components/settings-search.tsx",
  ]);

  // The list, less the panel's padding and border around it.
  const [list] = openingTags(
    await read("src/features/settings/components/settings-search.tsx"),
    /<Autocomplete\.List\b/g,
  );
  assert.ok(list);
  has(
    literals(attribute(list.tag, "className") ?? "").join(" "),
    "max-h-[min(22rem,calc(var(--available-height)-12px))]",
    "overflow-y-auto",
  );
  const menu = (
    await read("src/features/search/styles/global-search.css")
  ).match(/\.site-context-menu \{([^}]*)\}/);
  assert.ok(menu);
  assert.match(menu[1], /max-height: var\(--available-height\);/);
  assert.match(menu[1], /overflow-y: auto;/);
});
