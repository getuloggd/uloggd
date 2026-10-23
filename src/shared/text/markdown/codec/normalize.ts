import { DIALECTS, dialectHas, type DialectName } from "../dialects";
import type { RichMark, RichNode } from "./document";
import { autolinkShaped, edgeChar, marksKey } from "./context";
import { merge } from "./from-tree";

/**
 * A document in the form the writer writes, which is also the form the
 * stored text reads back as (docs/architecture/rich-text.md, section 2,
 * "Serializing"). Each step is a way two documents mean the same stored
 * text, so a document and the text it is written as are compared after it:
 *
 * - A mention is its `@username`, and a game embed its shortcode: that is
 *   all the stored text holds, and the page reads them out of the text
 *   whether or not the editor made an atom of them. A space goes between a
 *   mention and a letter that would make it a longer word.
 * - An address the page links by itself (GitHub's autolinks) is its text: a
 *   link the editor made over exactly that address is the same link.
 * - Bold, italic and strikethrough end on a word: Markdown cannot open or
 *   close them on a space or a line break, so those stay outside.
 * - Where Enter writes a line break (`EnterPolicy` `break`, `send`,
 *   `submit`), two breaks in a row are a blank line and so a new paragraph,
 *   and each one more is a blank-line spacer; breaks at the start or the end
 *   of a paragraph join the blank lines around it.
 * - A compact text has no spacers at its start or end and no blank lines
 *   inside a list item; a picture keeps its size only where the dialect has
 *   one, and a sized picture is written as HTML.
 *
 * Internal to the codec.
 */

const MARK_ORDER = ["link", "spoiler", "strike", "italic", "bold", "code"];

/** Marks in one order, so equal sets compare equal. */
export function sortMarks(marks: readonly RichMark[] | undefined) {
  if (!marks?.length) return undefined;
  return [...marks].sort(
    (one, other) =>
      MARK_ORDER.indexOf(one.type) - MARK_ORDER.indexOf(other.type),
  );
}

const WORD = /[\p{L}\p{N}\p{M}_]/u;
const BLOCKS_MENTION = /[\p{L}\p{N}\p{M}_@/.]/u;
const NAME = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|_(?!_)){1,30}[a-zA-Z0-9]$/;

/**
 * A game shortcode as written: `!game(s)`, `!game:mini(s)`, `!game:grid(...)`
 * or `!game:grid-auto(...)`, the same as the editor's `gameEmbedSource`.
 */
export function gameShortcode(kind: unknown, slugsRaw: unknown) {
  const name =
    kind === "mini" || kind === "grid" || kind === "grid-auto"
      ? `!game:${kind}`
      : "!game";
  return `${name}(${String(slugsRaw ?? "")})`;
}

const isCompact = (dialect: DialectName) =>
  DIALECTS[dialect].renderer === "compact";

const textNode = (text: string, marks?: RichMark[]): RichNode =>
  marks?.length ? { type: "text", text, marks } : { type: "text", text };

/** Mentions and game embeds as the text they are written as. */
function atomsAsText(items: RichNode[], dialect: DialectName) {
  const out: RichNode[] = [];
  items.forEach((item, index) => {
    if (item.type === "gameEmbed") {
      out.push(
        textNode(
          gameShortcode(item.attrs?.kind, item.attrs?.slugsRaw),
          item.marks,
        ),
      );
      return;
    }
    if (item.type !== "mention") {
      out.push(item);
      return;
    }
    const username = String(item.attrs?.username ?? "");
    const written = `@${username}`;
    if (!NAME.test(username)) {
      out.push(textNode(written, item.marks));
      return;
    }
    // A space keeps a mention one where nothing else will be written
    // between it and a letter (both have the same marks).
    const previous = out.at(-1);
    const next = items[index + 1];
    const same = (other: RichNode | undefined) =>
      other !== undefined && marksKey(other.marks) === marksKey(item.marks);
    const before = edgeChar(previous, true);
    const after = edgeChar(next, false);
    if (same(previous) && before && BLOCKS_MENTION.test(before))
      out.push(textNode(" ", item.marks));
    out.push(textNode(written, item.marks));
    if (same(next) && after && WORD.test(after))
      out.push(textNode(" ", item.marks));
  });
  void dialect;
  return out;
}

const withoutMark = (node: RichNode, type: string): RichNode => {
  const marks = node.marks?.filter((mark) => mark.type !== type);
  const out = { ...node };
  if (marks?.length) out.marks = marks;
  else delete out.marks;
  return out;
};

const blank = (node: RichNode) =>
  node.type === "hardBreak" ||
  (node.type === "text" && !/\S/u.test(node.text ?? ""));

const EMPHASIS = new Set(["bold", "italic", "strike"]);

const emphasisOf = (node: RichNode | undefined) =>
  node
    ? (node.marks ?? [])
        .filter((mark) => EMPHASIS.has(mark.type))
        .map((mark) => mark.type)
        .sort()
        .join()
    : null;

const withoutEmphasis = (node: RichNode): RichNode => {
  const marks = node.marks?.filter((mark) => !EMPHASIS.has(mark.type));
  const out = { ...node };
  if (marks?.length) out.marks = marks;
  else delete out.marks;
  return out;
};

/** The marks a node has, the spoiler's group aside (it is no boundary). */
const boundaryKey = (node: RichNode) =>
  marksKey(
    node.marks?.map((mark) =>
      mark.type === "spoiler" ? { type: "spoiler" as const } : mark,
    ),
  );

/**
 * Bold, italic and strikethrough with the spaces and line breaks where they
 * change left outside them: a delimiter that opens cannot be followed by a
 * space and one that closes cannot follow one, and where one of these marks
 * starts or ends the writer may have to close and reopen the others there.
 */
function trimEmphasis(items: RichNode[]) {
  let out = merge(items);
  for (let round = 0; round < 4; round++) {
    let changed = false;
    const next: RichNode[] = [];
    out.forEach((item, index) => {
      const own = emphasisOf(item);
      if (!own) {
        next.push(item);
        return;
      }
      // Any mark that changes there can make the writer close and reopen
      // the emphasis around it.
      const key = boundaryKey(item);
      const opens = !out[index - 1] || boundaryKey(out[index - 1]) !== key;
      const closes = !out[index + 1] || boundaryKey(out[index + 1]) !== key;
      if (blank(item)) {
        if (opens || closes) {
          next.push(withoutEmphasis(item));
          changed = true;
        } else next.push(item);
        return;
      }
      if (item.type !== "text") {
        next.push(item);
        return;
      }
      const text = item.text ?? "";
      const lead = opens ? (/^\s+/u.exec(text)?.[0] ?? "") : "";
      const trail = closes ? (/\s+$/u.exec(text)?.[0] ?? "") : "";
      if (lead) next.push(withoutEmphasis(textNode(lead, item.marks)));
      next.push({
        ...item,
        text: text.slice(lead.length, text.length - trail.length),
      });
      if (trail) next.push(withoutEmphasis(textNode(trail, item.marks)));
      if (lead || trail) changed = true;
    });
    out = merge(next);
    if (!changed) break;
  }
  return out;
}

const linkOf = (node: RichNode) =>
  node.marks?.find((mark) => mark.type === "link");

/**
 * A link over exactly an address the page links by itself, as text. The
 * page's GitHub autolinks read the text after its escapes are undone
 * (`mdast-util-gfm-autolink-literal`), so no writing keeps such an address
 * from being a link: written as text it is the link, and the link is it.
 */
function autolinksAsText(items: RichNode[]) {
  const out = [...items];
  let index = 0;
  while (index < out.length) {
    const link = linkOf(out[index]);
    if (!link) {
      index++;
      continue;
    }
    const key = JSON.stringify(link.attrs ?? {});
    let end = index;
    while (
      end < out.length &&
      JSON.stringify(linkOf(out[end])?.attrs ?? null) === key
    )
      end++;
    const run = out.slice(index, end);
    const others = (node: RichNode) =>
      JSON.stringify(
        sortMarks(node.marks?.filter((mark) => mark.type !== "link")),
      );
    const text = run.map((node) => node.text ?? "").join("");
    const href = String(link.attrs?.href ?? "");
    if (
      run.every((node) => node.type === "text") &&
      run.every((node) => others(node) === others(run[0])) &&
      !link.attrs?.title &&
      autolinkShaped(text, href)
    )
      for (let at = index; at < end; at++)
        out[at] = withoutMark(out[at], "link");
    // Two such links side by side are one run of the mark here.
    else if (!link.attrs?.title)
      for (let at = index; at < end; at++)
        if (out[at].type === "text" && autolinkShaped(out[at].text ?? "", href))
          out[at] = withoutMark(out[at], "link");
    index = end;
  }
  return out;
}

/**
 * No spaces at the start of a line after a break, nor at its end before
 * one: the page drops the first (`mdast-util-to-hast` trims the text after
 * a break) whatever they are written as, and the second shows nothing.
 */
function afterBreaks(items: RichNode[]) {
  // Forwards for the spaces after a break, backwards for those before one;
  // a text that was only spaces goes, and the next one is then beside it.
  const forward: RichNode[] = [];
  for (const item of items) {
    if (item.type === "text" && forward.at(-1)?.type === "hardBreak") {
      const text = (item.text ?? "").replace(/^[ \t]+/, "");
      if (text) forward.push({ ...item, text });
    } else forward.push(item);
  }
  const backward: RichNode[] = [];
  for (const item of forward.reverse()) {
    if (item.type === "text" && backward.at(-1)?.type === "hardBreak") {
      const text = (item.text ?? "").replace(/[ \t]+$/, "");
      if (text) backward.push({ ...item, text });
    } else backward.push(item);
  }
  return backward.reverse();
}

const covered = (node: RichNode | undefined) =>
  node?.marks?.some((mark) => mark.type === "spoiler") ?? false;

/**
 * A line break keeps a spoiler mark only between two covered words, where
 * it joins them into one `||...||`: alone it covers nothing.
 */
function coveredBreaks(items: RichNode[]) {
  return items.map((item, index) => {
    if (item.type !== "hardBreak" || !covered(item)) return item;
    let before = index - 1;
    while (before >= 0 && items[before].type === "hardBreak") before--;
    let after = index + 1;
    while (after < items.length && items[after].type === "hardBreak") after++;
    return covered(items[before]) && covered(items[after])
      ? item
      : withoutMark(item, "spoiler");
  });
}

type Place = "paragraph" | "heading" | "summary" | "code";

/** A text block's inline content in the written form. */
function normalizeInline(
  items: readonly RichNode[],
  dialect: DialectName,
  place: Place,
): RichNode[] {
  if (place === "code")
    return merge(
      items
        .filter((item) => item.type === "text")
        .map((item) => ({
          ...item,
          text: (item.text ?? "")
            .replace(/\u0000/g, "\uFFFD")
            .replace(/\r\n?/g, "\n"),
          marks: sortMarks(
            item.marks?.filter((mark) => mark.type === "spoiler"),
          ),
        }))
        .map((item) => (item.marks ? item : { type: "text", text: item.text })),
    );
  let out: RichNode[] = [];
  for (const item of items) {
    if (item.type !== "text") {
      if (item.type === "image" || item.type === "spoilerImage") {
        const attrs = { ...item.attrs };
        if (!DIALECTS[dialect].imageSize) {
          attrs.width = null;
          attrs.height = null;
        }
        if (
          item.type === "image" &&
          (attrs.width != null || attrs.height != null || place === "summary")
        )
          attrs.form = "html";
        out.push({ ...item, attrs });
      } else out.push(item);
      continue;
    }
    const text = (item.text ?? "").replace(/\u0000/g, "\uFFFD");
    text.split(/(\r\n|\r|\n)/).forEach((part, index) => {
      if (index % 2)
        out.push({
          type: "hardBreak",
          ...(item.marks ? { marks: item.marks } : {}),
        });
      else if (part) out.push({ ...item, text: part });
    });
  }
  out = atomsAsText(out, dialect);
  // Links that are their own words first: they are no mark to the page.
  if (DIALECTS[dialect].gfm && dialectHas(dialect, "link"))
    out = autolinksAsText(merge(out));
  out = trimEmphasis(out);
  // And again on the pieces the emphasis left.
  if (DIALECTS[dialect].gfm && dialectHas(dialect, "link"))
    out = autolinksAsText(merge(out));
  out = afterBreaks(merge(out));
  out = coveredBreaks(out);
  return merge(
    out.map((item) => ({ ...item, marks: sortMarks(item.marks) })),
  ).map((item) => {
    if (item.marks) return item;
    const copy = { ...item };
    delete copy.marks;
    return copy;
  });
}

const isBreak = (node: RichNode) => node.type === "hardBreak";

/**
 * A paragraph split where its line breaks make blank lines: a run of breaks
 * (with nothing but spaces between them) of two or more ends the paragraph,
 * and with `spacers` each break past two is a spacer, as is each break at
 * the paragraph's start or end (the blank lines around it). Without
 * `spacers` (inside a compact list item) those are dropped.
 */
function splitParagraph(
  content: RichNode[],
  spacers: boolean,
  dialect: DialectName,
) {
  const out: RichNode[] = [];
  // Each new paragraph is put in the written form again: its ends moved.
  const paragraph = (line: RichNode[]): RichNode => ({
    type: "paragraph",
    content: normalizeInline(merge(line), dialect, "paragraph"),
  });
  const spacer = (count: number) => {
    if (spacers)
      for (let left = count; left > 0; left--) out.push({ type: "paragraph" });
  };
  if (content.every(blank)) {
    spacer(content.filter(isBreak).length + 1);
    return out;
  }
  let line: RichNode[] = [];
  let index = 0;
  while (index < content.length) {
    if (!blank(content[index])) {
      line.push(content[index++]);
      continue;
    }
    let end = index;
    while (end < content.length && blank(content[end])) end++;
    const run = content.slice(index, end);
    const breaks = run.filter(isBreak).length;
    if (index === 0) {
      if (breaks) spacer(breaks);
      else line.push(...run);
    } else if (end === content.length) {
      if (breaks) {
        out.push(paragraph(line));
        line = [];
        spacer(breaks);
      } else line.push(...run);
    } else if (breaks >= 2) {
      out.push(paragraph(line));
      line = [];
      spacer(breaks - 2);
    } else line.push(...run);
    index = end;
  }
  if (line.length) out.push(paragraph(line));
  return out;
}

const breakPolicy = (dialect: DialectName) =>
  DIALECTS[dialect].enter !== "paragraph";

const hasHtml = (dialect: DialectName) => !isCompact(dialect);

const isEmptyPara = (node: RichNode) =>
  node.type === "paragraph" && !node.content?.length;

function withContent(node: RichNode, content: RichNode[]): RichNode {
  const out = { ...node };
  if (content.length) out.content = content;
  else delete out.content;
  return out;
}

/** A block in the written form. */
function normalizeBlock(node: RichNode, dialect: DialectName): RichNode {
  const children = node.content ?? [];
  switch (node.type) {
    case "paragraph":
      return withContent(node, normalizeInline(children, dialect, "paragraph"));
    case "heading":
      return withContent(node, normalizeInline(children, dialect, "heading"));
    case "detailsSummary":
      return withContent(node, normalizeInline(children, dialect, "summary"));
    case "codeBlock":
      return withContent(node, normalizeInline(children, dialect, "code"));
    case "callout": {
      const content = normalizeContainer(children, dialect, false);
      const only = content[0];
      const leaf =
        node.attrs?.form === "leaf" &&
        content.length === 1 &&
        only.type === "paragraph" &&
        (only.content?.length ?? 0) > 0 &&
        !only.content!.some(isBreak) &&
        // A bracket in code would end the label it is written in.
        !only.content!.some(
          (item) =>
            item.marks?.some((mark) => mark.type === "code") &&
            /[[\]]/.test(item.text ?? ""),
        );
      return {
        ...node,
        attrs: { ...node.attrs, form: leaf ? "leaf" : "container" },
        content,
      };
    }
    case "bulletList":
    case "orderedList":
    case "taskList":
      return {
        ...node,
        content: children.map((item) => normalizeBlock(item, dialect)),
      };
    case "listItem":
    case "taskItem":
      return { ...node, content: normalizeContainer(children, dialect, true) };
    case "details": {
      const [summary, ...body] = children;
      return {
        ...node,
        content: [
          normalizeBlock(summary ?? { type: "detailsSummary" }, dialect),
          ...normalizeContainer(body, dialect, false),
        ],
      };
    }
    case "blockquote":
    case "region":
      return { ...node, content: normalizeContainer(children, dialect, false) };
    default:
      return node;
  }
}

/** The blocks inside a list item, a quote or a box. */
function normalizeContainer(
  children: readonly RichNode[],
  dialect: DialectName,
  item: boolean,
) {
  // A paragraph of nothing but breaks is an empty line, which is all a
  // container can hold of it (`<br />` alone on its line is a spacer).
  let blocks = children
    .map((child) => normalizeBlock(child, dialect))
    .map((block) =>
      block.type === "paragraph" && block.content?.every(blank)
        ? ({ type: "paragraph" } as RichNode)
        : block,
    );
  if (!hasHtml(dialect)) {
    // Without HTML, Markdown has no way to write a break at a paragraph's
    // edge or a spacer here: two breaks are a new paragraph, the rest goes.
    blocks = blocks.flatMap((block) =>
      block.type === "paragraph" && block.content
        ? splitParagraph(block.content, false, dialect)
        : [block],
    );
    blocks = blocks.filter(
      (block, index) => !isEmptyPara(block) || index === 0,
    );
  }
  // An item's first line cannot be blank before a paragraph: Markdown reads
  // the paragraph as the first line.
  while (
    item &&
    blocks.length > 1 &&
    isEmptyPara(blocks[0]) &&
    blocks[1].type === "paragraph"
  )
    blocks.shift();
  if (!blocks.length || (item && blocks[0].type !== "paragraph"))
    blocks.unshift({ type: "paragraph" });
  return blocks;
}

/**
 * One top-level block in the written form: usually itself, but where Enter
 * writes a break, a paragraph whose breaks make blank lines is several, with
 * the spacers between and around them.
 */
export function normalizeTop(node: RichNode, dialect: DialectName): RichNode[] {
  const block = normalizeBlock(node, dialect);
  // A paragraph of nothing but breaks is blank lines everywhere: written
  // alone on its line, `<br />` is a spacer.
  if (
    block.type !== "paragraph" ||
    !block.content ||
    !(breakPolicy(dialect) || !hasHtml(dialect) || block.content.every(blank))
  )
    return [block];
  return splitParagraph(block.content, true, dialect);
}

/** A whole document's blocks in the written form. */
export function normalizeDocument(
  children: readonly RichNode[],
  dialect: DialectName,
): RichNode[] {
  const blocks = children.flatMap((node) => normalizeTop(node, dialect));
  if (isCompact(dialect)) {
    // A compact text draws no spacer before its first block or after its
    // last.
    while (blocks.length && isEmptyPara(blocks[0])) blocks.shift();
    while (blocks.length && isEmptyPara(blocks[blocks.length - 1]))
      blocks.pop();
  }
  return blocks.length ? blocks : [{ type: "paragraph" }];
}
