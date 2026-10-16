/**
 * The portal's controls and surfaces, shared by its pages, forms and dialogs
 * (the Arcade pages included). Utilities on the site's tokens, the same
 * shapes the sign-in page uses.
 *
 * The portal is one calm surface: the page sits on `bg-panel`, framed by the
 * header and the sidebar on `bg-canvas`. A group on the page (`portalCard`)
 * is therefore an outline on the page's own colour, never a panel floating
 * on a darker ground; inputs sit in it as wells (`bg-inset`), and secondary
 * buttons are filled, so they read as buttons without a box around them.
 */

/**
 * Said on the window after an Arcade page wrote something the apps list
 * summarises (`DeveloperApp.arcade`): the portal's frame reads the list
 * again, so the home and the grid show the game where it now stands. The
 * page's own state is already updated by the write's answer, so nothing
 * waits on this.
 */
export const PORTAL_APPS_CHANGED = "uloggd-portal-apps-changed";

export function announceAppsChanged() {
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(PORTAL_APPS_CHANGED));
}

export const portalInput =
  "w-full rounded-10 border border-field bg-inset px-3.5 text-14 font-normal text-fg outline-none transition-colors duration-(--motion-quick) placeholder:text-muted hover:border-field-hover focus:border-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright aria-invalid:border-danger";

export const portalLabel = "flex flex-col gap-2 text-12 font-semibold text-dim";

export const portalPrimary =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-10 bg-brand px-4 text-13 font-semibold text-white transition-[background-color,transform] duration-(--motion-quick) hover:bg-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

export const portalSecondary =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-10 border border-line bg-raised px-4 text-13 font-semibold text-fg no-underline transition-[background-color,border-color,transform] duration-(--motion-quick) hover:border-line-strong hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

export const portalDanger =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-10 border border-danger/40 bg-danger/10 px-4 text-13 font-semibold text-danger transition-[background-color,transform] duration-(--motion-quick) hover:bg-danger/20 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

/** A group on the page: an outline on the page's own surface. */
export const portalCard = "rounded-16 border border-line bg-panel";

/**
 * A page's heading: a large title and one line under it saying what the
 * page is for. The Arcade pages' heading (`ArcadeHeading`) is drawn from the
 * same two, and the skeletons are measured against them.
 */
export const portalTitle =
  "min-w-0 text-[clamp(1.5rem,3vw,2rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-fg";
export const portalLead = "text-15 leading-relaxed text-dim";

/** The title of a titled part of a page ("Continue de onde parou"). */
export const portalSectionTitle =
  "text-17 font-semibold tracking-[-0.01em] text-fg";

export const dialogOverlay =
  "fixed inset-0 z-(--layer-dialog-backdrop) bg-black/55 backdrop-blur-[2px] transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0";

export const dialogPopup =
  "fixed top-1/2 left-1/2 z-(--layer-dialog) flex w-[min(460px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-5 rounded-16 border border-line bg-panel p-6 transition-[opacity,transform] duration-150 data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0";

export const formError =
  "rounded-10 border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-13 leading-relaxed text-danger";
