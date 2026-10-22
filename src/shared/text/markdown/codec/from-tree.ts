import {
  dialectHas,
  LINK_PROTOCOLS,
  usesProtocol,
  type DialectName,
  type RichMarkName,
  type RichNodeName,
} from "../dialects";
import { autolinkShaped, marksKey } from "./context";
import type { RichMark, RichNode } from "./document";
import type { HastNode } from "./reading";

/**
 * The page's tree mapped to the editor's document
 * (docs/architecture/rich-text.md, section 2, "Parsing", step 3): spoilers
 * to marks with their group, mentions, game embeds and pictures to atoms that
 * keep how they were written, alerts to callouts, wrappers to regions. What
 * has no node in the dialect makes the whole piece unmappable, and the
 * parser keeps it as a source atom. Internal to the codec.
 */

/** Thrown for anything the dialect's document cannot hold. */
export class Unmappable extends Error {}

export const REGION_TAGS = new Set([
  "center",
  "desktop",
  "mobile",
  "dark",
  "light",
  "pt",
  "en",
  "es",
]);

/** What can sit in a line, so in a block's context it starts a paragraph. */
const INLINE_TAGS = new Set([
  "strong",
  "em",
  "del",
  "code",
  "a",
  "spoiler",
  "img",
  "spoilerimg",
  "mention",
  "game-card",
  "game-grid",
]);

const HEADINGS: Record<string, number> = {
  h1: 1,
  h2: 2,
  h3: 3,
  h4: 4,
  h5: 5,
  h6: 6,
};

const whitespace = (node: HastNode) =>
  node.type === "text" && !(node.value ?? "").trim();

const lineEndings = (node: HastNode) =>
  node.type === "text" && /^[\r\n]*$/.test(node.value ?? "");

const classes = (node: HastNode) => {
  const value = node.properties?.className;
  return Array.isArray(value) ? value.map(String) : [];
};

const dimension = (value: unknown) => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim()))
    return Number(value);
  return null;
};

export type MapContext = {
  dialect: DialectName;
  /** The text the tree was read from, for where an element starts. */
  processed: string;
  /** Prefix for this piece's spoiler groups, unique in the document. */
  groupPrefix: string;
};

class Mapper {
  constructor(private context: MapContext) {}

  private need(type: RichNodeName | RichMarkName) {
    if (!dialectHas(this.context.dialect, type)) throw new Unmappable(type);
  }

  /** Children read where blocks are expected. */
  blocks(children: readonly HastNode[]): RichNode[] {
    const out: RichNode[] = [];
    let run: HastNode[] = [];
    const flush = () => {
      // The line endings at a run's ends separate it from the blocks
      // around it (a tight list item's text before its nested list); a
      // space there is the author's.
      while (run.length && lineEndings(run[0])) run.shift();
      while (run.length && lineEndings(run[run.length - 1])) run.pop();
      const first = run[0];
      if (first?.type === "text")
        run[0] = {
          ...first,
          value: (first.value ?? "").replace(/^(?:\r\n|\r|\n)+/, ""),
        };
      const last = run[run.length - 1];
      if (last?.type === "text")
        run[run.length - 1] = {
          ...last,
          value: (last.value ?? "").replace(/(?:\r\n|\r|\n)+$/, ""),
        };
      if (run.length) out.push(this.paragraph(run));
      run = [];
    };
    children.forEach((child, index) => {
      if (child.type === "text") {
        if (run.length || !lineEndings(child)) run.push(child);
        return;
      }
      if (child.type !== "element") throw new Unmappable(child.type);
      const tag = child.tagName ?? "";
      // HTML blocks a blank line apart sit side by side in the tree: what
      // follows one is not the line it was on.
      const last = run.findLast((node) => node.type === "element");
      const lastEnd = last?.position?.end?.offset;
      const ownStart = child.position?.start?.offset;
      if (
        lastEnd !== undefined &&
        ownStart !== undefined &&
        /\n[ \t>]*\n/.test(this.context.processed.slice(lastEnd, ownStart))
      )
        flush();
      // A `br` with words after it on its line starts them (a tight list
      // item's first line); alone, it is a blank-line spacer.
      const next = children[index + 1];
      const end = child.position?.end?.offset;
      const start = next?.position?.start?.offset;
      const apart =
        end !== undefined &&
        start !== undefined &&
        /[\r\n]/.test(this.context.processed.slice(end, start));
      const inLine =
        next !== undefined &&
        !apart &&
        (next.type === "text"
          ? !lineEndings(next) && !/^[\r\n]/.test(next.value ?? "")
          : INLINE_TAGS.has(next.tagName ?? "") || next.tagName === "br");
      if (INLINE_TAGS.has(tag) || (tag === "br" && (run.length || inLine))) {
        run.push(child);
        return;
      }
      flush();
      if (tag === "br") {
        // A blank-line spacer.
        this.need("paragraph");
        out.push({ type: "paragraph" });
        return;
      }
      out.push(this.block(child));
    });
    flush();
    return out;
  }

  private paragraph(children: readonly HastNode[]): RichNode {
    this.need("paragraph");
    const content = this.inline(children, []);
    return content.length
      ? { type: "paragraph", content }
      : { type: "paragraph" };
  }

  private nonEmpty(blocks: RichNode[]) {
    if (blocks.length) return blocks;
    this.need("paragraph");
    return [{ type: "paragraph" } as RichNode];
  }

  private block(node: HastNode): RichNode {
    const tag = node.tagName ?? "";
    const children = node.children ?? [];
    if (tag === "p") return this.paragraph(children);
    if (tag in HEADINGS) {
      this.need("heading");
      const content = this.inline(children, []);
      return {
        type: "heading",
        attrs: { level: HEADINGS[tag] },
        ...(content.length ? { content } : {}),
      };
    }
    if (tag === "blockquote") {
      this.need("blockquote");
      return {
        type: "blockquote",
        content: this.nonEmpty(this.blocks(children)),
      };
    }
    if (tag === "pre") return this.codeBlock(node);
    if (tag === "ul" || tag === "ol") return this.list(node);
    if (tag === "hr") {
      this.need("horizontalRule");
      return { type: "horizontalRule" };
    }
    if (tag === "alert-box") return this.callout(node);
    if (tag === "details") return this.details(node);
    if (REGION_TAGS.has(tag)) {
      this.need("region");
      return {
        type: "region",
        attrs: { tag },
        content: this.nonEmpty(this.blocks(children)),
      };
    }
    throw new Unmappable(tag);
  }

  private codeBlock(node: HastNode): RichNode {
    this.need("codeBlock");
    const inner = (node.children ?? []).filter((child) => !whitespace(child));
    const code = inner[0];
    if (inner.length !== 1 || code.tagName !== "code")
      throw new Unmappable("pre");
    const language =
      classes(code)
        .find((name) => name.startsWith("language-"))
        ?.slice("language-".length) ?? null;
    const content: RichNode[] = [];
    for (const child of code.children ?? []) {
      if (child.type === "text") {
        content.push({ type: "text", text: child.value ?? "" });
        continue;
      }
      if (
        child.tagName === "spoiler" &&
        (child.children ?? []).every((part) => part.type === "text")
      ) {
        this.need("spoiler");
        content.push({
          type: "text",
          text: (child.children ?? []).map((part) => part.value).join(""),
          marks: [this.spoiler(child)],
        });
        continue;
      }
      throw new Unmappable("code");
    }
    // The code's own last line break is the fence's.
    const last = content.at(-1);
    if (last?.text?.endsWith("\n")) last.text = last.text.slice(0, -1);
    return {
      type: "codeBlock",
      attrs: { language },
      ...(content.some((part) => part.text)
        ? { content: merge(content.filter((part) => part.text)) }
        : {}),
    };
  }

  private list(node: HastNode): RichNode {
    const tag = node.tagName;
    const tasks = classes(node).includes("contains-task-list");
    const items = (node.children ?? []).filter((child) => !whitespace(child));
    if (items.some((item) => item.tagName !== "li"))
      throw new Unmappable("list");
    if (tasks) {
      if (tag !== "ul") throw new Unmappable("ordered task list");
      this.need("taskList");
      this.need("taskItem");
      return {
        type: "taskList",
        content: items.map((item) => {
          if (!classes(item).includes("task-list-item"))
            throw new Unmappable("mixed task list");
          const { checked, rest } = taskBox(item);
          return {
            type: "taskItem",
            attrs: { checked },
            content: this.itemContent(rest),
          };
        }),
      };
    }
    this.need(tag === "ol" ? "orderedList" : "bulletList");
    this.need("listItem");
    const content = items.map((item) => ({
      type: "listItem" as const,
      content: this.itemContent(item.children ?? []),
    }));
    if (tag === "ol") {
      const start = dimension(node.properties?.start) ?? 1;
      return { type: "orderedList", attrs: { start }, content };
    }
    return { type: "bulletList", content };
  }

  /** An item holds a paragraph first, then any blocks. */
  private itemContent(children: readonly HastNode[]) {
    const blocks = this.blocks(children);
    if (blocks[0]?.type !== "paragraph") {
      this.need("paragraph");
      blocks.unshift({ type: "paragraph" });
    }
    return blocks;
  }

  private callout(node: HastNode): RichNode {
    this.need("callout");
    const type = String(node.properties?.type ?? "info");
    const children = node.children ?? [];
    // `::type[...]` is a leaf, `:::type` a container, as written.
    const start = node.position?.start?.offset;
    const written =
      start === undefined
        ? null
        : !this.context.processed.startsWith(":::", start) &&
          this.context.processed.startsWith("::", start);
    const leaf =
      written ??
      (children.some((child) => !whitespace(child)) &&
        children.every(
          (child) =>
            child.type === "text" ||
            (child.type === "element" &&
              (INLINE_TAGS.has(child.tagName ?? "") || child.tagName === "br")),
        ));
    if (leaf)
      return {
        type: "callout",
        attrs: { type, form: "leaf" },
        content: [this.paragraph(children)],
      };
    return {
      type: "callout",
      attrs: { type, form: "container" },
      content: this.nonEmpty(this.blocks(children)),
    };
  }

  private details(node: HastNode): RichNode {
    this.need("details");
    this.need("detailsSummary");
    const children = (node.children ?? []).filter(
      (child, index, all) =>
        !(whitespace(child) && all.slice(0, index).every(whitespace)),
    );
    const summary = children[0];
    if (summary?.tagName !== "summary") throw new Unmappable("details");
    const content = this.inline(summary.children ?? [], []);
    return {
      type: "details",
      content: [
        {
          type: "detailsSummary",
          ...(content.length ? { content } : {}),
        },
        ...this.nonEmpty(this.blocks(children.slice(1))),
      ],
    };
  }

  private spoiler(node: HastNode): RichMark {
    return {
      type: "spoiler",
      attrs: {
        group: `${this.context.groupPrefix}${String(node.properties?.group ?? "")}`,
      },
    };
  }

  /** Children read inside a line, each with the marks around it. */
  inline(children: readonly HastNode[], marks: RichMark[]): RichNode[] {
    const out: RichNode[] = [];
    const withMarks = (node: RichNode): RichNode =>
      marks.length ? { ...node, marks: [...marks] } : node;
    let afterBreak = false;
    for (const child of children) {
      const wasBreak = afterBreak;
      afterBreak = false;
      if (child.type === "text") {
        let value = child.value ?? "";
        // The line break Markdown writes after a `br` is not a second one.
        if (wasBreak) value = value.replace(/^(?:\r\n|\r|\n)/, "");
        value.split(/(\r\n|\r|\n)/).forEach((part, index) => {
          if (index % 2) {
            this.need("hardBreak");
            out.push(withMarks({ type: "hardBreak" }));
          } else if (part) out.push(withMarks({ type: "text", text: part }));
        });
        continue;
      }
      if (child.type !== "element") throw new Unmappable(child.type);
      const tag = child.tagName ?? "";
      const inner = child.children ?? [];
      const props = child.properties ?? {};
      switch (tag) {
        case "strong":
          this.need("bold");
          out.push(...this.inline(inner, [...marks, { type: "bold" }]));
          break;
        case "em":
          this.need("italic");
          out.push(...this.inline(inner, [...marks, { type: "italic" }]));
          break;
        case "del":
          this.need("strike");
          out.push(...this.inline(inner, [...marks, { type: "strike" }]));
          break;
        case "code": {
          this.need("code");
          if (!inner.every((part) => part.type === "text"))
            throw new Unmappable("code");
          const text = inner.map((part) => part.value ?? "").join("");
          if (/[\r\n]/.test(text)) throw new Unmappable("code");
          if (text)
            out.push({
              type: "text",
              text,
              marks: [...marks, { type: "code" }],
            });
          break;
        }
        case "a":
          out.push(...this.link(child, marks));
          break;
        case "spoiler":
          this.need("spoiler");
          out.push(...this.inline(inner, [...marks, this.spoiler(child)]));
          break;
        case "br":
          this.need("hardBreak");
          out.push(withMarks({ type: "hardBreak" }));
          afterBreak = true;
          break;
        case "img":
          this.need("image");
          out.push(
            withMarks({
              type: "image",
              attrs: {
                form:
                  this.context.processed.charAt(
                    child.position?.start?.offset ?? -1,
                  ) === "<"
                    ? "html"
                    : "md",
                src: props.src === undefined ? null : String(props.src),
                alt: props.alt === undefined ? null : String(props.alt),
                width: dimension(props.width),
                height: dimension(props.height),
              },
            }),
          );
          break;
        case "spoilerimg":
          this.need("spoilerImage");
          out.push(
            withMarks({
              type: "spoilerImage",
              attrs: {
                src: props.src === undefined ? null : String(props.src),
                alt: props.alt === undefined ? null : String(props.alt),
                width: dimension(props.width),
                height: dimension(props.height),
              },
            }),
          );
          break;
        case "mention": {
          this.need("mention");
          const username = inner.map((part) => part.value ?? "").join("");
          if (!inner.every((part) => part.type === "text") || !username)
            throw new Unmappable("mention");
          out.push(
            withMarks({ type: "mention", attrs: { username, id: null } }),
          );
          break;
        }
        case "game-card":
        case "game-grid":
          this.need("gameEmbed");
          if (inner.length) throw new Unmappable(tag);
          out.push(
            withMarks({
              type: "gameEmbed",
              attrs:
                tag === "game-card"
                  ? {
                      kind: props.variant === "mini" ? "mini" : "card",
                      slugsRaw: String(props.slug ?? ""),
                    }
                  : {
                      kind: props.auto === "true" ? "grid-auto" : "grid",
                      slugsRaw: String(props.slugs ?? ""),
                    },
            }),
          );
          break;
        default:
          throw new Unmappable(tag);
      }
    }
    return merge(out);
  }

  private link(node: HastNode, marks: RichMark[]): RichNode[] {
    if (marks.some((mark) => mark.type === "link"))
      throw new Unmappable("link in a link");
    const href = String(node.properties?.href ?? "");
    const children = node.children ?? [];
    if (dialectHas(this.context.dialect, "link")) {
      if (!usesProtocol(href, LINK_PROTOCOLS)) throw new Unmappable("link");
      const title = node.properties?.title;
      return this.inline(children, [
        ...marks,
        {
          type: "link",
          attrs: { href, title: title === undefined ? null : String(title) },
        },
      ]);
    }
    // Without links, only an address the page links by itself, written as
    // its text.
    const text = children.map((child) => child.value ?? "").join("");
    if (
      children.length === 1 &&
      children[0].type === "text" &&
      autolinkShaped(text, href)
    )
      return this.inline(children, marks);
    throw new Unmappable("link");
  }
}

/** A task item's checkbox taken out of it, and what is left. */
function taskBox(item: HastNode) {
  const children = [...(item.children ?? [])];
  const strip = (list: HastNode[]) => {
    const at = list.findIndex((child) => !whitespace(child));
    const box = list[at];
    if (box?.tagName !== "input") return null;
    list.splice(at, 1);
    const next = list[at];
    if (next?.type === "text" && next.value?.startsWith(" "))
      list[at] = { ...next, value: next.value.slice(1) };
    return Boolean(box.properties?.checked);
  };
  let checked = strip(children);
  if (checked === null) {
    const at = children.findIndex((child) => !whitespace(child));
    const first = children[at];
    if (first?.tagName === "p") {
      const inner = [...(first.children ?? [])];
      checked = strip(inner);
      children[at] = { ...first, children: inner };
    }
  }
  if (checked === null) throw new Unmappable("task item");
  return { checked, rest: children };
}

const sameMarks = (one?: RichMark[], other?: RichMark[]) =>
  marksKey(one) === marksKey(other);

/** Neighbouring texts with the same marks as one, and no empty text. */
export function merge(nodes: RichNode[]): RichNode[] {
  const out: RichNode[] = [];
  for (const node of nodes) {
    if (node.type === "text" && !node.text) continue;
    const last = out.at(-1);
    if (
      node.type === "text" &&
      last?.type === "text" &&
      sameMarks(last.marks, node.marks)
    )
      out[out.length - 1] = { ...last, text: `${last.text}${node.text}` };
    else out.push(node);
  }
  return out;
}

/** The text blocks of some blocks, in reading order. */
export function textblocks(nodes: readonly RichNode[], found: RichNode[] = []) {
  for (const node of nodes) {
    if (
      node.type === "paragraph" ||
      node.type === "heading" ||
      node.type === "codeBlock" ||
      node.type === "detailsSummary"
    )
      found.push(node);
    else if (node.content) textblocks(node.content, found);
  }
  return found;
}

const groupOf = (node: RichNode) =>
  node.marks?.find((mark) => mark.type === "spoiler")?.attrs?.group as
    string | null | undefined;

const bridge = (node: RichNode) =>
  node.type === "hardBreak" ||
  (node.type === "text" && !(node.text ?? "").trim());

/**
 * A spoiler's group, settled once its pieces are all read: a line break or a
 * space between two pieces of one spoiler is covered with them, so it is
 * written as one `||...||`; a spoiler that is one run in one block, with no
 * spoiler against it, has no group (as one typed in the editor); one that
 * spans blocks, or touches another, keeps its group so it is written as one
 * span and revealed as one.
 */
export function settleGroups(blocks: RichNode[]) {
  const runs = new Map<
    string,
    Array<{ block: RichNode; from: number; to: number }>
  >();
  for (const block of textblocks(blocks)) {
    const items = block.content ?? [];
    // Bridges between two pieces of the same spoiler.
    for (let index = 0; index < items.length; index++) {
      if (!bridge(items[index]) || groupOf(items[index]) !== undefined)
        continue;
      let end = index;
      while (
        end < items.length &&
        bridge(items[end]) &&
        groupOf(items[end]) === undefined
      )
        end++;
      const before = index > 0 ? groupOf(items[index - 1]) : undefined;
      const after = end < items.length ? groupOf(items[end]) : undefined;
      if (before && before === after) {
        const mark = items[index - 1].marks!.find(
          (one) => one.type === "spoiler",
        )!;
        for (let at = index; at < end; at++)
          items[at] = {
            ...items[at],
            marks: [...(items[at].marks ?? []), { ...mark }],
          };
      }
      index = end;
    }
    block.content = items.length ? merge(items) : undefined;
    if (!block.content) delete block.content;
    // Each group's runs in this block.
    const content = block.content ?? [];
    for (let index = 0; index < content.length; index++) {
      const group = groupOf(content[index]);
      if (!group) continue;
      let end = index;
      while (end + 1 < content.length && groupOf(content[end + 1]) === group)
        end++;
      const list = runs.get(group) ?? [];
      list.push({ block, from: index, to: end });
      runs.set(group, list);
      index = end;
    }
  }
  for (const [, list] of runs) {
    if (list.length !== 1) continue;
    const [{ block, from, to }] = list;
    const content = block.content ?? [];
    if (groupOf(content[from - 1] ?? ({} as RichNode)) !== undefined) continue;
    if (groupOf(content[to + 1] ?? ({} as RichNode)) !== undefined) continue;
    for (let at = from; at <= to; at++)
      content[at] = {
        ...content[at],
        marks: content[at].marks!.map((mark) =>
          mark.type === "spoiler"
            ? { type: "spoiler", attrs: { group: null } }
            : mark,
        ),
      };
    block.content = merge(content);
  }
}

/** A piece of a text's tree as the editor's blocks, or `Unmappable`. */
export function mapTree(tree: HastNode, context: MapContext): RichNode[] {
  const blocks = new Mapper(context).blocks(tree.children ?? []);
  settleGroups(blocks);
  return blocks;
}
