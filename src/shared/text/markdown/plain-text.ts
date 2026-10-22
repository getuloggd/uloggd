import { readText, sanitized, type HastNode } from "./codec/reading";
import type { DialectName } from "./dialects";

/**
 * A text's words as one line of plain text, read the way its page reads it
 * (docs/architecture/rich-text.md, section 6), for what cannot draw
 * Markdown or cover a spoiler: share images, page descriptions, a picture's
 * `alt` from its description, tooltips.
 *
 * The same contract as `reviewPlainText`: each spoiler left out with an
 * ellipsis in its place, pictures, game embeds, code blocks and footnotes
 * left out, an address the page links by itself left out, a link keeping
 * its words, a mention as `@name`. Empty when no letter or digit is left (a
 * text that is all spoiler or all picture), so the caller's own sentence
 * takes its place.
 */
export function markdownPlainText(
  text: string | null | undefined,
  dialect: DialectName,
) {
  if (!text?.trim()) return "";
  const { tree } = readText(text, dialect);
  // Footnotes go before the sanitizer, which unwraps a review's into words.
  tree.children = (tree.children ?? []).filter(
    (child) =>
      !(
        child.tagName === "section" &&
        child.properties?.dataFootnotes !== undefined
      ),
  );
  const words = plain(sanitized(tree, dialect))
    .replace(/\s+/g, " ")
    .replace(/…(?:\s*…)+/g, "…")
    .trim();
  return /[\p{L}\p{N}]/u.test(words) ? words : "";
}

// Left out, with a space where they were.
const SKIPPED = new Set([
  "img",
  "spoilerimg",
  "game-card",
  "game-grid",
  "input",
  "pre",
  "br",
  "hr",
  "script",
  "style",
]);

const INLINE = new Set([
  "a",
  "abbr",
  "b",
  "cite",
  "code",
  "del",
  "em",
  "i",
  "ins",
  "kbd",
  "mark",
  "mention",
  "q",
  "s",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "u",
]);

const textOf = (node: HastNode): string =>
  node.type === "text"
    ? (node.value ?? "")
    : (node.children ?? []).map(textOf).join("");

function plain(node: HastNode): string {
  if (node.type === "text") return node.value ?? "";
  if (node.type !== "element" && node.type !== "root") return "";
  const tag = node.tagName ?? "";
  if (SKIPPED.has(tag)) return " ";
  if (tag === "spoiler") return " … ";
  if (tag === "mention") return `@${textOf(node)}`;
  if (tag === "a") {
    const words = textOf(node);
    const href = String(node.properties?.href ?? "");
    // An address the page linked by itself says nothing as words, and a
    // footnote's number points at a note that is left out.
    if (
      (/^(?:https?:\/\/|www\.)/i.test(words) && href.endsWith(words)) ||
      href.startsWith("#")
    )
      return " ";
  }
  const inner = (node.children ?? []).map(plain).join("");
  return INLINE.has(tag) || node.type === "root" ? inner : ` ${inner} `;
}
