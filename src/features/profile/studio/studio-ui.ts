/**
 * The editor's recurring class lists. A plain module so a server component
 * (the route's skeleton) can read them as well as the client workspace.
 */

import { eyebrowClass } from "@/components/ui/eyebrow";
import { cn } from "@/shared/utils/utils";

/** A square icon control; 44px on touch screens, where it is a finger's target. */
export const iconButtonClass =
  "inline-grid size-9 flex-none cursor-pointer place-items-center rounded-8 border border-transparent bg-transparent p-0 text-dim transition-[background-color,color,border-color] duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent aria-pressed:bg-brand-wash aria-pressed:text-brand-bright pointer-coarse:size-11";

/** A compact labelled control in a bar: Preview, the device switch. */
export const barButtonClass =
  "inline-flex min-h-9 flex-none cursor-pointer items-center justify-center gap-2 rounded-8 border border-line bg-panel px-3 text-12 font-semibold text-fg no-underline transition-[background-color,border-color] duration-(--motion-quick) hover:border-line-strong hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:border-brand/40 aria-pressed:bg-brand-wash aria-pressed:text-brand-bright pointer-coarse:min-h-11";

export const publishButtonClass =
  "inline-flex min-h-9 flex-none cursor-pointer items-center justify-center gap-2 rounded-8 bg-brand px-3.5 text-12 font-semibold text-white transition-[background-color,opacity] duration-(--motion-quick) hover:bg-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:bg-raised disabled:text-muted pointer-coarse:min-h-11";

export const inputClass =
  "min-h-9.5 w-full min-w-0 rounded-8 border border-field bg-(--field-fill) px-3 text-13 font-normal text-fg outline-none transition-colors duration-(--motion-quick) placeholder:text-muted hover:border-field-hover focus:border-brand-bright focus-visible:outline-solid focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:bg-inset disabled:opacity-60 aria-invalid:border-danger pointer-coarse:min-h-11";

export const fieldLabelClass = "text-11 font-semibold text-dim";

/** A titled group inside a panel ("Content", "Look", "Visibility"). */
export const panelGroupClass =
  "flex flex-col gap-3 border-b border-line px-4 py-4 last:border-b-0";

/**
 * A group's heading in the properties ("Conteúdo", "Aparência", "Em telas
 * menores"): a heading over fields, so a size above their labels (11px in
 * the dim grey) and the switches' names (12px medium), and under the
 * panel's title (15px). At the labels' size and weight it read as one more
 * label, and at 13px "Conteúdo" over "Banner" still read as two rows of one
 * rank (2026-10-26).
 */
export const panelHeadingClass = "text-14 font-semibold text-fg";

/**
 * A small label in a panel over rows rather than fields: a palette category,
 * a column in the layers, a group of shortcuts, the properties' name in its
 * bar. The site's small label, in the text's own colour.
 */
export const panelLabelClass = cn(eyebrowClass, "text-fg");

/**
 * The stage: the room the canvas scrolls in and the frame the device is
 * drawn in. The workspace and its loading state draw both with these, so
 * the hand-over between them keeps every edge. The gutter is kept even
 * without a scrollbar: a scrollbar that came and went would change the
 * room, and with it the zoom, and with that the height that made it come.
 */
export const stageRoomClass =
  "min-h-0 flex-1 overflow-auto overscroll-contain [scrollbar-gutter:stable] lg:bg-page lg:p-4 xl:p-6";

export const stageFrameClass =
  "min-h-full bg-canvas lg:mx-auto lg:overflow-clip lg:rounded-16 lg:border lg:border-line lg:shadow-[0_10px_40px_var(--shadow-soft)]";

/**
 * Room above the first section for its tab and the bar of a selected
 * block, as `--studio-top` (the page box pads itself by it), and less of it
 * in the preview, where neither is drawn.
 */
export const stageTopClass =
  "[--studio-top:2.5rem] pointer-coarse:[--studio-top:3.75rem]";
export const stagePreviewTopClass = "[--studio-top:1rem]";

/** The bottom toolbar's columns: each as wide as its label while there is room. */
export const toolbarGridClass = "grid-cols-[repeat(6,minmax(0,auto))]";

export const overlayClass =
  "fixed inset-0 z-(--layer-dialog-backdrop) bg-(--overlay-scrim) backdrop-blur-[3px] transition-opacity duration-(--motion-enter) data-[ending-style]:opacity-0 data-[starting-style]:opacity-0";

/**
 * A centred dialog: confirmations, the conflict. Studio's own, on its editor
 * surface (`bg-overlay`), not the site's skin; its corners are the 16px every
 * dialog has.
 */
export const dialogClass =
  "fixed top-1/2 left-1/2 z-(--layer-dialog) flex w-[min(440px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-16 border border-control bg-overlay p-5 text-fg shadow-[0_24px_70px_var(--overlay-shadow)] outline-0 transition-[opacity,scale] duration-(--motion-normal) data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0";

/** A bottom sheet on a phone or tablet: Add, Layers, Properties. */
export const sheetClass =
  "fixed inset-x-0 bottom-0 z-(--layer-dialog) flex max-h-[min(86dvh,720px)] flex-col rounded-t-16 border border-b-0 border-control bg-overlay pb-[env(safe-area-inset-bottom)] text-fg shadow-[0_-18px_60px_var(--overlay-shadow)] outline-0 transition-[opacity,translate] duration-(--motion-normal) data-[ending-style]:translate-y-6 data-[ending-style]:opacity-0 data-[starting-style]:translate-y-6 data-[starting-style]:opacity-0 sm:inset-x-3 sm:mx-auto sm:max-w-[640px]";

export const dangerButtonClass =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-10 border border-danger/40 bg-danger/10 px-4 text-13 font-semibold text-danger transition-[background-color] duration-(--motion-quick) hover:bg-danger/20 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11";
