/**
 * The portal's controls, shared by its forms and dialogs. Utilities on the
 * site's tokens, the same shapes the sign-in page uses.
 */
export const portalInput =
  "w-full rounded-10 border border-control bg-inset px-3.5 text-14 font-normal text-fg outline-none transition-colors duration-(--motion-quick) placeholder:text-muted hover:border-line-strong focus:border-brand-bright aria-invalid:border-danger";

export const portalLabel = "flex flex-col gap-2 text-12 font-semibold text-dim";

export const portalPrimary =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-10 bg-brand px-4 text-13 font-semibold text-white transition-[background-color,transform] duration-(--motion-quick) hover:bg-brand-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

export const portalSecondary =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-10 border border-line bg-panel px-4 text-13 font-semibold text-fg no-underline transition-[background-color,border-color,transform] duration-(--motion-quick) hover:border-line-strong hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

export const portalDanger =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-10 border border-danger/40 bg-danger/10 px-4 text-13 font-semibold text-danger transition-[background-color,transform] duration-(--motion-quick) hover:bg-danger/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

export const portalCard = "rounded-16 border border-line bg-panel";

export const dialogOverlay =
  "fixed inset-0 z-(--layer-dialog-backdrop) bg-black/55 backdrop-blur-[2px] transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0";

export const dialogPopup =
  "fixed top-1/2 left-1/2 z-(--layer-dialog) flex w-[min(460px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-5 rounded-16 border border-line bg-panel p-6 transition-[opacity,transform] duration-150 data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0";

export const formError =
  "rounded-10 border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-13 leading-relaxed text-danger";
