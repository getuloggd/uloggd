import type {
  InlineLook,
  LineLook,
} from "@/shared/text/markdown/source-reading";
import { cn } from "@/shared/utils/utils";

/*
 * The compact field's live formatting, as utilities on the decorations
 * (`extensions/source-formatting.ts`, docs/architecture/rich-text.md,
 * section 3). Discord's way: the markers stay, a step dimmer, and what is
 * between them takes the look the page gives it. In the compact chunk only,
 * not in `editor-classes.ts`, which pages with a skeleton load.
 *
 * Nothing here changes a line's height: a line in another size (a heading,
 * code) keeps the text's own line height (`lineHeight`), no look adds
 * vertical padding or a border, and the chips' padding is sideways only.
 */

/** The text's line height, 1.55 of the field's 12px. */
const lineHeight = "leading-[calc(var(--text-12)*1.55)]";

/**
 * A spoiler as its author sees it, as Discord shows one: the words readable
 * on a band in the warning tone a revealed spoiler leaves on the page
 * (`SpoilerMark`), in every theme. Twice that trace's strength: at 10% the
 * band was 1.12 to 1.2:1 against the field in the dark themes, no band at
 * all; at 22% it is 1.4 to 1.55:1, and the words on it stay 9:1 or more.
 * Black stays for scrims over artwork (`frontend-styling.md`).
 */
const spoilerFill = "bg-warning/22";

/** Inline code's chip: the editors' `bg-line`, in the monospace face. */
const codeChip = "bg-line font-mono text-11";

export const inlineLookClass: Record<InlineLook, string> = {
  marker: "text-dim",
  strong: "font-semibold",
  emphasis: "italic",
  strike: "line-through",
  // The chip is three pieces (a marker splits it), so its round ends and
  // its padding go on the backticks.
  codeOpen: cn(codeChip, "rounded-l-5 pl-1 text-dim"),
  code: codeChip,
  codeClose: cn(codeChip, "rounded-r-5 pr-1 text-dim"),
  spoilerOpen: cn(spoilerFill, "rounded-l-4 pl-0.5 text-dim"),
  spoiler: spoilerFill,
  spoilerClose: cn(spoilerFill, "rounded-r-4 pr-0.5 text-dim"),
  mention: "font-semibold text-brand-bright",
  link: "text-brand-bright underline decoration-brand-bright/40 underline-offset-2",
  url: "text-dim",
};

export const lineLookClass: Record<LineLook, string> = {
  // A code block's lines on one band, rounded at its two ends.
  code: cn("bg-line px-2 font-mono text-11", lineHeight),
  codeStart: "rounded-t-6",
  codeEnd: "rounded-b-6",
  // A little larger and bolder, on the text's own line height.
  heading: cn("text-13 font-bold", lineHeight),
  quote: "border-l-3 border-line-strong pl-2 text-dim",
  table: cn("font-mono text-11", lineHeight),
  tableHead: "font-semibold",
};
