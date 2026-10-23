import remarkBreaks from "remark-breaks";
import remarkParse from "remark-parse";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { unified, type Processor } from "unified";
import { SKIP, visit } from "unist-util-visit";
import { rehypeEmoji } from "@/shared/text/rehype-emoji";
import { DIALECTS, dialectHas, type DialectName } from "./dialects";
import { mentionPattern } from "./mentions";
import {
  coverSpoilers,
  rehypeSpoilerMarks,
  restoreCode,
  shieldCode,
} from "./spoiler-syntax";

/**
 * How the compact dialects (comment, caption, bio, thought) are read
 * (docs/architecture/rich-text.md, section 6): the steps the compact renderer
 * (`RichText`, phase 2) draws a text with, kept here beside `pipeline.ts` so
 * the rich text codec reads a comment exactly as the page will, and the
 * renderer has nothing to invent.
 *
 * The author's `<` is text, so nothing the author types is HTML; the only
 * HTML left is the renderer's own spoiler tags (`coverSpoilers`), which
 * `rehypeSpoilerMarks` turns into marks before every other raw node is
 * dropped. That is why inline HTML is read in a dialect with spoilers even
 * though `DIALECTS` lists it among the disabled constructs: a spoiler's tags
 * are HTML, and the author's `<` never reaches the parser as one. The other
 * disabled constructs stay text, as the audit reads them
 * (`scripts/maintenance/audit-rich-text.mts`).
 */

type UnistNode = {
  type: string;
  value?: string;
  children?: UnistNode[];
  data?: Record<string, unknown>;
  position?: { start?: { offset?: number }; end?: { offset?: number } };
};

// A `<` the author typed and did not escape (`\<` is already text).
const AUTHOR_LT = /(?<!(?:^|[^\\])(?:\\\\)*\\)</g;

/**
 * micromark drops a byte order mark (U+FEFF) that opens the text and counts
 * its offsets without it: what to add to an offset to point into the text.
 */
export const markOffset = (text: string) =>
  text.charCodeAt(0) === 0xfeff ? 1 : 0;

const codeFinders = new Map<DialectName, Processor>();

/**
 * Where the text's code is, as Markdown reads it (a fence longer than three
 * backticks included, which the spoiler shield does not follow).
 */
function codeRanges(text: string, dialect: DialectName) {
  let finder = codeFinders.get(dialect);
  if (!finder) {
    finder = unified()
      .use(remarkParse)
      .use(remarkCompactSyntax, dialect)
      .freeze() as unknown as Processor;
    codeFinders.set(dialect, finder);
  }
  const ranges: Array<[number, number]> = [];
  const shift = markOffset(text);
  visit(finder.parse(text) as never, (node: UnistNode) => {
    if (node.type !== "code" && node.type !== "inlineCode") return;
    const from = node.position?.start?.offset;
    const to = node.position?.end?.offset;
    if (from !== undefined && to !== undefined)
      ranges.push([from + shift, to + shift]);
  });
  return ranges;
}

/** The text before parsing: author HTML as text, spoilers covered. */
export function processCompactContent(text: string, dialect: DialectName) {
  const code = codeRanges(text, dialect);
  const escaped = text.replace(AUTHOR_LT, (lt, at: number) =>
    code.some(([from, to]) => at >= from && at < to) ? lt : "&lt;",
  );
  const { shielded, code: pieces } = shieldCode(escaped);
  let result = shielded;
  if (dialectHas(dialect, "spoiler")) result = coverSpoilers(result, pieces);
  return restoreCode(result, pieces);
}

/**
 * How many blank-line spacers a run of whitespace between two blocks makes:
 * a line with only spaces counts as blank, and a run of n line breaks is
 * n - 2 spacers, as `processContent` turns them into `<br />` for the full
 * renderers. The compact renderer counts them the same way, on the tree.
 */
export function blankLineSpacers(gap: string) {
  let spacers = 0;
  for (const run of gap.replace(/^[^\S\n]+$/gm, "").matchAll(/\n+/g))
    spacers += Math.max(0, run[0].length - 2);
  return spacers;
}

/** The micromark constructs a dialect leaves as text (section 6). */
export function compactDisabledConstructs(dialect: DialectName) {
  const spoilers = dialectHas(dialect, "spoiler");
  return DIALECTS[dialect].disabledConstructs.filter(
    (name) => !(spoilers && name === "htmlText"),
  );
}

function remarkCompactSyntax(this: { data(): object }, dialect: DialectName) {
  const data = this.data() as { micromarkExtensions?: object[] };
  (data.micromarkExtensions ??= []).push({
    disable: { null: compactDisabledConstructs(dialect) },
  });
}

/** Blank lines between two blocks, as `br` spacers between them. */
function remarkSpacers() {
  return (tree: UnistNode, file: { value: unknown }) => {
    const source = String(file.value ?? "");
    const shift = markOffset(source);
    const children = tree.children ?? [];
    const spaced: UnistNode[] = [];
    children.forEach((child, index) => {
      const previous = children[index - 1];
      const from = previous?.position?.end?.offset;
      const to = child.position?.start?.offset;
      if (previous && from !== undefined && to !== undefined)
        for (
          let count = blankLineSpacers(source.slice(from + shift, to + shift));
          count;
          count--
        )
          spaced.push({ type: "spacer", data: { hName: "br" } });
      spaced.push(child);
    });
    tree.children = spaced;
  };
}

/** `@name` in the text, as the page's `mention` element. */
function remarkMentions() {
  return (tree: UnistNode) => {
    visit(tree as never, "text", (node: UnistNode, index, parent) => {
      if (!parent || index === undefined) return;
      const value = node.value ?? "";
      const parts: UnistNode[] = [];
      let last = 0;
      for (const match of value.matchAll(mentionPattern())) {
        if (match.index > last)
          parts.push({ type: "text", value: value.slice(last, match.index) });
        parts.push({
          type: "mention",
          data: { hName: "mention" },
          children: [{ type: "text", value: match[1] }],
        });
        last = match.index + match[0].length;
      }
      if (!parts.length) return;
      if (last < value.length)
        parts.push({ type: "text", value: value.slice(last) });
      (parent as UnistNode).children!.splice(index, 1, ...parts);
      return [SKIP, index + parts.length];
    });
  };
}

/** The remark plugins of a compact dialect, in order. */
export function compactRemarkPlugins(dialect: DialectName) {
  return [
    [remarkCompactSyntax, dialect],
    remarkBreaks,
    remarkSpacers,
    remarkMentions,
  ] as never[];
}

/** Raw HTML that is not a spoiler's tag: dropped, never drawn. */
export function rehypeDropRaw() {
  return (tree: unknown) => {
    visit(tree as never, "raw", (_node, index, parent) => {
      if (!parent || index === undefined) return;
      (parent as UnistNode).children!.splice(index, 1);
      return [SKIP, index];
    });
  };
}

/** What a compact text can draw (section 6). */
export const compactSanitizeSchema = {
  ...defaultSchema,
  tagNames: [
    "p",
    "br",
    "strong",
    "em",
    "code",
    "pre",
    "ul",
    "ol",
    "li",
    "spoiler",
    "mention",
  ],
  attributes: {
    code: [["className", /^language-./]],
    ol: ["start"],
    mention: [],
    spoiler: ["group"],
  },
  protocols: {},
};

export const compactRehypePlugins = [
  rehypeSpoilerMarks,
  rehypeDropRaw,
  [rehypeSanitize, compactSanitizeSchema],
  rehypeEmoji,
] as never[];
