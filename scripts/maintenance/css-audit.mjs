#!/usr/bin/env node
/**
 * How much of the interface is styled by stylesheets and how much by Tailwind
 * utilities in the markup, and which stylesheet rules no longer match anything.
 *
 *   node scripts/maintenance/css-audit.mjs            summary
 *   node scripts/maintenance/css-audit.mjs --files    per stylesheet
 *   node scripts/maintenance/css-audit.mjs --dead     classes no source names
 *   node scripts/maintenance/css-audit.mjs --json     everything, for diffing
 *   node scripts/maintenance/css-audit.mjs --for src/components/layout
 *       every class the components there use, with each stylesheet rule
 *       (file:line) that styles it: the map to read before migrating them
 *
 * Methodology, so the numbers can be compared over time:
 * - CSS: every .css file under src/, its bytes, rules (selector blocks),
 *   @media blocks and !important declarations. Tokens, reset and base are
 *   counted apart as foundation.
 * - Markup: every className / class token in .ts/.tsx under src/. A token is a
 *   Tailwind utility when it has a variant prefix (md:, hover:) or matches a
 *   Tailwind utility shape (flex, gap-3, px-[..], text-sm, ...); otherwise it
 *   is a semantic class that some stylesheet has to style.
 * - Dead: a class selector in a stylesheet whose name appears nowhere in the
 *   TS/TSX/MDX sources as a whole word. Classes built by concatenation are
 *   checked by prefix before being reported, and the report is a list to read,
 *   never something deleted automatically.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("../../", import.meta.url).pathname.replace(
  /^\/(\w:)/,
  "$1",
);
const src = join(root, "src");
const FOUNDATION = new Set([
  "src/styles/tokens.css",
  "src/styles/reset.css",
  "src/styles/base.css",
]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

const files = walk(src);
const cssFiles = files.filter((file) => file.endsWith(".css"));
const codeFiles = files.filter((file) => /\.(tsx?|mdx?)$/.test(file));
const code = codeFiles.map((file) => readFileSync(file, "utf8")).join("\n");
const contentDir = join(root, "content");
const docs = walk(contentDir)
  .filter((file) => /\.mdx?$/.test(file))
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");
const haystack = `${code}\n${docs}`;

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

const perFile = cssFiles.map((file) => {
  const css = stripComments(readFileSync(file, "utf8"));
  const bytes = statSync(file).size;
  const rules = (css.match(/\{/g) ?? []).length;
  const media = (css.match(/@media\b/g) ?? []).length;
  const important = (css.match(/!important/g) ?? []).length;
  const classes = new Set(
    [...css.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)]
      .map((match) => match[1])
      .filter((name) => !/^\d/.test(name)),
  );
  return {
    file: relative(root, file).replaceAll("\\", "/"),
    bytes,
    rules,
    media,
    important,
    classes: [...classes],
  };
});

const known = new Set(perFile.flatMap((entry) => entry.classes));
const words = new Set(haystack.match(/[A-Za-z_][\w-]*/g) ?? []);
// Classes written as `${prefix}-${value}` are only findable by their prefix.
const prefixes = [...haystack.matchAll(/["'`]([a-z][\w-]*-)\$\{/g)].map(
  (match) => match[1],
);
const dead = [...known]
  .filter((name) => !words.has(name))
  .filter((name) => !prefixes.some((prefix) => name.startsWith(prefix)))
  .sort();

// className tokens.
const classStrings = [
  ...code.matchAll(/class(?:Name)?=\{?\s*["'`]([^"'`]*)["'`]/g),
  ...code.matchAll(/cn\(([^)]*)\)/g),
  ...code.matchAll(/cva\(\s*["'`]([^"'`]*)["'`]/g),
].map((match) => match[1]);
const UTILITY =
  /^(?:-?(?:[a-z]+:)*!?-?)(?:flex|grid|block|inline|inline-flex|inline-block|hidden|contents|table|relative|absolute|fixed|sticky|static|isolate|sr-only|not-sr-only|truncate|italic|underline|uppercase|lowercase|capitalize|shrink(?:-0)?|grow(?:-0)?|(?:items|justify|content|self|place|gap|gap-x|gap-y|space-x|space-y|p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|w|h|min-w|min-h|max-w|max-h|size|inset|inset-x|inset-y|top|right|bottom|left|z|order|col|col-span|row|row-span|grid-cols|grid-rows|flex|basis|text|font|leading|tracking|line-clamp|bg|from|via|to|border|border-[trblxy]|rounded|rounded-[trbl]{1,2}|outline|ring|ring-offset|shadow|opacity|overflow|overflow-[xy]|object|aspect|cursor|pointer-events|select|transition|duration|ease|delay|animate|scale|rotate|translate-[xy]|fill|stroke|decoration|underline-offset|whitespace|break|align|list|appearance|scroll|snap|touch|will-change|backdrop|blur|divide|divide-[xy]|accent|caret|mix-blend|sr|field-sizing)(?:-[\w./%[\]()#:,'-]+)?)$/;
let utilityTokens = 0;
let semanticTokens = 0;
for (const string of classStrings)
  for (const token of string.split(/\s+/).filter(Boolean)) {
    if (token.includes("${")) continue;
    if (UTILITY.test(token) || /^[a-z-]+:/.test(token)) utilityTokens += 1;
    else semanticTokens += 1;
  }

const foundation = perFile.filter((entry) => FOUNDATION.has(entry.file));
const feature = perFile.filter((entry) => !FOUNDATION.has(entry.file));
const sum = (list, key) => list.reduce((total, entry) => total + entry[key], 0);
const summary = {
  cssFiles: perFile.length,
  cssBytes: sum(perFile, "bytes"),
  foundationBytes: sum(foundation, "bytes"),
  featureCssBytes: sum(feature, "bytes"),
  rules: sum(perFile, "rules"),
  mediaQueries: sum(perFile, "media"),
  important: sum(perFile, "important"),
  classSelectors: known.size,
  deadClassSelectors: dead.length,
  classTokensInMarkup: utilityTokens + semanticTokens,
  utilityTokens,
  semanticTokens,
  utilityShare: +(
    utilityTokens / Math.max(1, utilityTokens + semanticTokens)
  ).toFixed(3),
};

const argv = process.argv.slice(2);
const args = new Set(argv);
const forIndex = argv.indexOf("--for");
if (forIndex >= 0) {
  const target = join(root, argv[forIndex + 1]);
  const targetFiles = (
    statSync(target).isDirectory() ? walk(target) : [target]
  ).filter((file) => /\.(tsx?)$/.test(file));
  const used = new Map();
  const short = (file) => relative(root, file).replaceAll("\\", "/");
  for (const file of targetFiles) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/["'`]([^"'`\n]*)["'`]/g))
      for (const token of match[1].split(/\s+/))
        if (known.has(token))
          used.set(token, [...(used.get(token) ?? []), short(file)]);
  }
  for (const [name, users] of [...used].sort()) {
    const pattern = new RegExp(`\\.${name}(?![\\w-])`);
    const where = [];
    for (const file of cssFiles)
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, index) => {
          if (pattern.test(line)) where.push(`${short(file)}:${index + 1}`);
        });
    console.log(
      `${name}  (${[...new Set(users)].join(", ")})\n    ${where.join("\n    ") || "(no rule)"}`,
    );
  }
  process.exit(0);
}
if (args.has("--json")) {
  console.log(JSON.stringify({ summary, files: perFile, dead }, null, 2));
} else {
  console.log(summary);
  if (args.has("--files"))
    for (const entry of [...perFile].sort((a, b) => b.bytes - a.bytes))
      console.log(
        `${String(Math.round(entry.bytes / 1024)).padStart(4)} KB  ${String(entry.rules).padStart(4)} rules  ${String(entry.media).padStart(3)} @media  ${String(entry.important).padStart(3)} !imp  ${entry.file}`,
      );
  if (args.has("--dead")) for (const name of dead) console.log(name);
}
