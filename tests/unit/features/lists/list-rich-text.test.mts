import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import { ListPreviewCard } from "@/features/lists/components/list-preview-card";
import { dialectLimit } from "@/shared/text/markdown/dialects";

/**
 * A list's description and its items' notes are rich text in the `caption`
 * dialect (docs/architecture/rich-text.md, section 6, phase 3): written in
 * the compact field, drawn by `RichText`, and read as plain words, worked
 * out on the server, wherever Markdown cannot be drawn (a tooltip, a page's
 * description, a share image).
 *
 * The forms that write them are React form actions (`action={fn}`), which
 * read the field from `FormData`. While the editor is on its way the field
 * is the server's textarea, named; once the editor has taken its place, its
 * hidden input carries the name with the checked text. So the field needs
 * the very name its action reads, or the save sends nothing.
 * `tests/e2e/list-marks.spec.ts` sends all three forms both ways.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

// The server's drawing comes with the renderer: there before a render.
await loadRichText();

const FORMS = [
  {
    file: "src/features/lists/components/create-list-form.tsx",
    action: "submit",
    name: "description",
    field: "listDescription",
  },
  {
    file: "src/features/lists/components/list-owner-controls.tsx",
    action: "update",
    name: "description",
    field: "listDescription",
  },
  {
    file: "src/features/lists/components/list-item-tools.tsx",
    action: "saveNote",
    name: "note",
    field: "listItem",
  },
] as const;

/** The opening tag that starts at `start`, through its `/>` or `>`. */
function openingTag(source: string, start: number) {
  let depth = 0;
  let quote: string | null = null;
  for (let at = start + 1; at < source.length; at += 1) {
    const char = source[at];
    if (quote) {
      if (char === quote && source[at - 1] !== "\\") quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "{") depth += 1;
    else if (char === "}") depth -= 1;
    else if (depth === 0 && char === ">") return source.slice(start, at + 1);
  }
  throw new Error(`no end to the tag at ${start}`);
}

/** Each `<form action={fn}>`: the action's name and the form's markup. */
function actionForms(source: string) {
  return [...source.matchAll(/<form\b[^>]*\baction=\{(\w+)\}/g)].map(
    (found) => ({
      action: found[1],
      body: source.slice(found.index, source.indexOf("</form>", found.index)),
    }),
  );
}

/** The `name` a compact field's opening tag gives it, when it gives one. */
const fieldName = (tag: string) =>
  /\sname=(?:"([^"]+)"|\{"([^"]+)"\})/.exec(tag)?.slice(1).find(Boolean) ??
  null;

/**
 * What an action reads from its `FormData`: its body, from its declaration
 * to the brace that closes it at the declaration's own indent.
 */
function actionReads(source: string, action: string) {
  const declared = new RegExp(
    String.raw`\n( *)(?:(?:async\s+)?function\s+${action}\s*\(|const\s+${action}\s*=\s*(?:async\s*)?\()`,
  ).exec(source);
  assert.ok(declared, `the action ${action}`);
  const end = source.indexOf(`\n${declared[1]}}`, declared.index + 1);
  const body = source.slice(declared.index, end < 0 ? undefined : end);
  return [...body.matchAll(/formData\.get\("([^"]+)"\)/g)].map(
    ([, name]) => name,
  );
}

test("the three list forms write with the compact field, named as their action reads it", async () => {
  for (const { file, action, name, field } of FORMS) {
    const source = await read(file);
    const forms = actionForms(source).filter((form) => form.action === action);
    assert.equal(forms.length, 1, `${file}: <form action={${action}}>`);
    const [form] = forms;
    // The plain textarea is gone: the field draws its own, and its label.
    assert.doesNotMatch(form.body, /<textarea\b/, file);
    const fields = [...form.body.matchAll(/<CompactField\b/g)].map((found) =>
      openingTag(form.body, found.index),
    );
    assert.equal(fields.length, 1, `${file}: one compact field`);
    const [tag] = fields;
    assert.equal(fieldName(tag), name, `${file}: the field's name`);
    assert.ok(actionReads(source, action).includes(name), file);
    assert.match(tag, /\sdialect="caption"/, file);
    // Its limit is the dialect's for this field, the one the routes and
    // the database hold (dialects.test.mts), counted in code points.
    const limit = /\smaxLength=\{(\w+)\}/.exec(tag)?.[1];
    assert.ok(limit, `${file}: the field's limit`);
    assert.match(
      source,
      new RegExp(
        String.raw`const ${limit} =\s*dialectLimit\("caption", "${field}"\) \?\? undefined;`,
      ),
      file,
    );
    // Its label is the field's own, so no wrapping label is left around it.
    assert.match(tag, /\slabel=\{/, file);
  }
  assert.equal(dialectLimit("caption", "listDescription"), 500);
  assert.equal(dialectLimit("caption", "listItem"), 300);
});

test("Mod+Enter in a new list's description goes through the draft button, the form's first", async () => {
  // The editor submits through the form's first submit button, as Enter in
  // the name does (`submitImplicitly`), and the action reads which one.
  const source = await read(FORMS[0].file);
  const [form] = actionForms(source);
  const buttons = [...form.body.matchAll(/<button\b/g)].map((found) =>
    openingTag(form.body, found.index),
  );
  const submits = buttons.filter((tag) => /\stype="submit"/.test(tag));
  assert.match(submits[0] ?? "", /\sname="intent"\s+value="draft"/);
  assert.ok(
    buttons.every((tag) => /\stype="(?:submit|button)"/.test(tag)),
    "a button without a type would submit first",
  );
  assert.match(source, /formData\.get\("intent"\) === "draft"/);
});

test("every form action with a compact field names it as the action reads it", async () => {
  // The list forms, and any later `action={fn}` form (the journal's entry
  // edit is the fourth): a field without the name its action reads would
  // send nothing, before the editor and after it.
  const files: string[] = [];
  for (const entry of await readdir(path.join(ROOT, "src"), {
    recursive: true,
  }))
    if (entry.endsWith(".tsx")) files.push(path.join("src", entry));
  let checked = 0;
  for (const file of files) {
    const source = await read(file);
    if (!source.includes("<CompactField")) continue;
    for (const form of actionForms(source))
      for (const found of form.body.matchAll(/<CompactField\b/g)) {
        const name = fieldName(openingTag(form.body, found.index));
        assert.ok(name, `${file}: a compact field in action={${form.action}}`);
        assert.ok(
          actionReads(source, form.action).includes(name),
          `${file}: ${form.action} reads ${name}`,
        );
        checked += 1;
      }
  }
  assert.ok(checked >= FORMS.length, `only ${checked} fields`);
});

test("before the editor, the textarea the server draws carries the field's name", () => {
  for (const { name, field } of FORMS) {
    const markup = renderToStaticMarkup(
      createElement(CompactField, {
        id: `list-${name}`,
        name,
        label: "Descrição",
        value: "Uma **lista**",
        onChange: () => {},
        dialect: "caption",
        maxLength: dialectLimit("caption", field) ?? undefined,
        lang: "pt-BR",
      }),
    );
    assert.match(markup, new RegExp(`<textarea[^>]* name="${name}"`));
    assert.match(markup, /<textarea[^>]*>Uma \*\*lista\*\*<\/textarea>/);
  }
});

test("a list's page draws the description and the notes as rich text, and plain words where it cannot", async () => {
  const page = await read("src/app/[lang]/(platform)/lists/[id]/page.tsx");
  // A server component: the renderer itself, and the reading on the server.
  assert.match(
    page,
    /import \{ RichText \} from "@\/components\/shared\/rich-text\/rich-text";/,
  );
  assert.doesNotMatch(page, /<p>\{list\.description\}<\/p>/);
  assert.equal(
    page.match(
      /<RichText\s+text=\{list\.description\}\s+dialect="caption"\s+lang=\{lang\}\s+className=\{descriptionClass\}/g,
    )?.length,
    3,
    "the collection's header, the tierlist's and the bingo card's",
  );
  // The metadata, the structured data and the notes' tooltips.
  assert.match(
    page,
    /const description =\s+markdownPlainText\(list\.description, "caption"\) \|\|/,
  );
  assert.match(
    page,
    /description:\s+markdownPlainText\(list\.description, "caption"\) \|\| undefined,/,
  );
  assert.match(
    page,
    /noteText: markdownPlainText\(item\.note, "caption"\) \|\| null,/,
  );
  assert.doesNotMatch(page, /description: list\.description/);

  // The share image reads the words before it cuts them.
  const image = await read(
    "src/app/[lang]/(platform)/lists/[id]/opengraph-image.tsx",
  );
  assert.match(
    image,
    /const description = markdownPlainText\(list\.description, "caption"\);/,
  );
  assert.match(image, /body: clamp\(description, 105\)/);
  assert.match(image, /body: clamp\(description, 140\)/);
  assert.doesNotMatch(image, /clamp\(list\.description/);

  // The grid is drawn in the browser too: the lazy renderer, and the
  // tooltip's words from the server.
  const grid = await read("src/features/lists/components/list-items-grid.tsx");
  assert.match(
    grid,
    /import \{ RichText \} from "@\/components\/shared\/rich-text\/lazy-rich-text";/,
  );
  assert.match(grid, /<Tooltip label=\{item\.noteText\}>/);
  assert.doesNotMatch(grid, /label=\{item\.note\}|<p>\{item\.note\}<\/p>/);
  assert.match(
    grid,
    /<div className=\{noteClass\}>\s*<RichText\s+text=\{item\.note\}\s+dialect="caption"/,
  );
});

test("the header's and the note's looks are carried by the markup", async () => {
  // `.list-detail-header p` and `.ranked-list-item > p` drew the plain
  // text; the first skips a `RichText` and the second names a `p` child,
  // so the markup carries what they set (rich-text.md, section 6).
  const tokens = (source: string, name: string) =>
    new RegExp(String.raw`const ${name} =\s*"([^"]+)";`)
      .exec(source)?.[1]
      .split(" ")
      .sort();
  const page = await read("src/app/[lang]/(platform)/lists/[id]/page.tsx");
  assert.deepEqual(
    tokens(page, "descriptionClass"),
    ["leading-[1.65]", "max-w-155", "mt-2", "text-13", "text-dim"].sort(),
  );
  const grid = await read("src/features/lists/components/list-items-grid.tsx");
  assert.deepEqual(
    tokens(grid, "noteClass"),
    [
      "line-clamp-4",
      "mt-2",
      "rounded-8",
      // The inset is a transparent border, not padding: the clamp clips at
      // the padding edge.
      "border-y-7",
      "border-transparent",
      "bg-inset",
      "px-2.25",
      "text-11",
      "leading-[1.45]",
      "text-dim",
      "[overflow-wrap:anywhere]",
      // `.ranked-list-item[data-mark="DIM"] > p` faded it with the title.
      "in-data-[mark=DIM]:opacity-68",
    ].sort(),
  );
  // Inside a clamp, blocks are lines: no blank line between paragraphs,
  // which the clamp does not count, and lists as blocks.
  for (const flat of [
    "[&>:not(br):not(:first-child)]:mt-0",
    "[&>br]:hidden",
    "[&_ol]:block",
    "[&_ul]:block",
  ])
    assert.ok(tokens(grid, "noteTextClass")?.includes(flat), flat);
});

test("a list's card draws its description as rich text, two lines at most", () => {
  const html = renderToStaticMarkup(
    createElement(ListPreviewCard, {
      list: {
        id: "list-1",
        publicId: "List123456",
        name: "Congresso Games",
        description: "Os **melhores**\n\nsegundo @ana",
        visibility: "PUBLIC",
        kind: "COLLECTION",
        count: 12,
      },
      covers: [],
      lang: "pt-BR",
    }),
  ).replace(/<!-- -->/g, "");
  const text =
    /<div data-rich-text="" class="([^"]+)">([\s\S]*?)<\/div><\/article>$/.exec(
      html,
    );
  assert.ok(text, "the description is the card's last line, as rich text");
  const [, classes, inner] = text;
  assert.match(inner, /<strong[^>]*>melhores<\/strong>/);
  assert.match(
    inner,
    /<a class="user-mention" href="\/pt-BR\/u\/ana">@ana<\/a>/,
  );
  assert.doesNotMatch(inner, /\*\*/);
  const names = classes
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&")
    .split(" ");
  for (const name of [
    "line-clamp-2",
    "text-dim",
    "[&>:not(br):not(:first-child)]:mt-0",
    "[&>br]:hidden",
    "[&_ol]:block",
    "[&_ul]:block",
    // Over the card's link layer, as the byline is.
    "[&_.user-mention]:relative",
    "[&_.user-mention]:z-2",
  ])
    assert.ok(names.includes(name), name);
  assert.ok(!names.includes("[&>:not(br):not(:first-child)]:mt-[1lh]"));
});
