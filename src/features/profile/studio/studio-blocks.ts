import {
  BLOCKS,
  BLOCK_TYPES,
  type BlockType,
  type ProfileBlock,
} from "@/features/profile/layout/layout-blocks";

/**
 * Whether removing a block would throw away something its owner wrote or
 * chose by hand: the words of a text or a heading, a picked screenshot, a
 * hand-picked shelf of games. Those ask first; a block that only shows data
 * the profile already has comes back as it was with undo, or by adding it
 * again.
 */
export function hasAuthoredContent(block: ProfileBlock) {
  switch (block.type) {
    case "text":
      return block.config.body.trim().length > 0;
    case "heading":
      return block.config.text.trim().length > 0;
    case "image":
      return (
        block.config.screenshot !== null ||
        block.config.caption.trim().length > 0
      );
    case "games":
      return (
        block.config.source === "selected" && block.config.slugs.length > 0
      );
    default:
      return false;
  }
}

/** Hidden on every device: still in the layout, shown to nobody. */
export function hiddenEverywhere(block: ProfileBlock) {
  return (
    !block.visibility.mobile &&
    !block.visibility.tablet &&
    !block.visibility.desktop
  );
}

// The characters the layout's text rules refuse (`layout-blocks.ts`): every
// control character on one line, and all but tab and line breaks in a body.
const LINE_CONTROLS = /[\u0000-\u001f\u007f-\u009f]/gu;
const BODY_CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/gu;

/**
 * A one-line field's text as the layout accepts it. A paste with line
 * breaks or tabs becomes one line, with a space where each break was, so the
 * owner never meets a refusal for something they cannot see.
 */
export function oneLine(value: string) {
  return value.replace(/[\r\n\t]+/g, " ").replace(LINE_CONTROLS, "");
}

/** A Markdown body as the layout accepts it: tabs and line breaks stay. */
export function bodyText(value: string) {
  return value.replace(BODY_CONTROLS, "");
}

/**
 * Text folded for a search: lower case and without accents, so "secao"
 * finds "Seção" and "CAPTURA" finds "capturas".
 */
export function searchKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .trim();
}

/**
 * The block types whose name or description, in the reader's language,
 * holds every word of the query, in the registry's order. An empty query
 * is every type.
 */
export function searchBlockTypes(query: string, lang: 0 | 1 | 2): BlockType[] {
  const words = searchKey(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...BLOCK_TYPES];
  return BLOCK_TYPES.filter((type) => {
    const text = searchKey(
      `${BLOCKS[type].name[lang]} ${BLOCKS[type].description[lang]}`,
    );
    return words.every((word) => text.includes(word));
  });
}
