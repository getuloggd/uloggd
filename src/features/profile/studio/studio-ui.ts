/**
 * The editor's recurring class lists. A plain module so a server component
 * (the route's skeleton) can read them as well as the client workspace.
 */

/** A square icon control; 44px on touch screens, where it is a finger's target. */
export const iconButtonClass =
  "inline-grid size-9 flex-none cursor-pointer place-items-center rounded-8 border border-transparent bg-transparent p-0 text-dim transition-[background-color,color,border-color] duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent aria-pressed:bg-brand-wash aria-pressed:text-brand-bright pointer-coarse:size-11";

/** A compact labelled control in a bar: Preview, the device switch. */
export const barButtonClass =
  "inline-flex min-h-9 flex-none cursor-pointer items-center justify-center gap-2 rounded-8 border border-line bg-panel px-3 text-12 font-semibold text-fg no-underline transition-[background-color,border-color] duration-(--motion-quick) hover:border-line-strong hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:border-brand/40 aria-pressed:bg-brand-wash aria-pressed:text-brand-bright pointer-coarse:min-h-11";

export const publishButtonClass =
  "inline-flex min-h-9 flex-none cursor-pointer items-center justify-center gap-2 rounded-8 bg-brand px-3.5 text-12 font-semibold text-white transition-[background-color,opacity] duration-(--motion-quick) hover:bg-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:bg-raised disabled:text-muted pointer-coarse:min-h-11";

export const inputClass =
  "min-h-9.5 w-full min-w-0 rounded-8 border border-field bg-(--field-fill) px-3 text-13 font-normal text-fg outline-none transition-colors duration-(--motion-quick) placeholder:text-muted hover:border-field-hover focus:border-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:bg-inset disabled:opacity-60 aria-invalid:border-danger pointer-coarse:min-h-11";

export const fieldLabelClass = "text-11 font-semibold text-dim";

/** A titled group inside a panel ("Content", "Look", "Visibility"). */
export const panelGroupClass =
  "flex flex-col gap-3 border-b border-line px-4 py-4 last:border-b-0";

export const panelHeadingClass =
  "text-10 font-[650] tracking-[0.06em] text-muted uppercase";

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
