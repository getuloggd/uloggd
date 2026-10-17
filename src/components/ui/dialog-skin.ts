import { cva, type VariantProps } from "class-variance-authority";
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
 */
export function dialogBackdropClass(className?: string) {
  return cn(
    "fixed inset-0 z-(--layer-dialog-backdrop) bg-black/55 backdrop-blur-[2px]",
    "transition-opacity duration-(--motion-normal) ease-(--ease-out)",
    "data-[ending-style]:opacity-0 data-[starting-style]:opacity-0",
    className,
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
    },
    defaultVariants: { size: "md", tone: "default" },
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

export const dialogTitleClass =
  "m-0 text-18 font-[650] tracking-[-0.03em] text-pretty text-fg";

export const dialogDescriptionClass =
  "m-0 mt-1.5 text-12 leading-relaxed text-pretty text-dim";

/** 40px, 44px on a touch screen, like every other icon button. */
export const dialogCloseClass = cn(
  "-mt-1.5 -mr-1.5 grid size-10 flex-none place-items-center rounded-10 text-muted pointer-coarse:size-11",
  "transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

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

const actionVariants = cva(
  [
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-10 border px-4 text-13 font-semibold whitespace-nowrap",
    "transition-[background-color,border-color,color,scale] duration-(--motion-quick)",
    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 active:not-disabled:scale-[0.98]",
    "disabled:cursor-not-allowed disabled:opacity-50",
  ],
  {
    variants: {
      tone: {
        primary:
          "border-brand bg-brand text-white hover:not-disabled:bg-brand-bright focus-visible:outline-brand-bright",
        neutral:
          "border-control bg-raised text-fg hover:not-disabled:border-line-strong hover:not-disabled:bg-hover focus-visible:outline-brand-bright",
        danger:
          "border-danger/40 bg-danger/10 text-danger hover:not-disabled:border-danger hover:not-disabled:bg-danger/20 focus-visible:outline-danger",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export function dialogActionClass({
  className,
  ...props
}: VariantProps<typeof actionVariants> & Extra = {}) {
  return cn(actionVariants(props), className);
}
