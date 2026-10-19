import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { CATALOG_FILTERS } from "@/features/catalog/catalog-filter-definitions";
import {
  catalogToolbarClasses,
  catalogToolbarFrameClass,
} from "@/features/catalog/catalog-toolbar-classes";
import { readProjectCss } from "../../../helpers/project-css";

/**
 * The search page's toolbar and filter drawer, moved onto utilities and the
 * shared primitives, held there.
 *
 * Once a control wears utilities, an unlayered rule left behind for its old
 * class beats every one of them, so the old rules have to be gone too; and
 * every scope of the search draws "Filtros" and the order from the same
 * components, so the tabs do not look like different pages.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const COMPONENTS = "src/features/catalog/components";

test("the filters open in a drawer on the shared veil: a sheet on a phone, a panel down the right edge from 621px", async () => {
  const controls = await read(`${COMPONENTS}/catalog-filter-controls.tsx`);
  // The shared veil, whose root takes the drawer's surface beside it from
  // 621px (`"drawer"`): in the veil's grey the scrollbar's strip read as a
  // gap between the drawer and the window's edge.
  assert.match(
    controls,
    /className=\{dialogBackdropClass\(undefined, "drawer"\)\}/,
  );
  // The phone's sheet, from the bottom edge, above the home indicator.
  assert.match(controls, /"fixed inset-x-0 bottom-0 z-\(--layer-dialog\)/);
  assert.match(controls, /pb-\[max\(12px,env\(safe-area-inset-bottom\)\)\]/);
  // From sm: the window's height, against its right edge, not centred.
  assert.match(
    controls,
    /"sm:top-0 sm:left-auto sm:max-h-none sm:w-\[min\(440px,calc\(100vw-48px\)\)\]/,
  );
  assert.doesNotMatch(controls, /sm:top-1\/2|sm:-translate-y-1\/2/);
  assert.match(controls, /dialogActionClass\(\{\s*tone: "primary"/);
});

test("every scope draws the same Filtros button, order menu and drawer", async () => {
  for (const file of [
    "catalog-search-workspace.tsx",
    "entity-search-controls.tsx",
  ]) {
    const source = await read(`${COMPONENTS}/${file}`);
    for (const part of ["FiltersTrigger", "SortSelect", "FilterDrawerContent"])
      assert.match(source, new RegExp(`<${part}\\b`), `${file}: ${part}`);
    // The old classes, in a class string (the modules' own paths say
    // "catalog-filter-" too).
    assert.doesNotMatch(source, /["\s]catalog-(?:filter|sort)-/, file);
  }
});

test("the replaced catalogue rules are gone, and nothing else styles the new drawer", async () => {
  const catalog = await read("src/features/catalog/styles/catalog.css");
  const css =
    (await readProjectCss(path.join(ROOT, "src/styles/globals.css"))) + catalog;
  for (const selector of [
    ".catalog-filter-overlay",
    ".catalog-filter-dialog",
    ".catalog-filter-trigger",
    ".catalog-filter-group",
    ".catalog-filter-search",
    ".catalog-filter-options",
    ".catalog-choice-filter",
    ".catalog-segmented-filter",
    ".catalog-boolean-filters",
    ".catalog-range-filter",
    ".catalog-results-tools",
    ".catalog-context-chips",
  ])
    assert.ok(!catalog.includes(selector), `${selector} is still styled`);
  // The new pieces are found by data attributes, which no stylesheet names.
  for (const hook of [
    "data-catalog-filters",
    "data-quick-filters",
    "data-active-filters",
    "data-filter-list",
  ])
    assert.ok(!css.includes(hook), `${hook} is styled from a stylesheet`);
});

test("the catalogue's toolbar has the reference bar's toggles, Demos first, and the viewer's only when signed in", async () => {
  const workspace = await read(`${COMPONENTS}/catalog-search-workspace.tsx`);
  const order = [
    ...workspace.matchAll(/\{ quick: "(\w+)"(, viewer: true)? \}/g),
  ].map(([, quick, viewer]) => `${quick}${viewer ? "*" : ""}`);
  assert.deepEqual(order, [
    "demo",
    "released",
    "upcoming",
    "played*",
    "inLibrary*",
    "unplayed*",
  ]);
  assert.match(
    workspace,
    /QUICK\.filter\(\(chip\) => enabled \|\| !chip\.viewer\)/,
  );
  // Demos carries spawnd's mark and its count.
  assert.match(workspace, /<SpawndLogo compact/);
  assert.match(workspace, /demoCountSearch\(filters\)/);
  // The button counts what the drawer set; the toggles show their own state.
  assert.match(
    workspace,
    /activeFilterCount\(filters, \{ includeQuick: false \}\)/,
  );
});

test("an answer about the viewer's own games is never remembered by the page", async () => {
  const workspace = await read(`${COMPONENTS}/catalog-search-workspace.tsx`);
  assert.match(workspace, /const personal = usesViewerFilters\(filters\)/);
  // Both reads that can carry the viewer's filters: the results and the
  // Demos count.
  assert.equal(workspace.match(/remember: personal \? 0 : 60_000/g)?.length, 2);
});

test("rows that scroll sideways say so", async () => {
  const tabs = await read(
    "src/features/search/components/search-scope-tabs.tsx",
  );
  assert.match(tabs, /^"use client";/);
  assert.match(tabs, /useScrollFade<HTMLElement>/);
  const workspace = await read(`${COMPONENTS}/catalog-search-workspace.tsx`);
  assert.match(workspace, /useScrollFade<HTMLDivElement>/);
  const fade = await read("src/shared/hooks/use-scroll-fade.ts");
  assert.match(fade, /\[mask-image:linear-gradient\(to_right,/);
});

test("the six toggles keep a row of their own until the row fits them, and the skeleton breaks where the toolbar does", async () => {
  // Signed out, three toggles: one row from 621px, as before.
  const out = catalogToolbarClasses(false);
  assert.match(out.row, /(^| )sm:grid-cols-\[auto_minmax\(0,1fr\)_auto\]/);
  // Signed in, six: one row only once the results are wide enough. At 1440px
  // beside the rail they are 881px, and the row has to be on by then, or the
  // six went back to scrolling under a fade at the most common width.
  const signedIn = catalogToolbarClasses(true);
  const rem = signedIn.row.match(
    /@min-\[(\d+(?:\.\d+)?)rem\]\/toolbar:grid-cols-\[auto_minmax\(0,1fr\)_auto\]/,
  );
  assert.ok(rem, signedIn.row);
  assert.ok(Number(rem[1]) * 16 <= 881, `${rem[1]}rem is past 881px`);
  assert.doesNotMatch(signedIn.row, /(^| )sm:grid-cols/);
  for (const part of ["toggles", "sort"] as const)
    assert.match(signedIn[part], /@min-\[[\d.]+rem\]\/toolbar:col-start-/);
  assert.equal(catalogToolbarFrameClass, "@container/toolbar");

  const workspace = await read(`${COMPONENTS}/catalog-search-workspace.tsx`);
  const skeleton = await read("src/app/[lang]/(platform)/search/loading.tsx");
  for (const [file, source, viewer] of [
    ["workspace", workspace, /catalogToolbarClasses\(enabled\)/],
    ["skeleton", skeleton, /catalogToolbarClasses\(signedIn\)/],
  ] as const) {
    assert.match(source, viewer, file);
    assert.match(source, /catalogToolbarFrameClass/, file);
    for (const part of ["row", "toggles", "sort"])
      assert.match(source, new RegExp(`toolbar\\.${part}\\b`), file);
  }
  assert.match(skeleton, /useSignedInSkeleton\(\)/);
  // The toggles take the toolbar's own padding: 14px made the six 24px wider.
  const controls = await read(`${COMPONENTS}/catalog-filter-controls.tsx`);
  const chip = controls.slice(
    controls.indexOf("export const quickChipClass"),
    controls.indexOf("export function Count"),
  );
  assert.doesNotMatch(chip, /\bpx-/);
});

test("a link with toggles on opens with them in view", async () => {
  const workspace = await read(`${COMPONENTS}/catalog-search-workspace.tsx`);
  // Measured and scrolled before paint, like the scope tabs' current tab.
  assert.match(
    workspace,
    /useLayoutEffect\(\(\) => \{\s*const node = chipRow\.current;\s*const pressed = node\?\.querySelectorAll<HTMLElement>\(\s*'\[aria-pressed="true"\]',?\s*\);/,
  );
  assert.match(
    workspace,
    /node\.scrollTo\(\{ left: target, behavior: "instant" \}\);\s*\}, \[chipRow, demoCountLanded\]\);/,
  );
});

test("a list's checkboxes sit in the column of the drawer's single ones", async () => {
  const controls = await read(`${COMPONENTS}/catalog-filter-controls.tsx`);
  // A single checkbox: its row reaches 8px out and pads 8px back in.
  assert.match(
    controls,
    /<label className="-mx-2 flex min-h-10 [^"]*\bpx-2\b[^"]*">\s*<Checkbox/,
  );
  // A list's rows: the same 8px out (the list box) and 8px in (each row),
  // inside a body padded as the list's heading is.
  assert.match(controls, /"-mx-2 grid min-w-0 gap-0\.5 overscroll-y-contain/);
  const list = controls.slice(controls.indexOf("data-filter-options"));
  assert.match(
    list,
    /<label\s+key=\{`\$\{option\.id\}-\$\{option\.name\}`\}\s+className="flex min-h-9 [^"]*\bpx-2\b/,
  );
  assert.doesNotMatch(list.slice(0, list.indexOf("</label>")), /\bpx-1\.5\b/);
});

test("the drawer has every filter the definitions have", async () => {
  const fields = await read(`${COMPONENTS}/catalog-filter-fields.tsx`);
  const missing = CATALOG_FILTERS.map((definition) => definition.key).filter(
    (key) => !new RegExp(`"${key}"`).test(fields),
  );
  assert.deepEqual(missing, []);
});
