import { view, type DocumentNode, type RichMark } from "./document";

/**
 * A document as a string two documents can be compared by, ignoring the ids
 * and the attributes the stored text does not hold (a mention's profile id,
 * a link's `target`). Internal to the codec.
 *
 * - `raw` keeps spoiler groups as they are: for knowing whether a block is
 *   still the one parsed from the original text (block reuse).
 * - `renumber` numbers groups by where each first appears: two parses of
 *   texts that read the same.
 * - `ignore` leaves groups out, with a picture's form: what a text means, a
 *   spoiler over the same words being the same spoiler revealed in one piece
 *   or in two.
 */
export type GroupMode = "raw" | "renumber" | "ignore";

/**
 * An address with percent-encoding undone: the page encodes a Markdown
 * address (`a b` becomes `a%20b`) and draws it the same.
 */
const decoded = (address: string) => {
  try {
    return decodeURI(address);
  } catch {
    return address;
  }
};

/** Text that may be absent, with an empty one the same as none. */
const optional = (value: unknown) =>
  value == null || value === "" ? null : String(value);

const size = (value: unknown) =>
  value == null || value === "" ? null : Number(value);

type Attrs = Record<string, unknown>;

/**
 * The attributes the written text holds, by node type, with their defaults
 * filled in. `meaning` leaves out how a picture or a callout is written
 * (Markdown or HTML, a leaf or a container), which is not what it says.
 */
const SIGNIFICANT: Record<
  string,
  (attrs: Attrs, meaning: boolean) => unknown[]
> = {
  heading: (attrs) => [Number(attrs.level ?? 1)],
  codeBlock: (attrs) => [optional(attrs.language)],
  orderedList: (attrs) => [attrs.start == null ? 1 : Number(attrs.start)],
  taskItem: (attrs) => [Boolean(attrs.checked)],
  callout: (attrs, meaning) => [
    String(attrs.type ?? "info"),
    ...(meaning ? [] : [attrs.form ?? "container"]),
  ],
  region: (attrs) => [attrs.tag ?? null],
  sourceBlock: (attrs) => [String(attrs.source ?? "")],
  sourceInline: (attrs) => [String(attrs.source ?? "")],
  mention: (attrs) => [String(attrs.username ?? "")],
  gameEmbed: (attrs) => [attrs.kind ?? "card", String(attrs.slugsRaw ?? "")],
  image: (attrs, meaning) => [
    ...(meaning ? [] : [attrs.form ?? "md"]),
    attrs.src == null ? null : decoded(String(attrs.src)),
    optional(attrs.alt),
    size(attrs.width),
    size(attrs.height),
  ],
  spoilerImage: (attrs) => [
    attrs.src == null ? null : decoded(String(attrs.src)),
    optional(attrs.alt),
    size(attrs.width),
    size(attrs.height),
  ],
};

const MARK_ORDER = ["link", "spoiler", "strike", "italic", "bold", "code"];

class Canon {
  private numbers = new Map<string, number>();
  constructor(private groups: GroupMode) {}

  private mark(mark: RichMark): unknown {
    if (mark.type === "link")
      return [
        "link",
        decoded(String(mark.attrs?.href ?? "")),
        optional(mark.attrs?.title),
      ];
    if (mark.type === "spoiler") {
      const group = mark.attrs?.group;
      if (this.groups === "ignore" || group == null) return ["spoiler"];
      if (this.groups === "raw") return ["spoiler", String(group)];
      const key = String(group);
      if (!this.numbers.has(key)) this.numbers.set(key, this.numbers.size);
      return ["spoiler", this.numbers.get(key)];
    }
    return [mark.type];
  }

  private marks(marks: readonly RichMark[]) {
    return [...marks]
      .sort(
        (one, other) =>
          MARK_ORDER.indexOf(one.type) - MARK_ORDER.indexOf(other.type),
      )
      .map((mark) => this.mark(mark));
  }

  node(node: DocumentNode): unknown {
    const read = view(node);
    const attrs =
      SIGNIFICANT[read.type]?.(read.attrs, this.groups === "ignore") ?? [];
    // A spoiler over nothing but spaces covers nothing the page draws, and
    // a line break shows no mark at all.
    const shown =
      this.groups !== "ignore"
        ? read.marks
        : read.type === "hardBreak"
          ? []
          : read.type === "text" && !/\S/u.test(read.text ?? "")
            ? read.marks.filter((mark) => mark.type !== "spoiler")
            : read.marks;
    const marks = shown.length ? this.marks(shown) : [];
    if (read.type === "text") return ["text", read.text ?? "", marks];
    const children: unknown[] = [];
    for (const child of read.children) {
      const item = this.node(child) as unknown[];
      const last = children.at(-1) as unknown[] | undefined;
      // Neighbouring texts with the same marks are one text.
      if (
        item[0] === "text" &&
        last?.[0] === "text" &&
        JSON.stringify(last[2]) === JSON.stringify(item[2])
      )
        children[children.length - 1] = [
          "text",
          `${last[1]}${item[1]}`,
          last[2],
        ];
      else if (!(item[0] === "text" && item[1] === "")) children.push(item);
    }
    return [read.type, attrs, marks, children];
  }
}

/** Some nodes as a comparable string. */
export function canonical(
  nodes: DocumentNode | readonly DocumentNode[],
  groups: GroupMode,
) {
  const canon = new Canon(groups);
  return JSON.stringify(
    Array.isArray(nodes)
      ? nodes.map((node) => canon.node(node))
      : canon.node(nodes as DocumentNode),
  );
}
