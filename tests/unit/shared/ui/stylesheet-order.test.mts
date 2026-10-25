import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * profile.css is imported by the locale layout right after globals.css, but
 * the two reach the browser as two files, and the bundlers link them in
 * opposite orders: webpack put profile.css first, Turbopack puts it last
 * (found on 2026-10-17, comparing the two builds page by page). Between two
 * rules of the same specificity, one in each file, the winner is whichever
 * file is linked last, so it changed with the bundler. That is how the
 * comments under a list came out 20px lower and the level ring beside a
 * profile name smaller when the build moved to Turbopack.
 *
 * So the two files may not both style one element, at one specificity, with
 * one property: one rule has to go, or win on its own terms (a utility in
 * the markup, a more specific selector). Each fix kept what webpack showed,
 * the look the site had been reviewed in. The route stylesheets (awards,
 * catalog, developers, legal) are linked after both on every
 * bundler, so their ties always resolve the same way and are not checked here.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

type Rule = { selector: string; declarations: Map<string, string> };

/** Every unlayered style rule, one entry per selector of a list. */
function rules(css: string): Rule[] {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\r\n/g, "\n");
  const out: Rule[] = [];
  const stack: string[] = [];
  let start = 0;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") {
      stack.push(source.slice(start, index).trim());
      start = index + 1;
    } else if (char === "}") {
      const prelude = stack.pop() ?? "";
      const body = source.slice(start, index);
      start = index + 1;
      if (prelude.startsWith("@")) continue;
      // Layered rules lose to unlayered ones whatever the file order.
      if (stack.some((outer) => outer.startsWith("@layer"))) continue;
      if (stack.some((outer) => /^@(-webkit-)?keyframes/.test(outer))) continue;
      const declarations = new Map<string, string>();
      for (const part of body.split(";")) {
        const colon = part.indexOf(":");
        if (colon < 0) continue;
        declarations.set(
          part.slice(0, colon).trim().toLowerCase(),
          part
            .slice(colon + 1)
            .trim()
            .replace(/\s+/g, " "),
        );
      }
      for (const selector of splitList(prelude))
        out.push({ selector: normalize(selector), declarations });
    } else if (char === ";" && !stack.length) {
      // A top-level @import or @layer statement.
      start = index + 1;
    }
  }
  return out;
}

function splitList(list: string) {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of list) {
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    if (char === "," && depth === 0) {
      out.push(current);
      current = "";
    } else current += char;
  }
  out.push(current);
  return out.map((one) => one.trim()).filter(Boolean);
}

const normalize = (selector: string) =>
  selector
    .replace(/\s*([>+~])\s*/g, " $1 ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The shorthand a property belongs to, so `margin` and `margin-top` count as
 * the same property.
 */
function family(property: string) {
  if (/^(margin|padding|inset|scroll-margin|scroll-padding)\b/.test(property))
    return property.split("-")[0] === "scroll"
      ? property.split("-").slice(0, 2).join("-")
      : property.split("-")[0];
  if (/^(top|right|bottom|left)$/.test(property)) return "inset";
  if (/^border-.*radius$/.test(property)) return "border-radius";
  if (/^border\b/.test(property)) return "border";
  if (/^(font|line-height)\b/.test(property)) return "font";
  if (/^(row-gap|column-gap|gap)$/.test(property)) return "gap";
  for (const shorthand of [
    "background",
    "transition",
    "animation",
    "outline",
    "flex",
    "grid-template",
    "overflow",
    "text-decoration",
    "list-style",
  ])
    if (property === shorthand || property.startsWith(`${shorthand}-`))
      return shorthand;
  if (/^grid-(row|column|area)/.test(property)) return "grid-placement";
  if (/^place-|^(align|justify)-(items|content)$/.test(property))
    return property.replace(/^place-|^(align|justify)-/, "place-");
  return property;
}

/** Properties both rules set to something different. */
function ties(a: Rule, b: Rule) {
  const found: string[] = [];
  for (const [propA, valueA] of a.declarations) {
    if (propA.startsWith("--")) {
      const valueB = b.declarations.get(propA);
      if (valueB !== undefined && valueB !== valueA) found.push(propA);
      continue;
    }
    for (const [propB, valueB] of b.declarations) {
      if (family(propA) !== family(propB)) continue;
      if (propA === propB && valueA === valueB) continue;
      // Two different longhands of one shorthand (margin-top, margin-left)
      // never meet.
      if (propA !== propB && propA !== family(propA) && propB !== family(propB))
        continue;
      found.push(propA === propB ? propA : `${propA} / ${propB}`);
    }
  }
  return found;
}

const sheets = async () => ({
  globals: rules(
    await readProjectCss(path.join(ROOT, "src/styles/globals.css")),
  ),
  profile: rules(await read("src/features/profile/styles/profile.css")),
});

test("no selector is styled both by the global sheet and by profile.css", async () => {
  const { globals, profile } = await sheets();
  const bySelector = new Map<string, Rule[]>();
  for (const rule of globals) {
    const list = bySelector.get(rule.selector) ?? [];
    list.push(rule);
    bySelector.set(rule.selector, list);
  }
  const found: string[] = [];
  for (const rule of profile)
    for (const other of bySelector.get(rule.selector) ?? [])
      for (const property of ties(other, rule))
        found.push(`${rule.selector} { ${property} }`);
  assert.deepEqual([...new Set(found)], []);
});

/**
 * Different selectors that reach one element, one rule in each file at one
 * specificity. Each was a difference between the two builds: the comments in
 * the comparison's pictures, the level dialog's title once the dialog was
 * opened on the Turbopack build, the rest in states neither reached (a
 * pending request, the minerals dialog), found by reading the two files.
 * The level dialogs' pairs went with the dialogs' rules (2026-10-20): both
 * are on the dialog skin, and dialog-skin-adoption.test.mts keeps any rule
 * from naming their classes again. The minerals dialog's two pairs went with
 * its rules (2026-10-21): it is utilities, and the test after this one keeps
 * any rule from naming its classes again.
 */
const SAME_ELEMENT: Array<{ global: string; profile: string; why: string }> = [
  {
    global: ".content-comments",
    profile: ".profile-comments",
    why: "content-comments.tsx puts both classes on its section",
  },
  {
    global: ".profile-follow-control button[data-requested]",
    profile: ".profile-follow-control button:not([data-following])",
    why: "a pending request is not following either",
  },
];

test("selectors that reach one element do not tie across the two files", async () => {
  const { globals, profile } = await sheets();
  const found: string[] = [];
  for (const pair of SAME_ELEMENT) {
    const left = globals.filter((rule) => rule.selector === pair.global);
    const right = profile.filter((rule) => rule.selector === pair.profile);
    for (const a of left)
      for (const b of right)
        for (const property of ties(a, b))
          found.push(
            `${pair.global} / ${pair.profile}: ${property} (${pair.why})`,
          );
  }
  assert.deepEqual([...new Set(found)], []);
});

test("the minerals dialog is drawn by its markup, not by either file", async () => {
  // Its note field and its sent state tied `.social-editor-form`'s rules in
  // globals with `.send-minerals-*` in profile.css. The dialog's body is
  // utilities since 2026-10-21 (`send-minerals.tsx`), so no rule in either
  // file may name it again and bring the tie back.
  const { globals, profile } = await sheets();
  assert.deepEqual(
    [...globals, ...profile]
      .map((rule) => rule.selector)
      .filter((selector) =>
        /\.(send-minerals|mineral-wallet)\b/.test(selector),
      ),
    [],
  );
  const dialog = await read("src/features/wallet/components/send-minerals.tsx");
  // `send-minerals-dialog` stays on the popup as the specs' hook.
  assert.doesNotMatch(
    dialog,
    /className=["{][^>]*(social-editor-form|send-minerals-(?!dialog))/,
  );
});

test("the space above each comment section is a utility on the section", async () => {
  const profileComments = await read(
    "src/features/comments/components/profile-comments.tsx",
  );
  const contentComments = await read(
    "src/features/comments/components/content-comments.tsx",
  );
  // 56px above the profile's wall, 44px on a phone and in a narrow block.
  assert.match(
    profileComments,
    /className=\{cn\(\s*"profile-comments",\s*commentSectionClass,\s*"mt-14 max-sm:mt-11 @max-\[30rem\]\/block:mt-11 /,
  );
  // 36px above the comments under a list, review, entry or screenshot, at
  // every width; the awards page passes its own 28px, which `cn` puts in
  // its place (no unlayered rule in awards.css any more).
  assert.match(
    contentComments,
    /className=\{cn\(\s*"profile-comments content-comments",\s*commentSectionClass,\s*"mt-9",\s*className,\s*\)\}/,
  );
  const awards = await read("src/features/awards/components/award-detail.tsx");
  assert.match(awards, /<ContentComments[\s\S]*?className="mt-7"/);
  // An unlayered margin on either class would beat those utilities.
  const { globals, profile } = await sheets();
  const margins = [...globals, ...profile].filter(
    (rule) =>
      /^\.(profile|content)-comments$/.test(rule.selector) &&
      [...rule.declarations.keys()].some((property) =>
        property.startsWith("margin"),
      ),
  );
  assert.deepEqual(
    margins.map((rule) => rule.selector),
    [],
  );
});

test("the verified mark beside a profile name is not resized on a phone", async () => {
  // The row's 1.75rem (identity.css) sizes the mark in em; a phone size for
  // the row in profile.css tied with it (see the first test).
  const { profile } = await sheets();
  assert.equal(
    profile.filter(
      (rule) =>
        rule.selector === ".profile-verified-title" &&
        rule.declarations.has("font-size"),
    ).length,
    0,
  );
});
