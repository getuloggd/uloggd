import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

/**
 * TipTap, ProseMirror and the page's reading stay out of a route's bundle
 * until an editor is wanted (docs/architecture/rich-text.md, section 8):
 * the full editor loads through `next/dynamic` with `ssr: false`, and the
 * compact field draws a plain textarea, loading the editor's chunk by
 * `import()`.
 * The compact renderer (`RichText`, on every comment thread) loads the
 * highlighter only for a code block that names a language. What any of
 * these entries imports statically, followed through the site's own
 * modules, must reach none of them.
 */

const ROOT = process.cwd();
const RICH = "src/components/shared/rich-text";
const HEAVY = [/^@tiptap\//, /^prosemirror-/, /^lowlight$/, /^highlight\.js/];
const HEAVY_LOCAL = [
  "src/shared/text/markdown/reading.ts",
  "src/shared/text/markdown/highlight.ts",
  `${RICH}/extensions/`,
  `${RICH}/use-source-editor.ts`,
  `${RICH}/full-editor.tsx`,
  `${RICH}/compact-editor.tsx`,
  "src/shared/text/markdown/source-reading.ts",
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

/** A module's own static imports: the site's files and the packages. */
const direct = new Map<string, { files: string[]; packages: string[] }>();

async function importsOf(file: string) {
  let found = direct.get(file);
  if (found) return found;
  found = { files: [], packages: [] };
  const source = await readFile(file, "utf8");
  for (const [, specifier] of [
    ...source.matchAll(IMPORT),
    ...source.matchAll(REEXPORT),
  ]) {
    if (specifier.startsWith(".") || specifier.startsWith("@/")) {
      const next = resolve(file, specifier);
      if (next) found.files.push(next);
    } else found.packages.push(specifier);
  }
  direct.set(file, found);
  return found;
}

const relative = (file: string) =>
  path.relative(ROOT, file).split(path.sep).join("/");

/** Every module an entry loads before anything is asked for. */
async function staticGraph(entry: string) {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const queue = [path.resolve(ROOT, entry)];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const imports = await importsOf(file);
    queue.push(...imports.files);
    for (const name of imports.packages) packages.add(name);
  }
  return { files: [...seen].map(relative), packages: [...packages] };
}

test("the import reader sees what it is for", async () => {
  const lazy = await staticGraph(`${RICH}/lazy-full-editor.tsx`);
  // The skeleton's own pieces, but not the editor it loads.
  assert.ok(lazy.files.includes(`${RICH}/editor-classes.ts`));
  assert.ok(lazy.files.includes("src/components/ui/tabs.tsx"));
  assert.ok(lazy.packages.includes("next/dynamic"));
  const full = await staticGraph(`${RICH}/full-editor.tsx`);
  assert.ok(full.packages.includes("@tiptap/react"));
  assert.ok(full.files.includes(`${RICH}/use-source-editor.ts`));
});

for (const entry of [
  `${RICH}/lazy-full-editor.tsx`,
  `${RICH}/compact-field.tsx`,
  `${RICH}/emoji-input.tsx`,
  `${RICH}/rich-text.tsx`,
  `${RICH}/format-help-button.tsx`,
  `${RICH}/format-help-body.tsx`,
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
  "src/shared/text/markdown/reading.ts",
  "src/features/comments/comment-text.ts",
];

// The surfaces measured when the boundary was built hold the whole rule:
// neither the renderer nor the reading nor their packages. Every client
// module is held to the renderer and the plain-text readings by the scan
// below.
for (const entry of [
  `${RICH}/lazy-rich-text.tsx`,
  `${RICH}/format-help-button.tsx`,
  `${RICH}/format-help-body.tsx`,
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

/*
 * Every client module, not a list of them: a component drawn in the
 * browser (or on both sides) reaches `RichText` through the lazy boundary,
 * and only a server component imports `rich-text.tsx` itself (docs/
 * architecture/rich-text.md, section 6, "`RichText`, loading"). A client
 * module that imported it, or imported a module that does, would put the
 * renderer back in its route's first load. Phase 3 adds a caller in every
 * feature that shows a bio, a caption or a thought, so the scan finds them
 * all rather than a list each change would have to remember. The plain
 * text a page needs (an `alt`, a tooltip, a notification's title) is
 * worked out on the server too: `plain-text.ts` and `comment-text.ts`
 * bring the page's reading (`reading.ts`) with them, so no client module
 * reaches them either.
 */
const SERVER_ONLY_READINGS = new Set(
  [
    `${RICH}/rich-text.tsx`,
    "src/shared/text/markdown/plain-text.ts",
    "src/features/comments/comment-text.ts",
  ].map((file) => path.join(ROOT, file)),
);

/** The directive prologue: `"use client"` before any statement. */
const CLIENT_DIRECTIVE =
  /^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*["']use client["']/;

async function sourceFiles(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await sourceFiles(file)));
    else if (/\.tsx?$/.test(entry.name)) found.push(file);
  }
  return found;
}

/** The modules under `src` that run in the browser. */
async function clientModules() {
  const found: string[] = [];
  for (const file of await sourceFiles(path.join(ROOT, "src")))
    if (CLIENT_DIRECTIVE.test(await readFile(file, "utf8"))) found.push(file);
  return found;
}

/**
 * How `entry` loads the renderer or a plain-text reading by static imports
 * (the modules from the entry to the first of them it reaches), or null
 * when it does not.
 */
async function rendererChain(entry: string) {
  const parent = new Map<string, string | null>([[entry, null]]);
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift()!;
    if (SERVER_ONLY_READINGS.has(file)) {
      const chain: string[] = [];
      for (let at: string | null = file; at; at = parent.get(at) ?? null)
        chain.unshift(relative(at));
      return chain;
    }
    for (const next of (await importsOf(file)).files)
      if (!parent.has(next)) {
        parent.set(next, file);
        queue.push(next);
      }
  }
  return null;
}

test("the scan reads a module's client directive, and only there", () => {
  for (const source of [
    '"use client";\n\nimport x from "y";',
    "'use client'\nexport {};",
    '// A note.\n/* And\n   another. */\n"use client";\n',
  ])
    assert.match(source, CLIENT_DIRECTIVE, source);
  for (const source of [
    'import x from "y";\n"use client";',
    'const directive = "use client";',
    '"use server";',
  ])
    assert.doesNotMatch(source, CLIENT_DIRECTIVE, source);
});

test("no client module loads the compact renderer or a plain-text reading up front", async () => {
  const clients = await clientModules();
  // The scan sees the browser's modules: the boundary and its callers too.
  assert.ok(clients.length > 200, `only ${clients.length} client modules`);
  for (const file of [
    `${RICH}/lazy-rich-text.tsx`,
    `${RICH}/compact-field.tsx`,
    "src/features/comments/components/comment-parts.tsx",
  ])
    assert.ok(clients.map(relative).includes(file), file);
  const offenders: string[] = [];
  for (const file of clients) {
    const chain = await rendererChain(file);
    if (chain) offenders.push(chain.join(" > "));
  }
  assert.deepEqual(
    offenders,
    [],
    `these run in the browser and load rich-text.tsx, plain-text.ts or comment-text.ts up front (import RichText from lazy-rich-text.tsx; work out plain text on the server):\n  ${offenders.join("\n  ")}`,
  );
});

test("a client module that imports the renderer or a plain-text reading, even through another, fails the scan", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "rich-text-scan-"));
  const write = async (name: string, source: string) => {
    const file = path.join(directory, name);
    await writeFile(file, source);
    return file;
  };
  try {
    const eager = await write(
      "eager.tsx",
      '"use client";\n\nimport { RichText } from "@/components/shared/rich-text/rich-text";\n',
    );
    await write(
      "middle.tsx",
      'import { RichText } from "@/components/shared/rich-text/rich-text";\nexport const Bio = RichText;\n',
    );
    const through = await write(
      "through.tsx",
      '"use client";\nimport { Bio } from "./middle";\n',
    );
    const plain = await write(
      "plain.tsx",
      '"use client";\n\nimport { markdownPlainText } from "@/shared/text/markdown/plain-text";\n',
    );
    await write(
      "title.ts",
      'export { commentPlainText } from "@/features/comments/comment-text";\n',
    );
    const titled = await write(
      "titled.tsx",
      '"use client";\nimport { commentPlainText } from "./title";\n',
    );
    const lazy = await write(
      "lazy.tsx",
      '"use client";\nimport { RichText } from "@/components/shared/rich-text/lazy-rich-text";\nimport type { CompactDialectName } from "@/components/shared/rich-text/rich-text";\n',
    );
    for (const file of [eager, through, plain, titled, lazy])
      assert.match(await readFile(file, "utf8"), CLIENT_DIRECTIVE, file);
    assert.deepEqual((await rendererChain(eager))?.slice(1), [
      `${RICH}/rich-text.tsx`,
    ]);
    assert.equal((await rendererChain(through))?.length, 3);
    assert.deepEqual((await rendererChain(plain))?.slice(1), [
      "src/shared/text/markdown/plain-text.ts",
    ]);
    // Through a re-export, and named by the first reading it reaches.
    const titleChain = await rendererChain(titled);
    assert.equal(titleChain?.length, 3);
    assert.equal(titleChain?.at(-1), "src/features/comments/comment-text.ts");
    // The boundary, and a type from the renderer, load nothing of it.
    assert.equal(await rendererChain(lazy), null);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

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
  // Each of them is the text's element, with the renderer's hook, so a
  // page's scoped rules read them as the text.
  const elements = lazy.match(/<div\b[^>]*>/g) ?? [];
  assert.equal(elements.length, 3);
  for (const element of elements)
    assert.match(element, /\sdata-rich-text=""/, element);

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
    /\) : waiting \? \(\s*<>\s*<PendingComment lang=\{lang\} loading \/>\s*<PendingComment lang=\{lang\} loading \/>/,
  );
  const thread = await read(
    "src/features/comments/components/content-comments.tsx",
  );
  assert.match(
    thread,
    /Promise\.all\(\[\s*api\.get<[^>]*>\([^)]*\),\s*loadRichText\(\),\s*\]\)/,
  );
});

/*
 * The formatting guide behind every rich text field's "?" (docs/
 * architecture/rich-text.md, section 3, "The formatting guide") is in no
 * route's first load: the button, in every compact field and in the long
 * editor's bar, loads the guide's chunk by `import()` when it is wanted,
 * and the guide draws its looks through the renderers' own chunks: the
 * compact renderer through the lazy boundary, the full one through
 * `next/dynamic`, so a comment's guide never loads `MarkdownContent`.
 * The entries above hold both modules to the editor's and the renderer's
 * rules.
 */
test("the formatting guide loads when its button is wanted, and its looks with their renderers", async () => {
  const read = (file: string) => readFile(path.join(ROOT, RICH, file), "utf8");
  const button = await read("format-help-button.tsx");
  assert.match(button, /import\("\.\/format-help-body"\)/);
  assert.match(button, /ssr: false/);
  const body = await read("format-help-body.tsx");
  assert.match(
    body,
    /import\("@\/components\/shared\/markdown\/markdown-content"\)/,
  );
  assert.match(body, /\bRichText \}\s*from "\.\/lazy-rich-text"/);
  const { files } = await staticGraph(`${RICH}/format-help-body.tsx`);
  assert.ok(
    !files.includes("src/components/shared/markdown/markdown-content.tsx"),
    "the guide loads the full renderer up front",
  );
  // The guide's words are read from the dialect, without the field's
  // reading (`source-reading.ts`, in the HEAVY_LOCAL list above).
  assert.ok(files.includes(`${RICH}/format-help.ts`));
  assert.ok(files.includes("src/shared/text/markdown/dialects.ts"));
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
  // Both editors are source editors (the owner's decisions of 2026-10-24),
  // made by the one hook, on the client only; the removed WYSIWYG hook and
  // codec must not come back.
  assert.match(await read("use-source-editor.ts"), /immediatelyRender: false/);
  for (const file of ["full-editor.tsx", "compact-editor.tsx"]) {
    const editor = await read(file);
    assert.match(editor, /useSourceEditor\(\{/, file);
    assert.doesNotMatch(editor, /useMarkdownEditor|extensionsFor|codec/, file);
  }
});

/*
 * The compact field is a source editor (docs/architecture/rich-text.md,
 * section 3, the owner's decision of 2026-10-24): its chunk reads the text
 * with the dialect's reading (`source-reading.ts`) and draws decorations,
 * and needs neither the page's own reading (`reading.ts`, the plain text's,
 * with its sanitizer) nor the packages of the WYSIWYG editor, which phase 6
 * removed with the codec. What its chunk loads statically must reach none
 * of them, so the chunk is smaller than the editor it replaced, not larger.
 */
const PAGE_READING = ["src/shared/text/markdown/reading.ts"];
const WYSIWYG_PACKAGES = [/^@tiptap\/starter-kit$/, /^@tiptap\/extension-/];
const SOURCE_EDITOR_FORBIDS = [
  ...PAGE_READING,
  "src/shared/text/markdown/pipeline.ts",
  "src/shared/text/markdown/compact.ts",
  "src/shared/text/markdown/highlight.ts",
];
const SOURCE_EDITOR_FORBIDS_PACKAGES = [
  ...WYSIWYG_PACKAGES,
  /^remark-rehype$/,
  /^rehype-/,
  /^lowlight$/,
  /^highlight\.js/,
];

test("the compact editor's chunk carries no page reading and no full editor", async () => {
  const { files, packages } = await staticGraph(`${RICH}/compact-editor.tsx`);
  for (const file of files)
    assert.ok(
      !SOURCE_EDITOR_FORBIDS.some((heavy) => file.startsWith(heavy)),
      `the compact editor loads ${file}`,
    );
  for (const name of packages)
    assert.ok(
      !SOURCE_EDITOR_FORBIDS_PACKAGES.some((pattern) => pattern.test(name)),
      `the compact editor loads ${name}`,
    );
  // The highlighter only when a fence names a language, by `import()`.
  assert.match(
    await readFile(
      path.join(ROOT, RICH, "extensions/source-formatting.ts"),
      "utf8",
    ),
    /import\("@\/shared\/text\/markdown\/highlight"\)/,
  );
});

/*
 * The long editor is a source editor too (the review, the showcase and the
 * Studio's text block, the owner's decision of 2026-10-24): the compact
 * field's core with the bar and the preview. The preview is the page's own
 * renderer (`MarkdownContent`, with its reading and its sanitizer), which
 * the chunk carries on purpose, so what that renderer loads is allowed;
 * past it, the chunk is held to the compact one's rule, so neither the
 * page's plain-text reading nor the WYSIWYG editor's packages come in.
 */
test("the full editor's chunk carries no page reading and no WYSIWYG editor", async () => {
  const preview = await staticGraph(
    "src/components/shared/markdown/markdown-content.tsx",
  );
  // The renderer itself brings neither the page's plain-text reading nor
  // the WYSIWYG editor's packages, so allowing it whole lets neither in.
  for (const file of preview.files)
    assert.ok(
      !PAGE_READING.some((heavy) => file.startsWith(heavy)),
      `the preview loads ${file}`,
    );
  for (const name of preview.packages)
    assert.ok(
      !WYSIWYG_PACKAGES.some((pattern) => pattern.test(name)),
      `the preview loads ${name}`,
    );

  const allowedFiles = new Set(preview.files);
  const allowedPackages = new Set(preview.packages);
  const { files, packages } = await staticGraph(`${RICH}/full-editor.tsx`);
  // The reader sees the source core and the preview in the chunk.
  assert.ok(files.includes(`${RICH}/use-source-editor.ts`));
  assert.ok(files.includes(`${RICH}/extensions/source-formatting.ts`));
  assert.ok(
    files.includes("src/components/shared/markdown/markdown-content.tsx"),
  );
  for (const file of files)
    assert.ok(
      allowedFiles.has(file) ||
        !SOURCE_EDITOR_FORBIDS.some((heavy) => file.startsWith(heavy)),
      `the full editor loads ${file}`,
    );
  for (const name of packages)
    assert.ok(
      allowedPackages.has(name) ||
        !SOURCE_EDITOR_FORBIDS_PACKAGES.some((pattern) => pattern.test(name)),
      `the full editor loads ${name}`,
    );
});
