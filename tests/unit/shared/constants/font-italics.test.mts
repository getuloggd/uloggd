import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

/**
 * Italic has to show in every font the reading setting offers. The four
 * families load their upright faces only (an italic face would be preloaded
 * on every page with them, about 170 KB more), so an `<em>` slants because
 * the browser may slant the upright face: with `font-synthesis: none` every
 * emphasis in reviews, showcases and the editor stood upright, and the
 * editor's Italic button seemed to do nothing (2026-10-23).
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

/** Every file under a folder, recursively. */
async function files(folder: string): Promise<string[]> {
  const entries = await readdir(path.join(ROOT, folder), {
    withFileTypes: true,
  });
  const found: string[] = [];
  for (const entry of entries) {
    const file = path.posix.join(folder, entry.name);
    if (entry.isDirectory()) found.push(...(await files(file)));
    else found.push(file);
  }
  return found;
}

test("every font can draw an italic: its own face, or the upright one slanted", async () => {
  const fonts = await read("src/shared/constants/fonts.ts");
  const calls = [...fonts.matchAll(/=\s*([A-Z]\w*)\(\{([\s\S]*?)\}\);/g)];
  // Inter, and the reading setting's Source Sans 3, Atkinson Hyperlegible
  // Next and Source Serif 4.
  assert.deepEqual(calls.map(([, loader]) => loader).sort(), [
    "Atkinson_Hyperlegible_Next",
    "Inter",
    "Source_Sans_3",
    "Source_Serif_4",
  ]);

  // One `font-synthesis` for the whole site, on the body every page and
  // dialog inherits from, and none in the markup to turn it off again.
  const declared: [string, string][] = [];
  for (const file of await files("src")) {
    const source = await read(file);
    const found = file.endsWith(".css")
      ? source
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .matchAll(/font-synthesis(?:-style)?\s*:\s*([^;}]+)/g)
      : /\.tsx?$/.test(file)
        ? source.matchAll(
            /\[font-synthesis(?:-style)?:([^\]]+)\]|fontSynthesis(?:Style)?:\s*"([^"]+)"/g,
          )
        : [];
    for (const [, css, markup] of found)
      declared.push([file, (css ?? markup).trim()]);
  }
  assert.deepEqual(declared, [["src/styles/base.css", "style"]]);
  const body = /\n {2}body \{([^}]*)\}/.exec(await read("src/styles/base.css"));
  assert.match(body![1], /\bfont-synthesis: style;/);

  for (const [, loader, options] of calls) {
    const italic = /\bstyle:\s*(?:"italic"|\[[^\]]*"italic")/.test(options);
    // Without a face of its own, the slant is the browser's.
    assert.ok(
      italic || declared[0][1].split(/\s+/).includes("style"),
      `${loader}: no italic face, and the browser may not slant one`,
    );
    // Weight is never synthesised, and needs no synthesis: each family is
    // variable over every weight (no `weight` picked), so a bold is the
    // face's own.
    assert.doesNotMatch(options, /\bweight:/, loader);
  }
});
