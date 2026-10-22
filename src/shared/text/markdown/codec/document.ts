import type { RichMarkName, RichNodeName } from "../dialects";

/**
 * The editor's document as plain JSON, the shape `Node.fromJSON` reads
 * (`getSchema(extensionsFor(dialect))`), and a reader that takes either that
 * JSON or the editor's own ProseMirror nodes, so the serializer can be given
 * `editor.state.doc` and cache by node. Internal to the codec.
 */

export type RichMark = {
  type: RichMarkName;
  attrs?: Record<string, unknown>;
};

export type RichNode = {
  type: RichNodeName;
  attrs?: Record<string, unknown>;
  content?: RichNode[];
  text?: string;
  marks?: RichMark[];
};

export type RichDoc = { type: "doc"; content: RichNode[] };

/** What the serializer reads a ProseMirror node through. */
type ProseMirrorNode = {
  type: { name: string };
  attrs: Record<string, unknown>;
  text?: string | null;
  marks: readonly { type: { name: string }; attrs: Record<string, unknown> }[];
  content: { content: readonly object[] };
};

/** A document node: the editor's ProseMirror node, or its JSON. */
export type DocumentNode = RichNode | ProseMirrorNode | object;

export type View = {
  type: RichNodeName;
  attrs: Record<string, unknown>;
  text: string | undefined;
  marks: RichMark[];
  children: readonly object[];
};

const views = new WeakMap<object, View>();

const isProseMirror = (node: object): node is ProseMirrorNode =>
  typeof (node as { type?: unknown }).type === "object";

/** A node read the same way whatever it is. */
export function view(node: DocumentNode): View {
  let read = views.get(node);
  if (read) return read;
  if (isProseMirror(node))
    read = {
      type: node.type.name as RichNodeName,
      attrs: node.attrs ?? {},
      text: node.text ?? undefined,
      marks: node.marks.map((mark) => ({
        type: mark.type.name as RichMarkName,
        attrs: mark.attrs,
      })),
      children: node.content.content,
    };
  else {
    const json = node as RichNode;
    read = {
      type: json.type,
      attrs: json.attrs ?? {},
      text: json.text,
      marks: json.marks ?? [],
      children: json.content ?? [],
    };
  }
  views.set(node, read);
  return read;
}

/** The blocks whose content is inline. */
export const TEXTBLOCKS = new Set<string>([
  "paragraph",
  "heading",
  "codeBlock",
  "detailsSummary",
]);

/** The inline nodes that are not text. */
export const INLINE_ATOMS = new Set<string>([
  "hardBreak",
  "mention",
  "gameEmbed",
  "image",
  "spoilerImage",
  "sourceInline",
]);

export const isEmptyParagraph = (node: View) =>
  node.type === "paragraph" && node.children.length === 0;

/** The id a top-level block carries (`SourceIds`), if any. */
export const sourceId = (node: View) =>
  typeof node.attrs.srcId === "string" ? node.attrs.srcId : null;

/** A plain JSON copy, without the ids. */
export function toJSON(node: DocumentNode): RichNode {
  const read = view(node);
  const out: RichNode = { type: read.type };
  const attrs = { ...read.attrs };
  delete attrs.srcId;
  if (Object.keys(attrs).length) out.attrs = attrs;
  if (read.text !== undefined) out.text = read.text;
  if (read.marks.length)
    out.marks = read.marks.map((mark) =>
      mark.attrs && Object.keys(mark.attrs).length
        ? { type: mark.type, attrs: { ...mark.attrs } }
        : { type: mark.type },
    );
  if (read.children.length) out.content = read.children.map(toJSON);
  return out;
}
