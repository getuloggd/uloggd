import type {
  InlineLook,
  LineLook,
} from "@/shared/text/markdown/source-reading";
import { cn } from "@/shared/utils/utils";

/*
 * The source editors' live formatting, as utilities on the decorations
 * (`extensions/source-formatting.ts`, docs/architecture/rich-text.md,
 * section 3). Discord's way: the markers stay, a step dimmer, and what is
 * between them takes the look the page gives it. In the editors' chunk
 * only, not in `editor-classes.ts`, which pages with a skeleton load.
 *
 * Two tables: the compact field's, tuned to its 12px, and the long
 * editor's (`FULL_LOOKS`), tuned to its 13px, with the looks only the
 * showcase draws. Nothing here changes a line's height: a line in another
 * size (a heading, code) keeps the text's own line height, no look adds
 * vertical padding or a border above or below, and the chips' padding is
 * sideways only.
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

/**
 * Inline code's chip: the editors' `bg-line`, in the monospace face, not
 * the page's inset. The page draws the chip in the inset well, a step
 * darker than the card it sits on, but in the dark themes the inset well
 * is the field's own fill (`--field-fill`), so in an editor the chip
 * vanished and only its padding showed. The line tone is translucent, a
 * step off whatever is under it: the field, the full screen's surface,
 * white in light. The code band and the long editor's chip take it too.
 */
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
  // Only the showcase draws these, and no compact field holds one.
  game: "",
  done: "",
};

export const lineLookClass: Record<LineLook, string> = {
  // A code block's lines on one band, rounded at its two ends.
  code: cn("bg-line px-2 font-mono text-11", lineHeight),
  codeStart: "rounded-t-6",
  codeEnd: "rounded-b-6",
  // A little larger and bolder, on the text's own line height, whatever
  // its level: a note's headings look as they did before the levels.
  heading: cn("text-13 font-bold", lineHeight),
  h1: "",
  h2: "",
  h3: "",
  h4: "",
  h5: "",
  h6: "",
  quote: "border-l-3 border-line-strong pl-2 text-dim",
  table: cn("font-mono text-11", lineHeight),
  tableHead: "font-semibold",
  // Only the showcase draws these, and no compact field holds one.
  callout: "",
  toneInfo: "",
  toneSuccess: "",
  toneWarning: "",
  toneDanger: "",
  toneNeutral: "",
  region: "",
  details: "",
};

/** The long editor's line height, 1.65 of its 13px. */
const fullLineHeight = "leading-[calc(var(--text-13)*1.65)]";

/** Its code chip and code band, a step under its text, as the compact's. */
const fullCodeChip = "bg-line font-mono text-12";

/**
 * The long editor's looks (the review, the showcase, the Studio's text
 * block), in the shape the formatting extension takes as its `looks`: the
 * compact field's, a size up, and the showcase's own. A heading grows with
 * its level (16, 15, 14, then 13px, the text's size, bold) on the text's
 * line height; a callout takes a 3px edge in its type's tone, as the
 * page's box (`md-alert`); a region (`<center>`, `<dark>`, `<pt>`...) a
 * dashed edge, neither centred nor hidden, as the field shows every
 * region's words; a disclosure (`<details>`) a quiet edge; a game's slugs
 * a chip in the success tone, apart from a mention's accent and a
 * spoiler's band; a ticked item's words muted and struck, as the page has
 * them. The edges never meet on one line, whose classes are joined as they
 * come: the reading gives a line one box's look, its innermost, and none
 * inside a quote, and leaves a game a spoiler covers on the band.
 */
export const FULL_LOOKS: {
  inline: Record<InlineLook, string>;
  line: Record<LineLook, string>;
} = {
  inline: {
    marker: "text-dim",
    strong: "font-semibold",
    emphasis: "italic",
    strike: "line-through",
    codeOpen: cn(fullCodeChip, "rounded-l-5 pl-1 text-dim"),
    code: fullCodeChip,
    codeClose: cn(fullCodeChip, "rounded-r-5 pr-1 text-dim"),
    spoilerOpen: cn(spoilerFill, "rounded-l-4 pl-0.5 text-dim"),
    spoiler: spoilerFill,
    spoilerClose: cn(spoilerFill, "rounded-r-4 pr-0.5 text-dim"),
    mention: "font-semibold text-brand-bright",
    link: "text-brand-bright underline decoration-brand-bright/40 underline-offset-2",
    url: "text-dim",
    game: "rounded-4 bg-success/12 px-0.5 text-success",
    done: "text-muted line-through",
  },
  line: {
    code: cn("bg-line px-2 font-mono text-12", fullLineHeight),
    codeStart: "rounded-t-6",
    codeEnd: "rounded-b-6",
    heading: cn("font-bold", fullLineHeight),
    h1: "text-16",
    h2: "text-15",
    h3: "text-14",
    h4: "text-13",
    h5: "text-13",
    h6: "text-13",
    quote: "border-l-3 border-line-strong pl-2 text-dim",
    table: cn("font-mono text-12", fullLineHeight),
    tableHead: "font-semibold",
    callout: "border-l-3 pl-2",
    toneInfo: "border-info",
    toneSuccess: "border-success",
    toneWarning: "border-warning",
    toneDanger: "border-danger",
    toneNeutral: "border-line-strong",
    region: "border-l-2 border-dashed border-line-strong pl-2",
    details: "border-l-3 border-line pl-2",
  },
};
