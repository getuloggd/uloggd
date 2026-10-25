#!/usr/bin/env node
/**
 * The rich text editors' load budget (docs/architecture/rich-text.md,
 * section 8): no route loads TipTap, ProseMirror, lowlight, highlight.js or
 * emoji-mart before an editor is asked for. They arrive in lazy chunks only
 * (`next/dynamic`, `import()`), so a route's First Load JS must hold none of
 * them, a route with a field included. The Markdown codec is not looked for:
 * every editor writes the text as typed, so no client chunk holds it, and a
 * fingerprint found nowhere in the build would fail the check (below).
 *
 *   node scripts/maintenance/check-editor-first-load.mjs [--json]
 *
 * Reads the last build (`.next`, after `npm run build`):
 *
 * - each route's First Load JS is Next's own list, from the build's
 *   `.next/diagnostics/route-bundle-stats.json` (the root main files plus
 *   every segment's entry chunks, what Next prints as First Load JS);
 * - a production chunk names its modules by number, not path, so each
 *   library is found by a string only its code holds (an error message or
 *   a class name), and every such string must be found in some chunk of
 *   the build, the lazy ones, or the check proves nothing and fails.
 *
 * Exits 1 when a route's first load holds one of them, or when a
 * fingerprint is found nowhere in the build.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const ROOT = process.cwd();
const DIST = path.join(ROOT, ".next");
const STATS = path.join(DIST, "diagnostics", "route-bundle-stats.json");
const CHUNKS = path.join(DIST, "static", "chunks");

/** A string each library's own code holds, and nothing else of ours. */
export const FINGERPRINTS = {
  "@tiptap/core": ["data-tiptap-style"],
  "@tiptap/react": ["useTiptap must be used within a <Tiptap> provider"],
  "prosemirror-view": ["ProseMirror-hideselection"],
  "prosemirror-model": ["multiple versions of prosemirror-model were loaded"],
  "prosemirror-state": ["Applying a mismatched transaction"],
  "prosemirror-transform": ["Structure replace would overwrite content"],
  lowlight: ["Could not highlight with"],
  "highlight.js": ["did you forget to load/include a language module"],
  "emoji-mart": ["em-emoji-picker"],
};

/** The libraries a chunk's text holds. */
export function librariesIn(text) {
  return Object.entries(FINGERPRINTS)
    .filter(([, marks]) => marks.some((mark) => text.includes(mark)))
    .map(([name]) => name);
}

function chunkFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return chunkFiles(file);
    return entry.name.endsWith(".js") ? [file] : [];
  });
}

function main() {
  if (!existsSync(STATS)) {
    console.error(
      `No ${path.relative(ROOT, STATS)}: run \`npm run build\` first.`,
    );
    process.exit(2);
  }
  const rows = JSON.parse(readFileSync(STATS, "utf8"));
  const text = new Map();
  const read = (file) => {
    if (!text.has(file)) text.set(file, readFileSync(file, "utf8"));
    return text.get(file);
  };

  // Where each library is in the build at all: the positive control.
  const where = new Map(Object.keys(FINGERPRINTS).map((name) => [name, []]));
  for (const file of chunkFiles(CHUNKS))
    for (const name of librariesIn(read(file)))
      where.get(name).push(path.relative(DIST, file).split(path.sep).join("/"));

  const routes = rows.map((row) => {
    const files = row.firstLoadChunkPaths.map((chunk) =>
      path.resolve(ROOT, chunk),
    );
    const found = new Set();
    let gzip = 0;
    for (const file of files) {
      if (!existsSync(file)) continue;
      const body = read(file);
      gzip += gzipSync(body).length;
      for (const name of librariesIn(body)) found.add(name);
    }
    return {
      route: row.route,
      chunks: files.length,
      bytes: row.firstLoadUncompressedJsBytes,
      gzip,
      found: [...found],
    };
  });

  const unproven = [...where].filter(([, files]) => !files.length);
  const offenders = routes.filter((route) => route.found.length);
  const report = {
    routes: routes.length,
    offenders,
    unproven: unproven.map(([name]) => name),
    libraries: Object.fromEntries(
      [...where].map(([name, files]) => [name, files]),
    ),
    largest: [...routes].sort((a, b) => b.bytes - a.bytes).slice(0, 5),
    smallest: [...routes].sort((a, b) => a.bytes - b.bytes).slice(0, 3),
    all: routes,
  };

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
    console.log(`Routes read: ${routes.length}`);
    for (const [name, files] of where)
      console.log(
        `  ${name}: ${files.length ? `in ${files.length} chunk(s), e.g. ${files[0]}` : "NOT FOUND in the build"}`,
      );
    console.log("Largest first loads:");
    for (const route of report.largest)
      console.log(
        `  ${route.route}: ${kb(route.bytes)} (${kb(route.gzip)} gzip), ${route.chunks} chunks`,
      );
    for (const route of routes.filter((row) => row.route.includes("harness")))
      console.log(
        `The editors' harness ${route.route}: ${kb(route.bytes)} (${kb(route.gzip)} gzip), editor code in first load: ${route.found.join(", ") || "none"}`,
      );
    console.log(
      offenders.length
        ? `FAIL: ${offenders.map((route) => `${route.route} (${route.found.join(", ")})`).join("; ")}`
        : `OK: no route's first load holds editor code.`,
    );
  }
  if (unproven.length) {
    console.error(
      `A fingerprint was found nowhere in the build, so its absence proves nothing: ${unproven.map(([name]) => name).join(", ")}`,
    );
    process.exit(1);
  }
  if (offenders.length) process.exit(1);
}

// Run, not imported (the unit test reads the fingerprints).
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
