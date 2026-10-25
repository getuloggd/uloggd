import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { filesUnder } from "../../../helpers/jsx-source";

/**
 * CodeMirror is gone (docs/architecture/rich-text.md, phase 6). It drew the
 * review, the settings Vitrine and the Studio's text block until the long
 * source editor (`FullEditor`, on TipTap) replaced it on all three on
 * 2026-10-24, and it was then removed with its packages and its styles.
 *
 * Nothing brings it back by accident: no module imports a `@codemirror/`
 * or `@lezer/` package, neither `package.json` nor the lockfile names one,
 * and no stylesheet or class string in `src` reaches into its DOM with a
 * `.cm-` selector.
 * This file is skipped, since its own patterns hold those strings.
 */

const ROOT = process.cwd();
const SELF = "tests/unit/shared/architecture/no-codemirror.test.mts";
const CODEMIRROR = /^@(?:codemirror|lezer)\//;

const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

async function sources(dirs: string[], name: RegExp) {
  const files: string[] = [];
  for (const dir of dirs) files.push(...(await filesUnder(dir, name)));
  return files.filter((file) => file !== SELF);
}

/** Every module a file names: imports, re-exports, `import()`, `require()`. */
function specifiers(source: string) {
  return [
    ...source.matchAll(/\bfrom\s+["']([^"']+)["']/g),
    ...source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g),
    ...source.matchAll(/^\s*import\s+["']([^"']+)["']/gm),
    ...source.matchAll(/\brequire\s*\(\s*["']([^"']+)["']\s*\)/g),
  ].map(([, specifier]) => specifier);
}

test("no module imports CodeMirror or Lezer", async () => {
  const found: string[] = [];
  for (const file of await sources(
    ["src", "tests", "scripts"],
    /\.(?:[cm]?[jt]s|tsx|jsx)$/,
  )) {
    for (const specifier of specifiers(await read(file)))
      if (CODEMIRROR.test(specifier)) found.push(`${file}: ${specifier}`);
  }
  assert.deepEqual(found, []);
});

test("package.json depends on no CodeMirror or Lezer package", async () => {
  const manifest = JSON.parse(await read("package.json")) as Record<
    string,
    unknown
  >;
  const found: string[] = [];
  for (const field of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
  ]) {
    const deps = (manifest[field] ?? {}) as Record<string, string>;
    for (const name of Object.keys(deps))
      if (CODEMIRROR.test(name)) found.push(`${field}: ${name}`);
  }
  assert.deepEqual(found, []);
});

// The manifest alone would let one back in as another package's dependency.
test("the lockfile installs no CodeMirror or Lezer package", async () => {
  const lock = JSON.parse(await read("package-lock.json")) as {
    packages?: Record<string, unknown>;
  };
  const found = Object.keys(lock.packages ?? {}).filter((key) =>
    /(?:^|\/)node_modules\/@(?:codemirror|lezer)\//.test(key),
  );
  assert.deepEqual(found, []);
});

test("nothing in src reaches into CodeMirror's DOM", async () => {
  const found: string[] = [];
  for (const file of await sources(["src"], /\.(?:css|[cm]?[jt]s|tsx|jsx)$/)) {
    const lines = (await read(file)).split(/\r?\n/);
    lines.forEach((line, index) => {
      if (/\.cm-[a-z]/i.test(line)) found.push(`${file}:${index + 1}`);
    });
  }
  assert.deepEqual(found, []);
});
