import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  FINGERPRINTS,
  librariesIn,
} from "../../../../scripts/maintenance/check-editor-first-load.mjs";

/**
 * The editors' load budget finds each library by a string its code holds
 * (`check-editor-first-load.mjs`). A string the library no longer has, or
 * one the site's own first-load code also holds, would make the check pass
 * or fail for the wrong reason, so both are held here against the installed
 * packages and the source. The script itself also refuses to pass when a
 * fingerprint is found nowhere in the build.
 */
const ROOT = process.cwd();

const SOURCES: Record<string, string[]> = {
  "@tiptap/core": ["node_modules/@tiptap/core/dist/index.js"],
  "@tiptap/react": ["node_modules/@tiptap/react/dist/index.js"],
  "prosemirror-view": ["node_modules/prosemirror-view/dist/index.js"],
  "prosemirror-model": ["node_modules/prosemirror-model/dist/index.js"],
  "prosemirror-state": ["node_modules/prosemirror-state/dist/index.js"],
  "prosemirror-transform": ["node_modules/prosemirror-transform/dist/index.js"],
  lowlight: ["node_modules/lowlight/lib/index.js"],
  "highlight.js": ["node_modules/highlight.js/lib/core.js"],
  "emoji-mart": ["node_modules/emoji-mart/dist/module.js"],
  "the Markdown codec": ["src/shared/text/markdown/codec/markdown-codec.ts"],
};

async function files(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) return files(file);
      return /\.(ts|tsx|mts|js|mjs|css)$/.test(entry.name) ? [file] : [];
    }),
  );
  return nested.flat();
}

test("each fingerprint is in its library's installed code", async () => {
  assert.deepEqual(
    Object.keys(FINGERPRINTS).sort(),
    Object.keys(SOURCES).sort(),
  );
  for (const [name, sources] of Object.entries(SOURCES)) {
    const code = (
      await Promise.all(
        sources.map((source) => readFile(path.join(ROOT, source), "utf8")),
      )
    ).join("\n");
    assert.deepEqual(
      librariesIn(code).filter((found) => found === name),
      [name],
      `${name}'s fingerprint is not in ${sources.join(", ")}`,
    );
  }
});

test("no fingerprint is written in the site's own code outside the codec", async () => {
  const codec = path.join(ROOT, "src/shared/text/markdown/codec");
  for (const file of await files(path.join(ROOT, "src"))) {
    const found = librariesIn(await readFile(file, "utf8")).filter(
      (name) => !(name === "the Markdown codec" && file.startsWith(codec)),
    );
    assert.deepEqual(found, [], path.relative(ROOT, file));
  }
});
