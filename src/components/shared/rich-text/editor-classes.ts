import { cn } from "@/shared/utils/utils";

/*
 * The rich text editors' looks, as class strings, so the editors, their
 * skeletons and the views inside them read one set. ProseMirror draws the
 * text's elements itself (paragraphs, lists, the spoiler span, the
 * suggestion being typed), so they are reached from the editable with
 * arbitrary variants rather than a stylesheet.
 */

/**
 * Code highlighted as the editor's own Markdown highlighting had it: the
 * keywords in the bright accent, strings and meta in blue, names and tags
 * in green, numbers in the warning tone, comments muted. lowlight writes
 * highlight.js's class names (`highlight.ts`).
 */
export const codeHighlightClass = cn(
  "[&_.hljs-keyword]:text-brand-bright [&_.hljs-type]:text-brand-bright [&_.hljs-attr]:text-brand-bright [&_.hljs-attribute]:text-brand-bright",
  "[&_.hljs-string]:text-info [&_.hljs-regexp]:text-info [&_.hljs-meta]:text-info",
  "[&_.hljs-title]:text-success [&_.hljs-tag]:text-success [&_.hljs-name]:text-success [&_.hljs-addition]:text-success",
  "[&_.hljs-number]:text-warning [&_.hljs-literal]:text-warning [&_.hljs-symbol]:text-warning",
  "[&_.hljs-comment]:text-muted [&_.hljs-comment]:italic [&_.hljs-deletion]:text-danger",
);

/** What every editable shares, whatever its dialect. */
const editableBase = cn(
  "outline-none",
  // The placeholder, on the empty document's one line.
  "[&_.is-editor-empty]:before:pointer-events-none [&_.is-editor-empty]:before:float-left [&_.is-editor-empty]:before:h-0 [&_.is-editor-empty]:before:text-muted [&_.is-editor-empty]:before:content-[attr(data-placeholder)]",
  // A spoiler while it is written: a dashed underline on the hover fill,
  // the words still readable (the page covers them with a hatch).
  "[&_[data-type=spoiler]]:rounded-4 [&_[data-type=spoiler]]:bg-hover [&_[data-type=spoiler]]:underline [&_[data-type=spoiler]]:decoration-muted [&_[data-type=spoiler]]:decoration-dashed [&_[data-type=spoiler]]:decoration-1 [&_[data-type=spoiler]]:underline-offset-3",
  // The `@name` being typed while its people are listed.
  "[&_.suggestion]:rounded-4 [&_.suggestion]:bg-brand-wash [&_.suggestion]:text-brand-bright",
  // A selected atom (a picture, a game, a source block).
  "[&_.ProseMirror-selectednode]:rounded-6 [&_.ProseMirror-selectednode]:outline-solid [&_.ProseMirror-selectednode]:outline-2 [&_.ProseMirror-selectednode]:outline-offset-2 [&_.ProseMirror-selectednode]:outline-brand-bright",
  // The cursor between two blocks, in the theme's text colour.
  "[&_.ProseMirror-gapcursor]:after:border-fg",
  codeHighlightClass,
);

/**
 * Lists, with the page's markers for each depth (`MarkdownList`): the
 * editors' and the compact texts' (`RichText`).
 */
export const listClass = cn(
  "[&_ul]:grid [&_ul]:gap-1 [&_ul]:pl-5 [&_ul]:list-disc [&_ul_ul]:list-[circle] [&_ul_ul_ul]:list-[square]",
  "[&_ol]:grid [&_ol]:gap-1 [&_ol]:pl-5 [&_ol]:list-decimal [&_ol_ol]:list-[lower-alpha] [&_ol_ol_ol]:list-[lower-roman]",
  "[&_li]:marker:text-dim",
  // A checklist's box is its marker, and a ticked item reads done. An item
  // is found by `data-checked`: TipTap's own view of a task item draws no
  // `data-type`, so the box sat on a line of its own above the words.
  "[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0",
  "[&_li[data-checked]]:flex [&_li[data-checked]]:items-start [&_li[data-checked]]:gap-2",
  "[&_li[data-checked]>label]:mt-0.75 [&_li[data-checked]>label]:flex-none [&_li[data-checked]>div]:min-w-0 [&_li[data-checked]>div]:flex-1",
  "[&_li[data-checked=true]>div]:text-muted [&_li[data-checked=true]>div]:line-through",
);

/*
 * Inline code's fill, in both editors: `bg-line`, not the page's inset.
 * The page draws the chip in the inset well, a step darker than the card it
 * sits on, but in the dark themes the inset well is the field's own fill
 * (`--field-fill`), so in an editor the chip vanished and only its padding
 * showed. The line tone is translucent, a step off whatever is under it:
 * the field, the full screen's surface, white in light.
 */

/**
 * The full editor's text: the page's own Markdown look (`markdown-body`,
 * the class `MarkdownContent` draws in), so what is written looks as it
 * will be read, with the editor's additions. 224px at least, which with the
 * length row under it is the Markdown editor's 250 and its 2px bar, so the
 * frame keeps the loading shell's height.
 */
export const fullEditableClass = cn(
  "markdown-body min-h-56 px-4 py-4",
  editableBase,
  listClass,
  // Inline code only, not a code block's. Important because
  // `.markdown-body code` is unlayered, so a plain utility loses to it.
  "[&_:not(pre)>code]:bg-line!",
);

/**
 * The long editor's text (the review, the showcase, the Studio's text
 * block): a source editor's lines as typed, as the compact field's, at the
 * long editor's 13px on 1.65, the size its looks are tuned to
 * (`FULL_LOOKS` in `source-looks.ts`), in the interface's own face. Its
 * minimum height is the caller's, on the text itself, so a click anywhere
 * in the stage puts the caret in it. A tab is four columns, as in the
 * compact field.
 */
export const fullSourceEditableClass = cn(
  "min-w-0 px-4 py-4 text-13 leading-[calc(var(--text-13)*1.65)] whitespace-pre-wrap text-fg [overflow-wrap:anywhere] [tab-size:4]",
  editableBase,
);

/**
 * The compact field's text: a comment field's type and spacing, its lines
 * as typed (the source editor's, docs/architecture/rich-text.md, section
 * 3). What the text's Markdown asks for is drawn by its decorations
 * (`source-looks.ts`), so nothing here reaches into the text's elements.
 * A tab, which Tab writes in a code block, is four columns, as the page
 * draws it (`rich-text-class.ts`): preflight already sets four on the
 * root, pinned here so the field and the page keep the same width.
 */
export const compactEditableClass = cn(
  "max-h-[min(40dvh,320px)] min-w-0 overflow-y-auto px-3 py-2.75 text-12 leading-[1.55] whitespace-pre-wrap text-fg [overflow-wrap:anywhere] [tab-size:4]",
  editableBase,
);

/**
 * A compact field's frame: today's comment field (the 3:1 field outline on
 * the field fill, 8px corners) around the text, with room at its end for
 * the emoji button, which sits over that corner outside the frame's own
 * element, so the frame's ring follows the text and not the button.
 */
export const compactFrameClass = cn(
  "flex min-w-0 rounded-8 border border-field bg-(--field-fill) pr-10 transition-colors duration-(--motion-quick) pointer-coarse:min-h-12 pointer-coarse:pr-12",
  "hover:not-focus-within:border-field-hover",
  "has-[:focus-visible]:border-brand-bright has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-bright",
  "data-invalid:border-danger data-invalid:outline-solid data-invalid:outline-3 data-invalid:-outline-offset-1 data-invalid:outline-danger/14",
  "data-disabled:cursor-not-allowed data-disabled:bg-inset data-disabled:opacity-60",
);

/** The full editor's frame: the field outline around tabs, bar and text. */
export const fullFrameClass = cn(
  "flex min-w-0 flex-col overflow-hidden rounded-10 border border-field bg-(--field-fill) transition-colors duration-(--motion-quick)",
  // The frame is the field: it takes a field's focus (the accent edge and
  // the 2px ring) whenever the text has focus, after a click as after Tab,
  // read from the editable itself rather than `:focus-within`, which the
  // tabs and the bar's buttons would set off with rings of their own.
  "has-[[contenteditable]:focus]:border-brand-bright has-[[contenteditable]:focus]:outline-solid has-[[contenteditable]:focus]:outline-2 has-[[contenteditable]:focus]:outline-offset-2 has-[[contenteditable]:focus]:outline-brand-bright",
);

/** The row of the tabs, the counter and the full screen button. */
export const fullTabsRowClass =
  "flex min-h-10 flex-none items-stretch justify-between gap-2 border-b border-line bg-panel px-2";

/**
 * The formatting bar: the row of its groups (`fullToolbarRowClass`) and, in
 * a showcase, the "+" after it, which stays put while the row scrolls.
 */
export const fullToolbarClass =
  "flex flex-none items-center border-b border-line bg-raised";

/**
 * The bar's groups, scrolling sideways on a phone with the scrollbar
 * hidden. The edge with more beyond it fades (`useScrollFade`, as the site's
 * other scrolling rows), and a button the keyboard reaches is scrolled 28px
 * clear of that fade (`scroll-px-7`).
 */
export const fullToolbarRowClass =
  "flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-2 py-1.5 scroll-px-7 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

/** The full editor's foot: the length (and a notice) under the text. */
export const fullFootClass =
  "flex min-h-7 flex-none items-center gap-3 border-t border-line bg-panel px-3 py-1";

/** A button on the formatting bar, 31px, its state on its fill. */
export const toolbarButtonClass = cn(
  "inline-flex size-7.75 flex-none cursor-pointer items-center justify-center gap-0.5 rounded-6 text-muted",
  "transition-[color,background-color,scale] duration-(--motion-quick) hover:bg-hover hover:text-fg active:scale-96",
  "data-popup-open:bg-hover data-popup-open:text-fg aria-pressed:bg-brand-wash aria-pressed:text-brand-bright",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
  "disabled:cursor-not-allowed disabled:opacity-50",
);
