import {
  getExtensionField,
  type AnyExtension,
  type Mark,
  type Node,
} from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { StarterKit } from "@tiptap/starter-kit";
import {
  DIALECTS,
  dialectHas,
  LINK_PROTOCOLS,
  usesProtocol,
  type DialectName,
  type RichMarkName,
  type RichNodeName,
} from "@/shared/text/markdown/dialects";
import { Callout } from "./extensions/callout";
import { RichCodeBlock } from "./extensions/code-block";
import { Details, DetailsSummary } from "./extensions/details";
import { GameEmbed } from "./extensions/game-embed";
import { RichImage } from "./extensions/image";
import { RichMention } from "./extensions/mention";
import { Region } from "./extensions/region";
import { SourceBlock, SourceInline } from "./extensions/source-atoms";
import { SourceIds } from "./extensions/source-ids";
import { Spoiler } from "./extensions/spoiler";
import { SpoilerImage } from "./extensions/spoiler-image";

const allowedLink = (url: string) => usesProtocol(url, LINK_PROTOCOLS);

/**
 * The editor's extensions for a dialect (docs/architecture/rich-text.md,
 * section 3): exactly the nodes and marks `DIALECTS[dialect]` lists, plus
 * the editing behaviour StarterKit brings (undo, the drop and gap cursors,
 * the list keys).
 *
 * Plain extensions with no React and no DOM, so `getSchema(extensionsFor(d))`
 * builds in Node for the codec and its tests. The editors attach their views
 * by name, `extension.extend({ addNodeView })`, from `node-views/`, and the
 * mention suggestions with `.configure({ suggestion })`. Every extension is
 * listed flat (StarterKit's parts taken out of the kit), so each one can be
 * found by its name.
 *
 * Changed from StarterKit: no underline (Markdown has none); links only to
 * http, https and mailto, not made while typing a URL (the page links a
 * bare address itself); inline code that bold, a link or a spoiler can
 * wrap (a spoiler laid over code must cover it); the code block
 * highlighted; no trailing paragraph forced in, which would change the
 * text; and a single-line dialect's document holds one block.
 */
export function extensionsFor(dialect: DialectName): AnyExtension[] {
  const { multiline } = DIALECTS[dialect];
  const has = (type: RichNodeName | RichMarkName) => dialectHas(dialect, type);
  const on = (type: RichNodeName | RichMarkName) =>
    (has(type) ? {} : false) as Record<string, never> | false;
  const lists = has("bulletList") || has("orderedList") || has("taskList");

  const kit = StarterKit.configure({
    bold: on("bold"),
    italic: on("italic"),
    strike: on("strike"),
    code: on("code"),
    link: has("link") && {
      openOnClick: false,
      autolink: false,
      linkOnPaste: true,
      defaultProtocol: "https",
      isAllowedUri: allowedLink,
      shouldAutoLink: allowedLink,
    },
    blockquote: on("blockquote"),
    heading: on("heading"),
    horizontalRule: on("horizontalRule"),
    bulletList: on("bulletList"),
    orderedList: on("orderedList"),
    listItem: on("listItem"),
    listKeymap: lists ? {} : false,
    hardBreak: on("hardBreak"),
    codeBlock: false,
    underline: false,
    trailingNode: false,
  });

  // The kit's own parts, one level down: a part's helpers (the list item's
  // delete keymap) are added by the part itself when the editor resolves it.
  const parts = getExtensionField<() => AnyExtension[]>(kit, "addExtensions", {
    name: kit.name,
    options: kit.options,
    storage: kit.storage,
  })().map((part) => {
    if (part.name === "code")
      // StarterKit's code excludes every other mark.
      return (part as Mark).extend({ excludes: "code" });
    if (part.name === "doc" && !multiline)
      return (part as Node).extend({ content: "block" });
    return part;
  });

  const extensions: AnyExtension[] = [...parts];
  if (has("codeBlock"))
    extensions.push(
      RichCodeBlock.extend({ marks: has("spoiler") ? "spoiler" : "" }),
    );
  if (has("taskList"))
    extensions.push(TaskList, TaskItem.configure({ nested: true }));
  if (has("spoiler")) extensions.push(Spoiler);
  if (has("mention")) extensions.push(RichMention);
  if (has("gameEmbed")) extensions.push(GameEmbed);
  if (has("image")) extensions.push(RichImage);
  if (has("spoilerImage")) extensions.push(SpoilerImage);
  if (has("callout")) extensions.push(Callout);
  if (has("details")) extensions.push(Details, DetailsSummary);
  if (has("region")) extensions.push(Region);
  if (has("sourceBlock")) extensions.push(SourceBlock);
  if (has("sourceInline")) extensions.push(SourceInline);
  extensions.push(SourceIds);
  return extensions;
}
