import { measureText, type DialectName } from "../dialects";
import {
  toJSON,
  view,
  type DocumentNode,
  type RichDoc,
  type RichNode,
} from "./document";
import { writeFreshDocument } from "./fresh";
import { meaningKey, sourcesOf } from "./meaning";
import { normalizeDocument } from "./normalize";
import { parseText } from "./parse";
import { readsAs, serializeDocument, type Reuse } from "./serialize";

/**
 * The rich text codec (docs/architecture/rich-text.md, section 2): stored
 * Markdown with our tags to the editor's document and back, read the way the
 * page reads it. Pure TypeScript with no DOM and no React; it runs in Node.
 * The document is the JSON `Node.fromJSON(getSchema(extensionsFor(dialect)),
 * json)` takes, and the serializer takes that JSON or the editor's own
 * ProseMirror nodes (`editor.state.doc`).
 *
 * - `parseMarkdown(text, dialect, { ids })`: the text as the editor's
 *   document. What the dialect has no node for, or what would not write back
 *   drawing the same, is a source atom (`sourceBlock`) holding its exact
 *   text. Each top-level block carries `srcId`, its piece of `text`, unless
 *   `ids` is false (pasted text, a source atom's edited text).
 * - `serializeMarkdown(doc, dialect, original, { reuse })`: the document as
 *   text, for the counter, the preview and the hidden input. With the
 *   `original` it was parsed from, an untouched document is the original
 *   (`reuse: "document"`, the default), and untouched blocks are their
 *   original slices (`"blocks"`); `"none"` writes every block fresh. Cheap
 *   while typing: the editor's unchanged nodes are not written again.
 * - `saveMarkdown(doc, dialect, original)`: the text to save, checked: it
 *   must read back as the document, after the fallbacks of section 2 (d).
 *   `{ ok: false }` means the save must be blocked; it has been reported
 *   through the client error reporter with the block types only, never the
 *   text.
 * - `markdownLength(doc, dialect, original)`: the written text's size as the
 *   dialect's limit counts it (`measureText`).
 *
 * The internals: `parse.ts` (pieces, merging, validation), `from-tree.ts`
 * (the page's tree to the document), `normalize.ts` (the written form),
 * `write.ts` and `fresh.ts` (writing and the per-unit check),
 * `serialize.ts` (reuse and the whole-document check), `meaning.ts`.
 */

export type { DocumentNode, RichDoc, RichMark, RichNode } from "./document";

export type ParseMarkdownOptions = {
  /** Whether top-level blocks carry their `srcId` (default true). */
  ids?: boolean;
};

/** A stored text as the editor's document. */
export function parseMarkdown(
  text: string,
  dialect: DialectName,
  { ids = true }: ParseMarkdownOptions = {},
): RichDoc {
  const { doc } = parseText(text, dialect, { validate: true });
  if (ids) return doc;
  return {
    type: "doc",
    content: doc.content.map((block) => {
      const copy = { ...block, attrs: { ...block.attrs } };
      delete copy.attrs.srcId;
      if (!Object.keys(copy.attrs).length) delete (copy as RichNode).attrs;
      return copy;
    }),
  };
}

export type SerializeMarkdownOptions = {
  /** How much of `original` may be kept (default `"document"`). */
  reuse?: Reuse;
};

/** The document as text (unchecked: for the counter and the preview). */
export function serializeMarkdown(
  doc: DocumentNode,
  dialect: DialectName,
  original?: string,
  { reuse = "document" }: SerializeMarkdownOptions = {},
): string {
  return serializeDocument(doc, dialect, original, reuse).text;
}

/** The written text's size as the dialect's limit counts it. */
export function markdownLength(
  doc: DocumentNode,
  dialect: DialectName,
  original?: string,
) {
  return measureText(dialect, serializeMarkdown(doc, dialect, original));
}

export type SaveResult =
  | { ok: true; text: string }
  | {
      ok: false;
      /** The best attempt, which does not read back as the document. */
      text: string;
      /** The document's top-level block types, for the report. */
      blocks: string[];
    };

/**
 * The text to save, or a refusal: `text` must read back as the document.
 * Tried in order: reusing the original, every block fresh (a spoiler over
 * paragraphs kept whole), every block fresh with a pair of `||` per
 * paragraph, and everything escaped with HTML marks where the dialect reads
 * HTML. A refusal is reported (`report`, default true) through the client
 * error reporter with the block types only.
 */
export function saveMarkdown(
  doc: DocumentNode,
  dialect: DialectName,
  original?: string,
  { report = true }: { report?: boolean } = {},
): SaveResult {
  const children = view(doc).children.map((child) => toJSON(child));
  const target = meaningKey(children, dialect);
  const keep = sourcesOf(children);
  const written = () => normalizeDocument(children, dialect);
  const attempts = [
    () => serializeDocument(doc, dialect, original, "document").text,
    () => writeFreshDocument(written(), dialect, 1).text,
    () => writeFreshDocument(written(), dialect, 2).text,
    () => writeFreshDocument(written(), dialect, 3).text,
  ];
  let text = "";
  for (const attempt of attempts) {
    text = attempt();
    if (readsAs(text, dialect, target, keep)) return { ok: true, text };
  }
  const blocks = children.map((child) => child.type);
  if (report) reportBlockedSave(dialect, blocks);
  return { ok: false, text, blocks };
}

/**
 * A blocked save, as an error event the client error reporter sends on
 * (`ClientErrorReporter`): the dialect and the block types, never the text.
 */
function reportBlockedSave(dialect: DialectName, blocks: readonly string[]) {
  if (typeof window === "undefined" || typeof ErrorEvent === "undefined")
    return;
  const message = `Rich text save blocked (${dialect}): the written text does not read back as the document. Blocks: ${blocks.slice(0, 40).join(", ")}`;
  window.dispatchEvent(new ErrorEvent("error", { message }));
}
