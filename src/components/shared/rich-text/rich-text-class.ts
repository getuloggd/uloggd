import { cn } from "@/shared/utils/utils";
import { listClass } from "./editor-classes";

/**
 * The compact texts' look (`RichText`), with the size and colour left to
 * the place that shows them (a comment's 13px dim, a moderation quote's
 * own). Blocks are a line apart, as the blank line that separates them in
 * the text; a spacer (`br`, a further blank line) is one more line, so a
 * text keeps the spacing it was written with. Bold is the text's bright
 * step, as in Markdown; inline code sits on the line step (`bg-line`), as
 * in the editors: the inset well was the dark page's own colour, so the
 * chip vanished and its padding read as stray spaces (2026-10-23); a
 * block scrolls sideways inside its own box, its tabs four columns wide
 * (preflight's width, pinned), as the field that wrote them shows them
 * (`compactEditableClass`).
 *
 * A module of its own: the lazy boundary (`lazy-rich-text.tsx`) draws the
 * same element without the renderer, and `editor-classes.ts`, which every
 * page with an editor's skeleton loads, does not carry it.
 */
export const richTextClass = cn(
  "min-w-0 [overflow-wrap:anywhere]",
  "[&>:not(br):not(:first-child)]:mt-[1lh]",
  "[&_strong]:font-semibold [&_strong]:text-fg",
  "[&_code]:rounded-5 [&_code]:bg-line [&_code]:px-1.25 [&_code]:py-px [&_code]:text-12 [&_code]:text-fg",
  "[&_pre_code]:rounded-none [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre]:[tab-size:4]",
  listClass,
);
