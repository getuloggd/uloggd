import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { RichMark, RichNode } from "./document";

/**
 * What the characters around a piece of inline content make of it: the
 * character each inline node is written with at its ends, and the addresses
 * GitHub's autolinks find in a text between two characters. Internal to the
 * codec.
 */

const first = (text: string) => Array.from(text)[0] ?? "";
const last = (text: string) => Array.from(text).at(-1) ?? "";

/** The first or last character an inline node is written with. */
export function edgeChar(node: RichNode | undefined, atEnd: boolean): string {
  if (!node) return "";
  switch (node.type) {
    case "text":
      // Code is written between backticks.
      if (node.marks?.some((mark) => mark.type === "code")) return "`";
      return atEnd ? last(node.text ?? "") : first(node.text ?? "");
    case "hardBreak":
      return "\n";
    case "mention":
      return atEnd ? last(String(node.attrs?.username ?? "")) || "@" : "@";
    case "sourceInline": {
      const source = String(node.attrs?.source ?? "");
      return atEnd ? last(source) : first(source);
    }
    case "image":
      return node.attrs?.form === "html" ||
        node.attrs?.width != null ||
        node.attrs?.height != null
        ? atEnd
          ? ">"
          : "<"
        : atEnd
          ? ")"
          : "!";
    case "spoilerImage":
      return atEnd ? ">" : "<";
    case "gameEmbed":
      return atEnd ? ")" : "!";
    default:
      return "";
  }
}

const MARK_ORDER = ["link", "spoiler", "strike", "italic", "bold", "code"];

/** A set of marks as a string, the same for the same set in any order. */
export function marksKey(marks: readonly RichMark[] | undefined) {
  return JSON.stringify(
    [...(marks ?? [])]
      .sort(
        (one, other) =>
          MARK_ORDER.indexOf(one.type) - MARK_ORDER.indexOf(other.type),
      )
      .map((mark) => [mark.type, mark.attrs ?? {}]),
  );
}

type MdNode = {
  type: string;
  url?: string;
  children?: MdNode[];
  position?: { start?: { offset?: number }; end?: { offset?: number } };
};

const gfm = unified().use(remarkParse).use(remarkGfm).freeze();
const found = new Map<string, Array<[number, number, string]>>();

/**
 * Where GitHub's autolinks link inside `text` with `before` and `after`
 * beside it, as [from, to, address] offsets into `text`. Only the literal
 * autolinks (`https://...`, `www....`, an e-mail address), not links written
 * as links.
 */
export function autolinkSpans(before: string, text: string, after: string) {
  const edgeBefore = before === "\n" ? "" : before;
  const edgeAfter = after === "\n" ? "" : after;
  const source = `${edgeBefore}${text}${edgeAfter}`;
  const key = `${edgeBefore}\u0000${text}\u0000${edgeAfter}`;
  let spans = found.get(key);
  if (spans) return spans;
  spans = [];
  const visit = (node: MdNode) => {
    const from = node.position?.start?.offset;
    const to = node.position?.end?.offset;
    // A link that runs into a neighbour has no stable end in this text.
    if (
      node.type === "link" &&
      from !== undefined &&
      to !== undefined &&
      from >= edgeBefore.length &&
      to <= edgeBefore.length + text.length &&
      !/^[[<]/.test(source.slice(from, to))
    )
      spans!.push([
        from - edgeBefore.length,
        to - edgeBefore.length,
        node.url ?? "",
      ]);
    node.children?.forEach(visit);
  };
  visit(gfm.parse(source) as MdNode);
  if (found.size > 2048) found.clear();
  found.set(key, spans);
  return spans;
}

const decoded = (address: string) => {
  try {
    return decodeURI(address);
  } catch {
    return address;
  }
};

/**
 * Whether a link is an address over its own words, the way GitHub's
 * autolinks make one (`https://...`, `www....` to `http://www....`, an
 * e-mail address to `mailto:`). The page links such words by itself after
 * their escapes are undone, and where exactly it ends one depends on what
 * follows, so a link like this and its words written as text are the same.
 */
export function autolinkShaped(text: string, href: string) {
  if (!/^(?:https?:\/\/|www)|^[\w.+-]+@\S/i.test(text)) return false;
  const address = decoded(href);
  const words = decoded(text);
  return (
    address === words ||
    address === `http://${words}` ||
    address === `mailto:${words}`
  );
}

/**
 * The address GitHub's autolink gives exactly `text`, with `before` and
 * `after` beside it, or null when it would not link all of it.
 */
export function autolinkOf(before: string, text: string, after: string) {
  const spans = autolinkSpans(before, text, after);
  const span = spans.find(([from, to]) => from === 0 && to === text.length);
  return span ? span[2] : null;
}
