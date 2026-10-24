import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

/**
 * TipTap, ProseMirror and the codec stay out of a route's bundle until an
 * editor is wanted (docs/architecture/rich-text.md, section 8): the full
 * editor loads through `next/dynamic` with `ssr: false`, and the compact
 * field draws a plain textarea, loading the editor's chunk by `import()`.
 * The compact renderer (`RichText`, on every comment thread) loads the
 * highlighter only for a code block that names a language. What any of
 * these entries imports statically, followed through the site's own
 * modules, must reach none of them.
 */

const ROOT = process.cwd();
const RICH = "src/components/shared/rich-text";
const HEAVY = [/^@tiptap\//, /^prosemirror-/, /^lowlight$/, /^highlight\.js/];
const HEAVY_LOCAL = [
  "src/shared/text/markdown/codec/",
  "src/shared/text/markdown/highlight.ts",
  `${RICH}/extensions/`,
  `${RICH}/use-markdown-editor.ts`,
  `${RICH}/full-editor.tsx`,
  `${RICH}/compact-editor.tsx`,
];

// A static import or re-export (never `import type`, never `import()`).
const IMPORT =
  /^\s*import\s+(?!type\b)(?:[\w*{}\s,]+?\s+from\s+)?["']([^"']+)["']/gm;
const REEXPORT =
  /^\s*export\s+(?!type\b)(?:\*|\{[^}]*\})\s+from\s+["']([^"']+)["']/gm;

function resolve(from: string, specifier: string) {
  const base = specifier.startsWith("@/")
    ? path.join(ROOT, "src", specifier.slice(2))
    : path.resolve(path.dirname(from), specifier);
  for (const candidate of [
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
    base,
  ])
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  return null;
}

/** Every module an entry loads before anything is asked for. */
async function staticGraph(entry: string) {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const queue = [path.join(ROOT, entry)];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = await readFile(file, "utf8");
    for (const [, specifier] of [
      ...source.matchAll(IMPORT),
      ...source.matchAll(REEXPORT),
    ]) {
      if (specifier.startsWith(".") || specifier.startsWith("@/")) {
        const next = resolve(file, specifier);
        if (next) queue.push(next);
      } else packages.add(specifier);
    }
  }
  return {
    files: [...seen].map((file) =>
      path.relative(ROOT, file).split(path.sep).join("/"),
    ),
    packages: [...packages],
  };
}

test("the import reader sees what it is for", async () => {
  const lazy = await staticGraph(`${RICH}/lazy-full-editor.tsx`);
  // The skeleton's own pieces, but not the editor it loads.
  assert.ok(lazy.files.includes(`${RICH}/editor-classes.ts`));
  assert.ok(lazy.files.includes("src/components/ui/tabs.tsx"));
  assert.ok(lazy.packages.includes("next/dynamic"));
  const full = await staticGraph(`${RICH}/full-editor.tsx`);
  assert.ok(full.packages.includes("@tiptap/react"));
  assert.ok(full.files.includes(`${RICH}/use-markdown-editor.ts`));
});

for (const entry of [
  `${RICH}/lazy-full-editor.tsx`,
  `${RICH}/compact-field.tsx`,
  `${RICH}/rich-text.tsx`,
]) {
  test(`${entry} keeps the editor behind its chunk`, async () => {
    const { files, packages } = await staticGraph(entry);
    for (const name of packages)
      assert.ok(
        !HEAVY.some((pattern) => pattern.test(name)),
        `${entry} loads ${name} up front`,
      );
    for (const file of files)
      assert.ok(
        !HEAVY_LOCAL.some((heavy) => file.startsWith(heavy)),
        `${entry} loads ${file} up front`,
      );
  });
}

/*
 * The compact renderer (react-markdown, the compact reading, the sanitizer:
 * about 157 KB) is a chunk of its own too: the client components that draw
 * comments reach it through `lazy-rich-text.tsx`, which loads it by
 * `import()`, and the console's case titles get a comment's words from the
 * server (`excerpt_words`), not from the reading (docs/architecture/
 * rich-text.md, section 6, "`RichText`, loading"). None of them may reach the renderer,
 * the reading or their packages statically again.
 */
const RENDERER = [
  /^react-markdown$/,
  /^unified$/,
  /^remark-/,
  /^rehype-/,
  /^micromark/,
  /^mdast-/,
  /^hast-util-/,
];
const RENDERER_LOCAL = [
  `${RICH}/rich-text.tsx`,
  `${RICH}/code-block.tsx`,
  "src/shared/text/markdown/compact.ts",
  "src/shared/text/markdown/pipeline.ts",
  "src/shared/text/markdown/plain-text.ts",
  "src/shared/text/markdown/codec/",
  "src/features/comments/comment-text.ts",
];

for (const entry of [
  `${RICH}/lazy-rich-text.tsx`,
  "src/features/comments/components/comment-parts.tsx",
  "src/features/comments/components/content-comments.tsx",
  "src/features/comments/components/profile-comments.tsx",
  "src/features/moderation/components/moderation-console.tsx",
  "src/features/moderation/components/report-target.tsx",
  "src/features/moderation/components/moderation-dialogs.tsx",
  "src/features/moderation/components/account-panel.tsx",
  "src/features/moderation/cases.ts",
]) {
  test(`${entry} keeps the comments' renderer behind its chunk`, async () => {
    const { files, packages } = await staticGraph(entry);
    for (const name of packages)
      assert.ok(
        !RENDERER.some((pattern) => pattern.test(name)),
        `${entry} loads ${name} up front`,
      );
    for (const file of files)
      assert.ok(
        !RENDERER_LOCAL.some((heavy) => file.startsWith(heavy)),
        `${entry} loads ${file} up front`,
      );
  });
}

test("the comments draw through the lazy boundary, which loads the renderer on demand", async () => {
  const lazy = await readFile(
    path.join(ROOT, RICH, "lazy-rich-text.tsx"),
    "utf8",
  );
  assert.match(lazy, /import\("\.\/rich-text"\)/);
  // The server's drawing kept while the chunk is on its way, by an empty
  // inner HTML that is one object for every render: React 19 writes the
  // inner HTML again whenever the prop is another object, so an object
  // written in the markup wiped the drawing on the first render after
  // hydration.
  assert.match(lazy, /^const serverDrawing = \{ __html: "" \};\r?$/m);
  assert.match(lazy, /dangerouslySetInnerHTML=\{serverDrawing\}/);
  for (const file of [
    "src/features/comments/components/comment-parts.tsx",
    "src/features/moderation/components/report-target.tsx",
    "src/features/moderation/components/moderation-dialogs.tsx",
    "src/features/moderation/components/account-panel.tsx",
  ]) {
    const source = await readFile(path.join(ROOT, file), "utf8");
    assert.match(source, /<RichText\b/, file);
    assert.match(
      source,
      /\bRichText,?\s*\}\s*from\s*"@\/components\/shared\/rich-text\/lazy-rich-text"/,
      file,
    );
  }
});

/*
 * No comment is drawn empty while the renderer's chunk comes (docs/
 * architecture/rich-text.md, section 6, "`RichText`, loading"). A profile
 * opened from a link drew its wall on the client with no server drawing to
 * keep, so every body was an empty element until the chunk arrived, and the
 * words then pushed the page down; a failed download left them empty for the
 * page's life. The browser's side of this is `tests/e2e/comment-text-loading.
 * spec.ts`; what the source can show is held here.
 */
test("no comment shows an empty body while the renderer comes", async () => {
  const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
  const lazy = await read(`${RICH}/lazy-rich-text.tsx`);
  // A failed download is dropped, so the next caller asks for it again.
  assert.match(
    lazy,
    /\(error: unknown\) => \{\s*loading = null;\s*failed = true;/,
  );
  // Only the server's own drawing is an element with nothing inside; a text
  // drawn on the client before the chunk is a placeholder line, or says it
  // could not load.
  assert.equal(lazy.match(/dangerouslySetInnerHTML/g)?.length, 1);
  assert.match(
    lazy,
    /if \(hydrated && drawnText === text\)\s*return \(\s*<div\s+key="server"/,
  );
  assert.match(lazy, /status === "failed"[\s\S]*?uiText\(lang\)\.couldNotLoad/);
  assert.match(lazy, /aria-busy="true"[\s\S]*?skeleton-block/);

  // The wall and the console ask for the chunk as their code is read in the
  // browser (at the top level, not in a component), so it is usually there
  // before they draw a comment. A checkout on Windows ends lines with CRLF.
  for (const file of [
    "src/features/comments/components/profile-comments.tsx",
    "src/features/moderation/components/moderation-console.tsx",
  ])
    assert.match(
      await read(file),
      /^if \(typeof window !== "undefined"\) loadRichText\(\)\.catch\(\(\) => \{\}\);\r?$/m,
      file,
    );
  // Drawn on the client, the wall waits with its loading state, and the
  // content thread with its rows.
  const wall = await read(
    "src/features/comments/components/profile-comments.tsx",
  );
  assert.match(wall, /const texts = useRichTextStatus\(\);/);
  assert.match(
    wall,
    /\) : waiting \? \(\s*<>\s*<PendingComment lang=\{lang\} \/>\s*<PendingComment lang=\{lang\} \/>/,
  );
  const thread = await read(
    "src/features/comments/components/content-comments.tsx",
  );
  assert.match(
    thread,
    /Promise\.all\(\[\s*api\.get<[^>]*>\([^)]*\),\s*loadRichText\(\),\s*\]\)/,
  );
});

test("the chunks load on demand, the editor made on the client only", async () => {
  const read = (file: string) => readFile(path.join(ROOT, RICH, file), "utf8");
  const lazy = await read("lazy-full-editor.tsx");
  assert.match(lazy, /dynamic<FullEditorProps>\(/);
  assert.match(lazy, /import\("\.\/full-editor"\)/);
  assert.match(lazy, /ssr: false/);
  const compact = await read("compact-field.tsx");
  assert.match(compact, /import\("\.\/compact-editor"\)/);
  assert.match(compact, /ssr: false/);
  // The server's field, which works without the editor.
  assert.match(compact, /<textarea \{\.\.\.shellProps\}/);
  assert.match(
    await read("use-markdown-editor.ts"),
    /immediatelyRender: false/,
  );
  for (const editor of ["full-editor.tsx", "compact-editor.tsx"])
    assert.match(await read(editor), /useMarkdownEditor\(\{/, editor);
});
