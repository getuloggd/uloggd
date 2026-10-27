import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  FORMAT_IDS,
  formatGuide,
  formatIds,
  formatSource,
  type FormatId,
} from "@/components/shared/rich-text/format-help.ts";
import { FormatHelpBody } from "@/components/shared/rich-text/format-help-body.tsx";
import { CompactField } from "@/components/shared/rich-text/compact-field.tsx";
import { EmojiInput } from "@/components/shared/rich-text/emoji-input.tsx";
import { FormatHelpButton } from "@/components/shared/rich-text/format-help-button.tsx";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text.tsx";
import {
  TOOL_SHORTCUTS,
  toolbarFor,
  toolsOf,
} from "@/components/shared/rich-text/toolbar-tools.ts";
import type { UiLang } from "@/shared/i18n/ui-text.ts";
import { compactRehypePlugins } from "@/shared/text/markdown/compact.ts";
import {
  DIALECT_NAMES,
  DIALECTS,
  dialectLimit,
  type DialectName,
} from "@/shared/text/markdown/dialects.ts";
import {
  rehypePlugins,
  reviewRehypePlugins,
} from "@/shared/text/markdown/pipeline.ts";
import {
  readText,
  sanitized,
  type HastNode,
} from "@/shared/text/markdown/reading.ts";
import { rehypeEmoji } from "@/shared/text/rehype-emoji.ts";

/**
 * The formatting guide behind a rich text field's "?" button
 * (docs/architecture/rich-text.md, section 3, "The formatting guide") lists
 * what the field's page draws, read from its dialect. These hold it to the
 * page itself: every format's sample, in each language, is read as the
 * page reads it (`readText`, then its sanitizer), in every dialect, and the
 * format is listed exactly where the page draws it; what it leaves out, and
 * the tags its last line names, do on each page what that line says (shown
 * as typed, or only their text). A dialect or a sanitizer that changes
 * what a page draws fails here until the guide follows.
 */

const LANGS: UiLang[] = ["pt-BR", "en", "es"];
// By its code point, so the character itself is never in the repository
// (a formatter writes an escape out as the character).
const EM_DASH = String.fromCharCode(0x2014);

function some(node: HastNode, test: (node: HastNode) => boolean): boolean {
  return test(node) || (node.children ?? []).some((child) => some(child, test));
}

const element =
  (tag: string, properties: Record<string, unknown> = {}) =>
  (node: HastNode) =>
    node.type === "element" &&
    node.tagName === tag &&
    Object.entries(properties).every(([name, value]) =>
      value === undefined
        ? node.properties?.[name] === undefined
        : String(node.properties?.[name]) === String(value),
    );

/** Inline code: a `code` that is no code block's. */
function inlineCode(node: HastNode): boolean {
  if (node.type === "element" && node.tagName === "pre") return false;
  if (node.type === "element" && node.tagName === "code") return true;
  return (node.children ?? []).some(inlineCode);
}

/**
 * What the page draws for each format, read off its sanitized tree. The
 * emoji and YouTube are the renderers' own components, held apart below.
 */
const DRAWN: Record<
  Exclude<FormatId, "emoji" | "youtube">,
  (tree: HastNode) => boolean
> = {
  bold: (tree) => some(tree, element("strong")),
  italic: (tree) => some(tree, element("em")),
  strikethrough: (tree) => some(tree, element("del")),
  code: inlineCode,
  spoiler: (tree) => some(tree, element("spoiler")),
  link: (tree) => some(tree, element("a")),
  mention: (tree) => some(tree, element("mention")),
  html: (tree) =>
    ["sup", "sub", "kbd"].every((tag) => some(tree, element(tag))),
  // The number's link to the note, which only a footnote's reading draws.
  footnote: (tree) =>
    some(
      tree,
      (node) =>
        element("a")(node) && node.properties?.dataFootnoteRef !== undefined,
    ),
  heading: (tree) => some(tree, element("h1")),
  quote: (tree) => some(tree, element("blockquote")),
  ul: (tree) => some(tree, element("ul")),
  ol: (tree) => some(tree, element("ol")),
  checklist: (tree) => some(tree, element("input", { type: "checkbox" })),
  codeblock: (tree) => some(tree, element("pre")),
  hr: (tree) => some(tree, element("hr")),
  table: (tree) => some(tree, element("table")),
  alert: (tree) => some(tree, element("alert-box")),
  details: (tree) => some(tree, element("details")),
  image: (tree) => some(tree, element("img")),
  imagesize: (tree) =>
    some(
      tree,
      (node) =>
        element("img")(node) && String(node.properties?.width) === "300",
    ),
  spoilerimage: (tree) => some(tree, element("spoilerimg")),
  game: (tree) => some(tree, element("game-card", { variant: undefined })),
  gamemini: (tree) => some(tree, element("game-card", { variant: "mini" })),
  gamegrid: (tree) => some(tree, element("game-grid", { auto: undefined })),
  gamegridauto: (tree) => some(tree, element("game-grid", { auto: "true" })),
  center: (tree) => some(tree, element("center")),
  lang: (tree) => ["pt", "en", "es"].every((tag) => some(tree, element(tag))),
  theme: (tree) => ["dark", "light"].every((tag) => some(tree, element(tag))),
  desktop: (tree) => some(tree, element("desktop")),
  mobile: (tree) => some(tree, element("mobile")),
};

const pageOf = (text: string, dialect: DialectName) =>
  sanitized(readText(text, dialect).tree, dialect);

/**
 * Where a page draws what its dialect says it does not, so the guide,
 * which follows the dialect, leaves the format out. The test after the
 * next fails once a fault is mended, so its entry goes.
 */
const PAGE_FAULTS: Array<{
  dialects: DialectName[];
  id: keyof typeof DRAWN;
  why: string;
}> = [
  {
    dialects: ["note", "review"],
    id: "imagesize",
    why: "`dialects.ts` says the review drops a picture's size (`imageSize: false`), and its bar offers no sized picture, but `reviewSanitizeSchema` keeps `width` and `height` through the default schema's attributes for every tag, and `MarkdownContent` sizes the picture from them",
  },
];

const faulty = (dialect: DialectName, id: FormatId) =>
  PAGE_FAULTS.some(
    (fault) => fault.id === id && fault.dialects.includes(dialect),
  );

test("the guide lists a format exactly where the field's page draws it, in every dialect", () => {
  const failures: string[] = [];
  for (const dialect of DIALECT_NAMES) {
    const listed = new Set(formatIds(dialect));
    for (const [id, drawn] of Object.entries(DRAWN) as [
      keyof typeof DRAWN,
      (tree: HastNode) => boolean,
    ][])
      for (const lang of LANGS) {
        const { source } = formatSource(id, lang, dialect);
        const page = drawn(pageOf(source, dialect));
        if (page !== listed.has(id) && !faulty(dialect, id))
          failures.push(
            `${dialect}: ${id} (${lang}) is ${listed.has(id) ? "listed" : "left out"} but the page ${page ? "draws" : "does not draw"} ${JSON.stringify(source)}`,
          );
      }
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
  // Every format the guide knows is held here or below.
  assert.deepEqual(
    [...FORMAT_IDS].sort(),
    [...Object.keys(DRAWN), "emoji", "youtube"].sort(),
  );
});

/** The page's text, its text nodes in order. */
function textOf(node: HastNode): string {
  return node.type === "text"
    ? (node.value ?? "")
    : (node.children ?? []).map(textOf).join("");
}

/** The elements a page draws, by tag. */
function tagsOf(node: HastNode, tags = new Set<string>()) {
  if (node.type === "element" && node.tagName) tags.add(node.tagName);
  for (const child of node.children ?? []) tagsOf(child, tags);
  return tags;
}

const squash = (text: string) => text.replace(/\s+/g, "");

/** A list item's marker, which a page that draws the list does not show. */
const LIST_MARKER = /^\s*(?:[-*+]|\d+\.)\s+/gm;

/**
 * A sample without its marks: the text a full page keeps of what it does
 * not draw (its tags, a callout's fences, a table's pipes and rule, a list's
 * markers and a task's box).
 */
const textLeft = (sample: string) =>
  sample
    .replace(/<[^>]*>/g, "")
    .replace(/^:::\w*$/gm, "")
    .replace(/^\|(?:\s*-+\s*\|)+$/gm, "")
    .replace(/\|/g, "")
    .replace(LIST_MARKER, "")
    .replace(/^\[[ x]\]\s/gm, "");

/** Formatting no page draws, beyond the guide's own samples. */
const OTHER = ["<u>sublinhado</u>", "<mark>marcado</mark>"];

test("what the guide leaves out does what its last line says, in every dialect", () => {
  const failures: string[] = [];
  for (const dialect of DIALECT_NAMES) {
    const listed = new Set(formatIds(dialect));
    const compact = DIALECTS[dialect].renderer === "compact";
    const rest = formatGuide(dialect, "compact", "pt-BR", null).notes.at(-1)!;
    // The last line's own examples are read too.
    const named = [...rest.matchAll(/<(\w+)>/g)].map(
      ([, tag]) => `<${tag}>texto</${tag}>`,
    );
    assert.equal(named.length > 0, !compact, rest);
    const samples = new Set([
      ...FORMAT_IDS.filter(
        (id) => !listed.has(id) && !faulty(dialect, id),
      ).flatMap((id) =>
        LANGS.map((lang) => formatSource(id, lang, dialect).source),
      ),
      ...OTHER,
      ...named,
    ]);
    // A page may carry the text in paragraphs and line breaks, and in a
    // link or a list where it lists them (a task list in a comment is a
    // list whose boxes stay as typed).
    const carriers = new Set([
      "p",
      "br",
      ...(listed.has("link") ? ["a"] : []),
      ...(listed.has("ul") ? ["ul", "li"] : []),
      ...(listed.has("ol") ? ["ol", "li"] : []),
    ]);
    for (const sample of samples) {
      const page = pageOf(sample, dialect);
      const tags = tagsOf(page);
      const drawn = [...tags].filter((tag) => !carriers.has(tag));
      // A compact page shows the rest as typed; a full one keeps its text.
      const expected = compact
        ? tags.has("li")
          ? sample.replace(LIST_MARKER, "")
          : sample
        : textLeft(sample);
      if (drawn.length || squash(textOf(page)) !== squash(expected))
        failures.push(
          `${dialect}: ${JSON.stringify(sample)} draws ${drawn.join(", ") || "no format"} and shows ${JSON.stringify(textOf(page))}`,
        );
    }
  }
  assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
});

test("the showcase's HTML names the tags its page keeps and the review's drops", () => {
  const html = formatGuide("showcase", "full", "pt-BR", null)
    .groups.flatMap((group) => group.entries)
    .find((entry) => entry.id === "html");
  assert.ok(html?.hint);
  const tags = [...`${html.source} ${html.hint}`.matchAll(/<(\w+)>/g)].map(
    ([, tag]) => tag,
  );
  assert.deepEqual(tags, ["sup", "sub", "kbd", "b", "i", "ins", "s", "q"]);
  for (const tag of tags) {
    const sample = `a <${tag}>texto</${tag}> b`;
    assert.ok(some(pageOf(sample, "showcase"), element(tag)), tag);
    for (const dialect of ["review", "note"] as const)
      assert.ok(!some(pageOf(sample, dialect), element(tag)), dialect + tag);
  }
});

test("each page fault the guide sets aside is still there", () => {
  for (const { dialects, id, why } of PAGE_FAULTS)
    for (const dialect of dialects) {
      assert.ok(!formatIds(dialect).includes(id), `${dialect} lists ${id}`);
      assert.ok(
        DRAWN[id](pageOf(formatSource(id, "pt-BR", dialect).source, dialect)),
        `${dialect} ${id} agrees with its page now (${why}): take it out of PAGE_FAULTS`,
      );
    }
});

test("the emoji are every field's, and a YouTube address a player on the showcase's page alone", async () => {
  // Every renderer draws the emoji in the text as Twemoji.
  for (const plugins of [
    compactRehypePlugins,
    rehypePlugins,
    reviewRehypePlugins,
  ] as unknown as unknown[][])
    assert.ok(plugins.includes(rehypeEmoji));
  for (const dialect of DIALECT_NAMES) {
    assert.ok(formatIds(dialect).includes("emoji"), dialect);
    assert.equal(
      formatIds(dialect).includes("youtube"),
      DIALECTS[dialect].renderer === "showcase",
      dialect,
    );
  }
  // `MarkdownContent` turns a YouTube address into its player in the
  // showcase's variant only.
  const content = await readFile(
    "src/components/shared/markdown/markdown-content.tsx",
    "utf8",
  );
  assert.equal(
    content.match(/variant === "showcase" \? youtubeId\(href\) : null/g)
      ?.length,
    2,
  );
});

test("the keys listed are the field's own: the formats' everywhere, the long editor's where its bar has the tool", async () => {
  // The compact field and the long editor take these four
  // (`SourceShortcuts`), each where the page draws the format.
  const fieldKeys = await readFile(
    "src/components/shared/rich-text/extensions/source-shortcuts.ts",
    "utf8",
  );
  for (const [id, format] of [
    ["bold", "strong"],
    ["italic", "emphasis"],
    ["code", "code"],
    ["strikethrough", "strike"],
  ] as const)
    assert.match(
      fieldKeys,
      new RegExp(`"${TOOL_SHORTCUTS[id]}": run\\("${format}"`),
      id,
    );
  const keysOf = (dialect: DialectName, surface: "compact" | "full") =>
    Object.fromEntries(
      formatGuide(dialect, surface, "pt-BR", null)
        .groups.flatMap((group) => group.entries)
        .filter((entry) => entry.keys)
        .map((entry) => [entry.id, entry.keys]),
    );
  assert.deepEqual(keysOf("comment", "compact"), {
    bold: "Ctrl+B",
    italic: "Ctrl+I",
    strikethrough: "Ctrl+Shift+X",
    code: "Ctrl+E",
  });
  assert.deepEqual(keysOf("bio", "compact"), {
    bold: "Ctrl+B",
    italic: "Ctrl+I",
    strikethrough: "Ctrl+Shift+X",
  });
  // A note is a compact field: no link or list keys, though its page draws
  // links and lists.
  assert.equal(keysOf("note", "compact").link, undefined);
  assert.equal(keysOf("note", "compact").ul, undefined);
  // The long editor's own keys, where its bar offers the tool: the review's
  // bar has no code block, so Ctrl+Shift+C is not the review's.
  for (const dialect of ["review", "showcase"] as const) {
    const keys = keysOf(dialect, "full");
    const tools = toolsOf(toolbarFor(dialect));
    for (const tool of ["link", "ul", "ol", "codeblock"] as const)
      assert.equal(
        keys[tool] !== undefined,
        tools.includes(tool),
        `${dialect} ${tool}`,
      );
  }
  assert.equal(keysOf("review", "full").link, "Ctrl+K");
  assert.equal(keysOf("showcase", "full").codeblock, "Ctrl+Shift+C");
  assert.equal(keysOf("review", "full").codeblock, undefined);
  // On an Apple keyboard, as the Studio's shortcut list writes them.
  const apple = formatGuide("showcase", "full", "en", null, true);
  assert.deepEqual(
    Object.fromEntries(
      apple.groups
        .flatMap((group) => group.entries)
        .filter((entry) => entry.keys)
        .map((entry) => [entry.id, entry.keys]),
    ),
    {
      bold: "⌘B",
      italic: "⌘I",
      strikethrough: "⌘Shift+X",
      code: "⌘E",
      link: "⌘K",
      ul: "⌘Shift+L",
      ol: "⌘Shift+O",
      codeblock: "⌘Shift+C",
    },
  );
  assert.ok(
    apple.notes.includes(
      "On a computer, ⌘] and ⌘[ indent and outdent the selected lines.",
    ),
  );
  assert.ok(
    formatGuide("showcase", "full", "en", null).notes.includes(
      "On a computer, Ctrl+] and Ctrl+[ indent and outdent the selected lines.",
    ),
  );
  // The notes show on a phone too, where the keys' chips are hidden, so a
  // note naming a key says it is the computer's, in every language.
  const computer = {
    "pt-BR": "No computador, ",
    en: "On a computer, ",
    es: "En el ordenador, ",
  } as const;
  let keyed = 0;
  for (const dialect of DIALECT_NAMES)
    for (const surface of ["compact", "full"] as const)
      for (const lang of ["pt-BR", "en", "es"] as const)
        for (const note of formatGuide(dialect, surface, lang, null).notes)
          if (/\b(?:Tab|Enter|Ctrl)\b|⌘/.test(note)) {
            keyed += 1;
            assert.ok(note.startsWith(computer[lang]), `${dialect}: ${note}`);
          }
  assert.ok(keyed > 0);
});

test("the limit is said as the field counts it", () => {
  const notes = (dialect: DialectName, limit: number | null, lang: UiLang) =>
    formatGuide(dialect, "compact", lang, limit).notes;
  assert.ok(
    notes("comment", 500, "pt-BR").includes(
      "Até 500 caracteres; espaços e linhas em branco no começo e no fim não contam.",
    ),
  );
  assert.ok(
    formatGuide("review", "full", "pt-BR", 5000).notes.includes(
      "Até 5.000 caracteres; um emoji conta como 2 ou mais.",
    ),
  );
  assert.ok(
    notes("caption", dialectLimit("caption", "shot"), "en").includes(
      "Up to 2,200 characters; spaces and blank lines at the start and the end do not count.",
    ),
  );
  // No limit, no line about one; a single line says so.
  assert.ok(!notes("caption", null, "pt-BR").some((note) => /Até/.test(note)));
  assert.ok(notes("thought", 100, "es").includes("Una sola línea."));
  assert.ok(!notes("bio", 500, "es").includes("Una sola línea."));
});

test("the guide's dialog lists exactly the dialect's formats, in the three languages, with no em dash", async () => {
  // The compact renderer's chunk, as the browser would have it by the time
  // a look is drawn.
  await loadRichText();
  const seen = new Map<UiLang, string>();
  for (const dialect of DIALECT_NAMES)
    for (const lang of LANGS) {
      const surface =
        DIALECTS[dialect].renderer === "showcase" || dialect === "review"
          ? "full"
          : "compact";
      const limit = dialectLimit(dialect, "drawer") ?? dialectLimit(dialect);
      const markup = renderToStaticMarkup(
        createElement(FormatHelpBody, { dialect, surface, lang, limit }),
      );
      const listed = [...markup.matchAll(/ data-format="([\w-]+)"/g)].map(
        (match) => match[1],
      );
      const guide = formatGuide(dialect, surface, lang, limit);
      assert.deepEqual(
        [...listed].sort(),
        [...formatIds(dialect)].sort(),
        `${dialect} ${lang}`,
      );
      for (const entry of guide.groups.flatMap((group) => group.entries)) {
        assert.ok(entry.name.trim(), `${dialect} ${entry.id} has no name`);
        assert.ok(
          entry.shown !== null || entry.look,
          `${dialect} ${entry.id} shows nothing`,
        );
      }
      for (const note of guide.notes)
        assert.ok(
          markup.includes(
            note
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;"),
          ),
          note,
        );
      assert.ok(!markup.includes(EM_DASH), `${dialect} ${lang}`);
      assert.doesNotMatch(markup, />(?:undefined|null)</);
      seen.set(lang, (seen.get(lang) ?? "") + markup);
    }
  // Each language its own words.
  assert.match(seen.get("pt-BR")!, /Você escreve/);
  assert.match(seen.get("en")!, /You type/);
  assert.match(seen.get("es")!, /Escribes/);
  assert.match(seen.get("pt-BR")!, />Negrito</);
  assert.match(seen.get("en")!, />Bold</);
  assert.match(seen.get("es")!, />Negrita</);
  for (const [lang, markup] of seen)
    if (lang !== "pt-BR")
      assert.doesNotMatch(markup, /Você|não|Título da seção/, lang);
});

test("a look is the page's own drawing, shut to the pointer and the keyboard", async () => {
  await loadRichText();
  const markup = renderToStaticMarkup(
    createElement(FormatHelpBody, {
      dialect: "comment",
      surface: "compact",
      lang: "pt-BR",
      limit: 500,
    }),
  );
  // Bold, drawn by `RichText` (its `data-rich-text` div), inside an inert box.
  const bold = /<li data-format="bold"[\s\S]*?<\/li>/.exec(markup)?.[0] ?? "";
  assert.match(bold, /<code[^>]*>\*\*negrito\*\*<\/code>/);
  assert.match(
    bold,
    /<div inert="" [^>]*><div data-rich-text=""[^>]*><p><strong>negrito<\/strong><\/p><\/div><\/div>/,
  );
  assert.match(bold, /<kbd[^>]*>Ctrl\+B<\/kbd>/);
  // Every key is a keyboard's: none under a finger, where there is none to
  // press it, and each on a computer.
  const keys = [...markup.matchAll(/<kbd class="([^"]*)"/g)];
  assert.ok(keys.length >= 4);
  for (const [, classes] of keys) {
    assert.ok(classes.split(" ").includes("pointer-coarse:hidden"), classes);
    assert.ok(!/(?:^| )(?:hidden|pointer-fine:\S+)(?: |$)/.test(classes));
  }
  // The emoji's look is the emoji the field writes, as Twemoji.
  const emoji = /<li data-format="emoji"[\s\S]*?<\/li>/.exec(markup)?.[0] ?? "";
  assert.match(emoji, /<code[^>]*>:fire:<\/code>/);
  assert.match(emoji, /class="twemoji"/);
  // A comment's page draws no heading, link or picture: none is listed.
  assert.doesNotMatch(markup, /data-format="(?:heading|link|image)"/);
});

test("a group's title heads its formats, and the columns' heads are the quietest line", async () => {
  // "Texto" was the small label (11px semibold muted) under "Você escreve /
  // Fica assim" (11px muted): the two differed by their weight alone, and
  // the group's title read as a third line of the heads (2026-10-26).
  await loadRichText();
  const markup = renderToStaticMarkup(
    createElement(FormatHelpBody, {
      dialect: "comment",
      surface: "compact",
      lang: "pt-BR",
      limit: 500,
    }),
  );
  const classes = (pattern: RegExp) =>
    (pattern.exec(markup)?.[1] ?? "").split(" ").filter(Boolean);
  const size = (list: string[]) =>
    Number(list.find((one) => /^text-\d+$/.test(one))?.slice(5));
  const heads = classes(
    /<div aria-hidden="true" class="([^"]*)"><span>Você escreve</,
  );
  const title = classes(/<h3 id="[^"]*" class="([^"]*)">Texto</);
  const name = classes(/<strong class="([^"]*)">Negrito</);
  // The heads: small, muted, in the text's weight.
  assert.ok(heads.includes("text-muted"), heads.join(" "));
  assert.ok(!heads.some((one) => /^font-/.test(one)), heads.join(" "));
  // The group's title: in the text's colour, semibold, larger than the
  // names of the formats it heads, and so than the heads.
  for (const wanted of ["text-fg", "font-semibold"])
    assert.ok(title.includes(wanted), title.join(" "));
  assert.ok(!title.includes("uppercase"), title.join(" "));
  assert.ok(size(title) > size(name), `${size(title)} > ${size(name)}`);
  assert.ok(size(name) > size(heads), `${size(name)} > ${size(heads)}`);
});

test("the guide promises coloured code only where the page colours it", async () => {
  const read = (file: string) =>
    readFile(`src/components/shared/${file}`, "utf8");
  // The compact renderer draws a fenced block through `CodeBlock`, with the
  // fence's language, and the block loads the highlighter for it.
  assert.match(
    await read("rich-text/rich-text.tsx"),
    /return <CodeBlock code=\{[^}]*\} language=\{language\} \/>;/,
  );
  assert.match(
    await read("rich-text/code-block.tsx"),
    /import\("@\/shared\/text\/markdown\/highlight"\)/,
  );
  // `MarkdownContent` draws its code as read: no block of its own, no
  // highlighter, none among its plugins.
  const content = await read("markdown/markdown-content.tsx");
  assert.doesNotMatch(content, /^\s*(?:pre|code): /m);
  assert.doesNotMatch(content, /CodeBlock|highlight|lowlight|hljs/i);
  for (const plugins of [rehypePlugins, reviewRehypePlugins] as unknown as (
    { name?: string } | [{ name?: string }, unknown]
  )[][])
    for (const plugin of plugins) {
      const named = Array.isArray(plugin) ? plugin[0] : plugin;
      assert.doesNotMatch(named.name ?? "", /highlight|lowlight/i);
    }

  const codeblock = (dialect: DialectName, lang: UiLang) =>
    formatGuide(dialect, "full", lang, null)
      .groups.flatMap((group) => group.entries)
      .find((entry) => entry.id === "codeblock");
  for (const dialect of DIALECT_NAMES)
    for (const lang of LANGS) {
      const entry = codeblock(dialect, lang);
      if (!formatIds(dialect).includes("codeblock")) {
        assert.equal(entry, undefined);
        continue;
      }
      assert.ok(entry);
      const colours = DIALECTS[dialect].renderer === "compact";
      // The line on colours, and a language after the fence, together and
      // only where the page colours by it.
      assert.equal(entry.hint !== null, colours, `${dialect} ${lang}`);
      assert.equal(/^```\w/.test(entry.source), colours, `${dialect} ${lang}`);
      if (entry.hint) {
        const [, name] = /^```(\w+)/.exec(entry.source)!;
        assert.ok(entry.hint.includes(` ${name} `), entry.hint);
      }
    }
  assert.deepEqual(
    DIALECT_NAMES.filter((dialect) => codeblock(dialect, "pt-BR")?.hint),
    ["comment", "caption"],
  );

  // A comment's look is its page's block, the language handed to it, so it
  // is coloured as the page colours it once the highlighter has come.
  await loadRichText();
  const markup = renderToStaticMarkup(
    createElement(FormatHelpBody, {
      dialect: "comment",
      surface: "compact",
      lang: "en",
      limit: 500,
    }),
  );
  const block =
    /<li data-format="codeblock"[\s\S]*?<\/li>/.exec(markup)?.[0] ?? "";
  assert.match(
    block,
    /<div inert=""[^>]*><div data-rich-text=""[^>]*><pre [^>]*><code class="language-js">const score = 10;\n<\/code><\/pre>/,
  );
  assert.match(block, /colours the code/);
});

test("a wide look sits under what to type, with the dialog's whole width", async () => {
  // The page's table is at least 320px wide, more than half the dialog on
  // a 390px phone (168px) or on a computer (223px), where it was cut.
  const content = await readFile(
    "src/components/shared/markdown/styles/content.css",
    "utf8",
  );
  const least = Number(
    /\.markdown-body table \{[^}]*min-width: (\d+)px/.exec(content)?.[1],
  );
  assert.ok(least > 223, `${least}`);
  const wide = (dialect: DialectName) =>
    formatGuide(dialect, "full", "pt-BR", null)
      .groups.flatMap((group) => group.entries)
      .filter((entry) => entry.wide)
      .map((entry) => entry.id);
  assert.deepEqual(wide("showcase"), ["table"]);
  for (const dialect of DIALECT_NAMES)
    if (dialect !== "showcase") assert.deepEqual(wide(dialect), [], dialect);

  const markup = renderToStaticMarkup(
    createElement(FormatHelpBody, {
      dialect: "showcase",
      surface: "full",
      lang: "pt-BR",
      limit: 10_000,
    }),
  );
  const pairs = [
    ...markup.matchAll(
      /<li data-format="([\w-]+)"[\s\S]*?<div class="(grid min-w-0 items-start [^"]*)"><code/g,
    ),
  ];
  assert.equal(pairs.length, formatIds("showcase").length);
  for (const [, id, classes] of pairs)
    assert.equal(
      classes.split(" ").includes("grid-cols-1"),
      id === "table",
      `${id}: ${classes}`,
    );

  // On a 320px phone the whole width is 280px (the body's 20px each side),
  // less than the page's table, and an inert look cannot scroll its wrap:
  // the guide's table takes the width there is, marked important to beat
  // the renderer's unlayered rule, and only the wide look does.
  const button = await readFile(
    "src/components/shared/rich-text/format-help-button.tsx",
    "utf8",
  );
  assert.match(button, /overscroll-contain px-5 /);
  assert.ok(320 - 2 * 20 < least);
  const looks = [
    ...markup.matchAll(
      /<li data-format="([\w-]+)"(?:(?!<\/li>)[\s\S])*?<div inert="" class="([^"]*)"/g,
    ),
  ];
  assert.ok(looks.some(([, id]) => id === "table"));
  for (const [, id, classes] of looks)
    assert.equal(
      classes.split(" ").includes("[&amp;_table]:min-w-0!"),
      id === "table",
      `${id}: ${classes}`,
    );
});

test("every rich text field has the button beside its emoji button, and a plain line has none", async () => {
  // The compact field's corner: the guide, then the emoji, both off until
  // the page comes alive, with room left for the two in the frame.
  for (const dialect of DIALECT_NAMES) {
    const field = renderToStaticMarkup(
      createElement(CompactField, {
        id: "field",
        value: "",
        onChange: () => {},
        dialect,
        lang: "pt-BR",
      }),
    );
    assert.match(
      field,
      /<div class="absolute right-1 bottom-1 flex items-center gap-0\.5"><button[^>]* disabled=""[^>]* aria-label="Formatação aceita"[^>]*>[\s\S]*?<\/button><button[^>]* disabled=""[^>]* aria-label="Inserir emoji"/,
      dialect,
    );
    assert.match(field, /\bpr-18 pointer-coarse:pr-22\b/, dialect);
  }
  // The one-line plain inputs (a review's title, the play bar's line)
  // take no formatting, so they keep the emoji button alone.
  const line = renderToStaticMarkup(
    createElement(EmojiInput, {
      lang: "pt-BR",
      value: "Um título",
      onChange: () => {},
    }),
  );
  assert.match(line, /aria-label="Inserir emoji"/);
  assert.doesNotMatch(line, /Formatação aceita/);
  // The long editor's bar: the guide, then the emoji, as in the compact
  // field's corner (`settings-controls.test.mts` holds them at the bar's
  // end, outside the row that scrolls).
  const bar = await readFile(
    "src/components/shared/rich-text/full-editor-toolbar.tsx",
    "utf8",
  );
  assert.match(
    bar,
    /<FormatHelpButton\s+dialect=\{dialect\}\s+surface="full"\s+lang=\{lang\}\s+limit=\{limit\}[\s\S]*?\/>\s*<EmojiButton\b/,
  );
  assert.equal(bar.match(/<FormatHelpButton\b/g)?.length, 1);
  assert.equal(bar.match(/<EmojiButton\b/g)?.length, 1);
  assert.match(
    await readFile("src/components/shared/rich-text/full-editor.tsx", "utf8"),
    /<FullEditorToolbar[^>]*\slimit=\{limit\}/,
  );
});

test("the button is named in the three languages and is off until the page comes alive", () => {
  for (const [lang, label] of [
    ["pt-BR", "Formatação aceita"],
    ["en", "Accepted formatting"],
    ["es", "Formato aceptado"],
  ] as const) {
    const markup = renderToStaticMarkup(
      createElement(FormatHelpButton, {
        dialect: "comment",
        surface: "compact",
        lang,
        limit: 500,
        disabled: true,
      }),
    );
    assert.match(
      markup,
      new RegExp(`<button[^>]* aria-label="${label}"[^>]*>`),
      lang,
    );
    assert.match(markup, / disabled=""/);
    assert.match(markup, /data-format-help-button=""/);
    // No native title: the site's Tooltip says it.
    assert.doesNotMatch(markup, / title="/);
  }
});
