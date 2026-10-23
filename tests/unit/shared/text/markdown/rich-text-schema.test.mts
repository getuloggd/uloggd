import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import {
  createChainableState,
  getAttributesFromExtensions,
  getExtensionField,
  getSchema,
  resolveExtensions,
  type AnyExtension,
  type ExtendedRegExpMatchArray,
  type InputRule,
  type InputRuleMatch,
} from "@tiptap/core";
import type { Node as PmNode, Schema } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { extensionsFor } from "@/components/shared/rich-text/extensions-for";
import { gameEmbedSource } from "@/components/shared/rich-text/extensions/game-embed";
import { IMAGE_INPUT } from "@/components/shared/rich-text/extensions/image";
import {
  Spoiler,
  spoilerInputMatch,
} from "@/components/shared/rich-text/extensions/spoiler";
import { spoilerImageSource } from "@/components/shared/rich-text/extensions/spoiler-image";
import {
  DIALECT_NAMES,
  DIALECTS,
  dialectNodes,
} from "@/shared/text/markdown/dialects";

/**
 * The editor's schema per dialect (docs/architecture/rich-text.md, sections
 * 2 and 3). It builds in plain Node, with no DOM and no React, because the
 * codec and its tests check every parsed document against it
 * (`Node.fromJSON(getSchema(extensionsFor(d)), json).check()`).
 */

const schemas = new Map<string, Schema>();
const schemaOf = (dialect: (typeof DIALECT_NAMES)[number]) => {
  let schema = schemas.get(dialect);
  if (!schema)
    schemas.set(dialect, (schema = getSchema(extensionsFor(dialect))));
  return schema;
};

const attributes = (schema: Schema, type: string) =>
  Object.keys(
    (schema.nodes[type] ?? schema.marks[type]).spec.attrs ?? {},
  ).sort();

test("each dialect's schema builds in Node and holds exactly its nodes and marks", () => {
  assert.equal(typeof document, "undefined", "no DOM in this test");
  for (const dialect of DIALECT_NAMES) {
    const schema = schemaOf(dialect);
    assert.deepEqual(
      Object.keys(schema.nodes).sort(),
      [...dialectNodes(dialect)].sort(),
      dialect,
    );
    assert.deepEqual(
      Object.keys(schema.marks).sort(),
      [...DIALECTS[dialect].marks].sort(),
      dialect,
    );
    // A new block is a paragraph.
    assert.equal(
      schema.topNodeType.contentMatch.defaultType?.name,
      "paragraph",
      dialect,
    );
  }
});

test("no React and no DOM in the schema's files", async () => {
  const folder = new URL(
    "../../../../../src/components/shared/rich-text/",
    import.meta.url,
  );
  const files = [
    "extensions-for.ts",
    ...(await readdir(new URL("extensions/", folder))).map(
      (name) => `extensions/${name}`,
    ),
  ];
  for (const file of files) {
    const source = await readFile(new URL(file, folder), "utf8");
    assert.doesNotMatch(source, /"use client"/, file);
    assert.doesNotMatch(source, /from "react|@tiptap\/react|react-dom/, file);
    assert.doesNotMatch(source, /\b(?:document|window)\./, file);
    // Views are attached by the editors, from `node-views/`.
    assert.doesNotMatch(source, /addNodeView\s*\(\s*\)\s*\{/, file);
  }
});

test("every node and mark of the round-trip table has its attributes", () => {
  const showcase = schemaOf("showcase");
  const expected: Record<string, string[]> = {
    spoiler: ["group"],
    mention: ["id", "username"],
    gameEmbed: ["kind", "slugsRaw"],
    image: ["alt", "form", "height", "src", "width"],
    spoilerImage: ["alt", "height", "src", "width"],
    callout: ["form", "srcId", "type"],
    details: ["srcId"],
    detailsSummary: [],
    region: ["srcId", "tag"],
    hardBreak: [],
    sourceBlock: ["source", "srcId"],
    sourceInline: ["source"],
    codeBlock: ["language", "srcId"],
    taskList: ["srcId"],
    taskItem: ["checked"],
    heading: ["level", "srcId"],
    orderedList: ["srcId", "start", "type"],
    link: ["class", "href", "rel", "target", "title"],
  };
  for (const [type, names] of Object.entries(expected))
    assert.deepEqual(attributes(showcase, type), names, type);
  const node = (type: string, attrs: Record<string, unknown>) =>
    showcase.nodes[type].create(attrs);
  assert.deepEqual(
    { ...node("image", {}).attrs },
    {
      form: "md",
      src: null,
      alt: null,
      width: null,
      height: null,
    },
  );
  assert.equal(node("gameEmbed", {}).attrs.kind, "card");
  assert.equal(node("callout", {}).attrs.form, "container");
  assert.equal(node("region", {}).attrs.tag, "center");
  assert.equal(showcase.marks.spoiler.create().attrs.group, null);
});

test("srcId sits on every top-level block, is never rendered, never read from HTML, never kept on split", () => {
  const read = new Set<string>();
  for (const dialect of DIALECT_NAMES) {
    const schema = schemaOf(dialect);
    for (const type of Object.values(schema.nodes)) {
      const block = type.spec.group?.split(" ").includes("block") ?? false;
      assert.equal("srcId" in (type.spec.attrs ?? {}), block, type.name);
      if (!block) continue;
      const node = type.createAndFill({ srcId: "forged-7" });
      assert.ok(node, type.name);
      const dom = JSON.stringify(type.spec.toDOM?.(node));
      assert.doesNotMatch(dom, /forged-7|srcid/i, `${dialect} ${type.name}`);
      // A pasted element that carries one does not give it to the block.
      for (const rule of type.spec.parseDOM ?? []) {
        if (!("tag" in rule) || !rule.getAttrs) continue;
        const element = {
          getAttribute: (name: string) =>
            name.toLowerCase() === "srcid" ? "forged-7" : null,
          hasAttribute: (name: string) => name.toLowerCase() === "srcid",
          textContent: "",
          firstElementChild: null,
          children: [],
          classList: [],
          style: {},
          querySelector: () => null,
          querySelectorAll: () => [],
          closest: () => null,
        } as unknown as HTMLElement;
        const parsed = rule.getAttrs(element);
        if (!parsed) continue;
        assert.equal(parsed.srcId ?? null, null, type.name);
        read.add(type.name);
      }
    }
  }
  assert.ok(read.has("paragraph") && read.has("heading"), [...read].join());
  const extensions = resolveExtensions(extensionsFor("showcase"));
  const ids = getAttributesFromExtensions(extensions).filter(
    ({ name }) => name === "srcId",
  );
  assert.ok(ids.length > 0);
  for (const { attribute } of ids) {
    assert.equal(attribute.rendered, false);
    assert.equal(attribute.keepOnSplit, false);
  }
});

test("code takes other marks around it, so a spoiler covers it", () => {
  for (const dialect of ["review", "comment", "note"] as const) {
    const schema = schemaOf(dialect);
    const { code, spoiler, bold } = schema.marks;
    const marks = spoiler
      .create()
      .addToSet(bold.create().addToSet([code.create()]));
    assert.deepEqual(
      marks.map((mark) => mark.type.name).sort(),
      ["bold", "code", "spoiler"],
      dialect,
    );
    schema.text("x", marks).check();
    // A spoiler can lie over a code block, as `||...```...```...||` does.
    assert.ok(schema.nodes.codeBlock.allowsMarkType(spoiler), dialect);
    assert.equal(schema.nodes.codeBlock.allowsMarkType(bold), false, dialect);
  }
  // Without spoilers, a code block takes no mark at all.
  const caption = schemaOf("caption");
  for (const mark of Object.values(caption.marks))
    assert.equal(caption.nodes.codeBlock.allowsMarkType(mark), false);
});

test("a single-line dialect holds one block; the others hold several", () => {
  const thought = schemaOf("thought");
  const p = () => thought.nodes.paragraph.create(null, thought.text("oi"));
  thought.nodes.doc.createChecked(null, [p()]);
  thought.nodes.doc.createChecked(null, [
    thought.nodes.sourceBlock.create({ source: "oi\n\ntchau" }),
  ]);
  assert.throws(() => thought.nodes.doc.createChecked(null, [p(), p()]));
  assert.equal(thought.nodes.hardBreak, undefined);
  const bio = schemaOf("bio");
  const q = () => bio.nodes.paragraph.create(null, bio.text("oi"));
  bio.nodes.doc.createChecked(null, [q(), q()]);
});

test("links go only to http, https and mailto, and are not made while typing", () => {
  const link = extensionsFor("review").find(
    (extension) => extension.name === "link",
  ) as AnyExtension;
  const { isAllowedUri, autolink } = link.options as {
    isAllowedUri: (url: string, context: unknown) => boolean;
    autolink: boolean;
  };
  assert.equal(autolink, false);
  for (const url of ["https://x.com", "http://x.com", "mailto:a@x.com"])
    assert.equal(isAllowedUri(url, {}), true, url);
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,x",
    "ftp://x",
    "tel:1",
    "/u/ana",
  ])
    assert.equal(isAllowedUri(url, {}), false, url);
  for (const dialect of DIALECT_NAMES)
    assert.equal(schemaOf(dialect).marks.underline, undefined, dialect);
});

test("source atoms are text, written back as their source", () => {
  const schema = schemaOf("showcase");
  const html = "<table><tr><td>x</td></tr></table>";
  for (const type of ["sourceBlock", "sourceInline"]) {
    const node = schema.nodes[type].create({ source: html });
    const spec = schema.nodes[type].spec;
    const dom = spec.toDOM!(node) as readonly unknown[];
    // The source is a text child (a text node in the browser), not markup.
    assert.equal(dom[2], html, type);
    assert.equal(Object.values(dom[1] as object).includes(html), false, type);
    assert.equal(
      (spec.toText as (props: { node: PmNode }) => string)({ node }),
      html,
    );
    assert.equal(node.isAtom, true, type);
  }
});

test("atoms write themselves as their source", () => {
  const schema = schemaOf("showcase");
  const text = (type: string, attrs: Record<string, unknown>) =>
    (schema.nodes[type].spec.toText as (props: { node: PmNode }) => string)({
      node: schema.nodes[type].create(attrs),
    });
  assert.equal(text("mention", { username: "Ana_Silva" }), "@Ana_Silva");
  for (const [kind, written] of [
    ["card", "!game(hades)"],
    ["mini", "!game:mini(hades)"],
    ["grid", "!game:grid(hades)"],
    ["grid-auto", "!game:grid-auto(hades)"],
  ])
    assert.equal(text("gameEmbed", { kind, slugsRaw: "hades" }), written);
  assert.equal(
    gameEmbedSource({ kind: "grid", slugsRaw: "hades,  celeste+" }),
    "!game:grid(hades,  celeste+)",
  );
  assert.equal(
    spoilerImageSource({
      src: "https://e.com/a.png?x=1&y=2",
      alt: 'um "b" > c',
    }),
    '<spoilerimg src="https://e.com/a.png?x=1&amp;y=2" alt="um &quot;b&quot; &gt; c" />',
  );
  assert.equal(
    text("spoilerImage", { src: "https://e.com/a.png", alt: "x", width: 400 }),
    '<spoilerimg src="https://e.com/a.png" alt="x" width="400" />',
  );
});

/** The input rule's match, built as tiptap builds it from a finder's answer. */
function asMatch(found: InputRuleMatch, text: string) {
  const match = [found.text] as ExtendedRegExpMatchArray;
  match.index = found.index;
  match.input = text;
  if (found.replaceWith) match.push(found.replaceWith);
  return match;
}

test("typing the closing || covers what the pair holds", () => {
  for (const [text, covered] of [
    ["||x||", "x"],
    ["Antes ||um segredo||", "um segredo"],
    ["fim:||a|b||", "a|b"],
    ["|| com espaços ||", " com espaços "],
  ] as const)
    assert.equal(spoilerInputMatch(text)?.replaceWith, covered, text);
  for (const text of [
    "||||",
    "|| ||",
    "|||x||",
    "||x|||",
    "||x|",
    "x||",
    "||a||b",
  ])
    assert.equal(spoilerInputMatch(text), null, text);

  // The rule on a document: the bars go and the words are covered.
  const schema = schemaOf("comment");
  const typed = "Antes ||um segredo||";
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, schema.text(typed)),
  ]);
  const state = EditorState.create({ schema, doc });
  const [rule] = getExtensionField<() => InputRule[]>(
    Spoiler,
    "addInputRules",
    {
      name: Spoiler.name,
      options: Spoiler.options,
      storage: Spoiler.storage,
      editor: undefined,
      type: schema.marks.spoiler,
    },
  )();
  const transaction = state.tr;
  const found = spoilerInputMatch(typed)!;
  rule.handler({
    state: createChainableState({ state, transaction }),
    range: { from: 1 + found.index, to: 1 + typed.length },
    match: asMatch(found, typed),
    commands: {} as never,
    chain: (() => undefined) as never,
    can: (() => undefined) as never,
  });
  const paragraph = transaction.doc.firstChild!;
  assert.equal(paragraph.textContent, "Antes um segredo");
  assert.deepEqual(
    paragraph.content.content.map((child) => [
      child.text,
      child.marks.map((mark) => mark.type.name),
    ]),
    [
      ["Antes ", []],
      ["um segredo", ["spoiler"]],
    ],
  );
  // Nothing typed after it is covered.
  assert.equal(schema.marks.spoiler.spec.inclusive, false);
});

test("a picture typed in Markdown needs an https address", () => {
  const match = IMAGE_INPUT.exec("veja ![capa](https://e.com/a.png)");
  assert.deepEqual(match?.slice(2, 4), ["capa", "https://e.com/a.png"]);
  for (const text of [
    "![capa](http://e.com/a.png)",
    "![capa](javascript:alert(1))",
    '![capa](https://e.com/a.png "título")',
  ])
    assert.equal(IMAGE_INPUT.exec(text), null, text);
});
