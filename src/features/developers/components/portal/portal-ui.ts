import {
  pageHeadingClass,
  pageLeadClass,
} from "@/components/shared/page-sections";
import { buttonClass } from "@/components/ui/button";

/**
 * The portal's controls and surfaces, shared by its pages, forms and dialogs
 * (the Arcade pages included). Utilities on the site's tokens, the same
 * shapes the sign-in page uses. Its dialogs wear the site's skin
 * (`components/ui/dialog-skin.ts`), a bottom sheet on a phone like every
 * other dialog, so nothing here draws one.
 *
 * The portal is one calm surface: the page sits on `bg-panel`, framed by the
 * header and the sidebar on `bg-canvas`. A group on the page (`portalCard`)
 * is therefore an outline on the page's own colour, never a panel floating
 * on a darker ground; inputs sit in it in the field fill (`--field-fill`, a
 * well in the dark themes, white in light), and secondary buttons are
 * filled, so they read as buttons without a box around them.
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
  "w-full rounded-10 border border-field bg-(--field-fill) px-3.5 text-14 font-normal text-fg outline-none transition-colors duration-(--motion-quick) placeholder:text-muted hover:border-field-hover focus:border-brand-bright focus-visible:outline-solid focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:bg-inset disabled:opacity-60 aria-invalid:border-danger";

export const portalLabel = "flex flex-col gap-2 text-12 font-semibold text-dim";

/** The portal's buttons: the site's (`buttonClass`) at its middle size, 40px. */
export const portalPrimary = buttonClass({ tone: "primary" });

export const portalSecondary = buttonClass({ tone: "neutral" });

export const portalDanger = buttonClass({ tone: "danger" });

/** A group on the page: an outline on the page's own surface. */
export const portalCard = "rounded-16 border border-line bg-panel";

/**
 * A page's heading: its title and the line under it saying what the page is
 * for. The site's own (`pageHeadingClass`, `pageLeadClass`), which the
 * portal's pages draw through `PageHeader`; the Arcade pages' heading
 * (`ArcadeHeading`) keeps a grid of its own for its guide link and reads
 * these two names, and the skeletons are measured against them.
 */
export const portalTitle = pageHeadingClass;
export const portalLead = pageLeadClass;

/** The title of a titled part of a page ("Continue de onde parou"). */
export const portalSectionTitle =
  "text-17 font-semibold tracking-[-0.01em] text-fg";

export const formError =
  "rounded-10 border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-13 leading-relaxed text-danger";
