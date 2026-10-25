import { cva, type VariantProps } from "class-variance-authority";
import { buttonClass, iconButtonClass } from "@/components/ui/button";
import { cn } from "@/shared/utils/utils";

/**
 * The look of a dialog, for callers that want the site's own instead of
 * drawing one. `dialog.tsx` stays unstyled on purpose: forty dialogs already
 * pass their own classes to it, and changing its default would restyle all of
 * them at once. This is opt-in, the way the tab classes are.
 *
 *   <Dialog.Overlay className={dialogBackdropClass()} />
 *   <Dialog.Content className={dialogPopupClass({ size: "sm", tone: "danger" })}>
 *
 * A bottom sheet on a phone, with the home indicator's inset under its last
 * row, and a centred card from 621px. Settings had four copies of that with
 * four radii, three widths and z-indexes from 120 to 151, and only two of
 * them remembered the safe area. Plain functions in a plain module, so a
 * Server Component can call them too.
 *
 * A dialog that can open from inside another one (the phone drawer is a
 * dialog, so anything its account menu opens) gives its overlay
 * `forceRender`: Base UI skips a nested dialog's backdrop otherwise, and the
 * dialog underneath stays bright around the sheet.
 *
 * The veil reaches the scrollbar's strip too (`rootVeilClass`). A panel
 * against the window's right edge takes the strip as its own: the search
 * filters' drawer from 621px (`"drawer"`), a moderation case at every
 * width below 1024px (`"panel"`).
 */
export function dialogBackdropClass(
  className?: string,
  veil: Extract<RootVeil, "skin" | "drawer" | "panel"> = "skin",
) {
  return cn(
    "fixed inset-0 z-(--layer-dialog-backdrop) bg-black/55 backdrop-blur-[2px]",
    "transition-opacity duration-(--motion-normal) ease-(--ease-out)",
    "data-[ending-style]:opacity-0 data-[starting-style]:opacity-0",
    rootVeilClass(veil),
    className,
  );
}

/**
 * The root's colour under each veil the site draws: the canvas under that
 * veil, the colour a part of the page shows through it.
 */
const rootVeils = {
  /** The skin's veil (`dialogBackdropClass`), black at 55%. */
  skin: "[html:has(&:not([data-ending-style]))]:bg-[color-mix(in_srgb,var(--console-canvas)_45%,black)]",
  /**
   * The skin's veil under a drawer pinned to the window's right edge from
   * 621px (the search filters). The strip is beside the drawer there, not
   * beside the veil, and in the veil's grey it read as a gap between the
   * white drawer and the window's edge; the drawer's own surface
   * (`bg-panel`) carries it to the edge instead. Below 621px the drawer is
   * a sheet from the bottom, under the veil, which keeps the strip (a
   * phone's scrollbar overlays anyway).
   */
  drawer:
    "[html:has(&:not([data-ending-style]))]:bg-[color-mix(in_srgb,var(--console-canvas)_45%,black)] sm:[html:has(&:not([data-ending-style]))]:bg-panel",
  /**
   * Under a panel against the right edge at every width it shows (a
   * moderation case: the whole window on a phone, pinned to the right on a
   * tablet), so the strip is always beside it: its surface, `bg-panel`.
   */
  panel: "[html:has(&:not([data-ending-style]))]:bg-panel",
  /**
   * `--overlay-scrim`, a theme's own (the phone's drawer, the
   * notifications): its canvas under it is a token beside it,
   * `--overlay-scrim-root`.
   */
  scrim: "[html:has(&:not([data-ending-style]))]:bg-(--overlay-scrim-root)",
  /**
   * The scrim over the skin's veil: a long editor's full screen opened from
   * a dialog (`full-editor.tsx`), where the page shows through both. Its
   * selector starts at `:root`, which outweighs the skin's `html`, so the
   * strip takes both veils whichever rule the stylesheet puts last.
   */
  scrimOverSkin:
    "[:root:has(&:not([data-ending-style]))]:bg-[color-mix(in_srgb,color-mix(in_srgb,var(--console-canvas)_45%,black)_var(--overlay-scrim-keep),var(--overlay-scrim-ink))]",
  /** The cookie and cover dialogs', rgb(5 4 7) at 76%. */
  deep: "[html:has(&:not([data-ending-style]))]:bg-[color-mix(in_srgb,var(--console-canvas)_24%,rgb(5_4_7))]",
  /** The phone's search, rgb(6 5 8) at 78%. */
  search:
    "[html:has(&:not([data-ending-style]))]:bg-[color-mix(in_srgb,var(--console-canvas)_22%,rgb(6_5_8))]",
  /** The badge dialogs' frame and the tier list's, rgb(4 3 8) at 72%. */
  frame:
    "[html:has(&:not([data-ending-style]))]:bg-[color-mix(in_srgb,var(--console-canvas)_28%,rgb(4_3_8))]",
  /** The picture viewer's, black at 90%. */
  viewer:
    "[html:has(&:not([data-ending-style]))]:bg-[color-mix(in_srgb,var(--console-canvas)_10%,black)]",
} as const;

export type RootVeil = keyof typeof rootVeils;

/**
 * On a modal's backdrop, whatever draws it (the skin, a legacy sheet's own
 * class, the picture viewer): the page keeps room for a classic scrollbar
 * (`scrollbar-gutter: stable` on the root, reset.css), so it does not shift
 * when a modal hides the bar, and a fixed backdrop covers the viewport,
 * which ends before that strip. The strip showed the root's own colour,
 * bright beside the veil (15px at the right edge on Windows). While the
 * backdrop is in the page and not leaving, the root takes the canvas under
 * the same veil (the canvas at 45% is the canvas under black at 55%),
 * fading with it; only its colour changes, so nothing moves. A backdrop in a
 * new colour adds its veil above.
 */
export function rootVeilClass(veil: RootVeil) {
  return cn(
    rootVeils[veil],
    "[html:has(&)]:transition-[background-color] [html:has(&)]:duration-(--motion-normal) [html:has(&)]:ease-(--ease-out)",
  );
}

const popupVariants = cva(
  [
    // Phone: pinned to the bottom edge, rising from it.
    "fixed inset-x-0 bottom-0 z-(--layer-dialog) flex max-h-[calc(100dvh-20px)] flex-col gap-4",
    "overflow-y-auto overscroll-contain rounded-t-16 border border-b-0 border-control bg-panel",
    "px-4.5 pt-5 pb-[max(20px,env(safe-area-inset-bottom))] text-fg outline-none",
    "shadow-[0_28px_80px_var(--shadow-modal)]",
    "transition-[opacity,translate,scale] duration-(--motion-normal) ease-(--ease-out)",
    "data-[ending-style]:translate-y-4 data-[ending-style]:opacity-0",
    "data-[starting-style]:translate-y-4 data-[starting-style]:opacity-0",
    // From 621px: a card in the middle of the window.
    "sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-h-[calc(100dvh-32px)]",
    "sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-16 sm:border-b sm:p-6",
    "sm:data-[ending-style]:-translate-y-1/2 sm:data-[ending-style]:scale-[0.98]",
    "sm:data-[starting-style]:-translate-y-1/2 sm:data-[starting-style]:scale-[0.98]",
  ],
  {
    variants: {
      size: {
        sm: "sm:w-[min(420px,calc(100vw-32px))]",
        md: "sm:w-[min(500px,calc(100vw-32px))]",
        lg: "sm:w-[min(650px,calc(100vw-32px))]",
      },
      // A dialog that takes something away for good says so at its edge too,
      // not only in the colour of its button.
      tone: {
        default: "",
        danger: "border-danger/30",
      },
      // `flush` drops the popup's own padding and gap, for an editor whose
      // parts carry their inset: a header bar and a footer bar
      // (`dialogHeaderBarClass`, `dialogFooterBarClass`) around a body that
      // scrolls on its own or is inset by its own rules.
      inset: {
        padded: "",
        flush: "gap-0 p-0 sm:p-0",
      },
    },
    defaultVariants: { size: "md", tone: "default", inset: "padded" },
  },
);

type Extra = { className?: string };

export function dialogPopupClass({
  className,
  ...props
}: VariantProps<typeof popupVariants> & Extra = {}) {
  return cn(popupVariants(props), className);
}

/** The title row: the heading and its close button. */
export const dialogHeaderClass =
  "flex min-w-0 items-start justify-between gap-4";

/**
 * The title row of a flush popup: the same row as a bar, inset by 20px and
 * divided from the body under it, so the body can scroll alone.
 */
export const dialogHeaderBarClass = cn(
  dialogHeaderClass,
  "flex-none border-b border-line p-5",
);

export const dialogTitleClass =
  "m-0 text-18 font-[650] tracking-[-0.03em] text-pretty text-fg";

export const dialogDescriptionClass =
  "m-0 mt-1.5 text-12 leading-relaxed text-pretty text-dim";

/**
 * The site's icon button (`iconButtonClass`, 40px, 44px on a touch screen),
 * pulled into the corner so the X lines up with the dialog's edge.
 */
export const dialogCloseClass = iconButtonClass({
  size: "md",
  className: "-mt-1.5 -mr-1.5",
});

const markVariants = cva(
  "grid size-12 flex-none place-items-center rounded-12 border",
  {
    variants: {
      tone: {
        default: "border-brand/25 bg-brand-wash text-brand-bright",
        danger: "border-danger/30 bg-danger/10 text-danger",
      },
    },
    defaultVariants: { tone: "default" },
  },
);

/** The icon square a confirmation opens with. */
export function dialogMarkClass({
  className,
  ...props
}: VariantProps<typeof markVariants> & Extra = {}) {
  return cn(markVariants(props), className);
}

/**
 * The buttons at the foot. Stacked full width on a phone with the action
 * first, where the thumb is; side by side and to the right from 621px.
 */
export const dialogFooterClass =
  "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end";

/**
 * The buttons at the foot of a flush popup, as a bar with a divider. On a
 * phone the bar is the sheet's last row, so it keeps the home indicator's
 * inset the padded popup keeps under its own last row.
 */
export const dialogFooterBarClass = cn(
  dialogFooterClass,
  "flex-none border-t border-line px-5 pt-4.5 pb-[max(18px,env(safe-area-inset-bottom))] sm:pb-4.5",
);

/**
 * A dialog's answers: the site's large buttons (`buttonClass`, 44px).
 * `quiet` is Cancelar when two other answers stand beside it ("Criar como
 * rascunho" and "Criar lista"), so it does not read as a third choice.
 */
export function dialogActionClass({
  tone = "neutral",
  className,
}: { tone?: "primary" | "neutral" | "quiet" | "danger" } & Extra = {}) {
  return buttonClass({ tone, size: "lg", className });
}
