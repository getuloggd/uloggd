import { buttonClass } from "@/components/ui/button";
import { fieldClass, fieldLabelClass } from "@/components/ui/field";

/**
 * The sign-in page's look, shared by every step of signing in and signing
 * up: the login form, choosing a username, the birth date, a new password
 * and the second factor. The steps after the login page wore the legacy
 * access sheet (no card, a 2rem title, 8px fields and a 12px button), so an
 * account changed look a minute after it was made. A plain module, so the
 * layout, the pages and their `loading.tsx`, Server Components, read the
 * same strings as the forms.
 */

/**
 * The sign-in pages' window (the `(access)` route group, 2026-10-21): no
 * sidebar, header, footer or play bar, only one card over the card's own
 * picture, blurred (`AccessBackdrop`). The card hangs from a fixed offset
 * rather than being centred, about where centring puts it at its least
 * height (46rem from 1024px), so a hint or an error under a field grows the
 * card downwards instead of moving the field up by half its height, and a
 * longer form (creating an account) scrolls the page. While the cookie
 * notice is up the page ends above it (`--bottom-notice`). It reaches the
 * window's edges, so it goes without the scrollbar gutter the site keeps.
 */
export const accessPageClass =
  "relative isolate grid min-h-dvh w-full content-start justify-items-center bg-canvas px-3 pt-3 pb-[calc(0.75rem+var(--bottom-notice,0px))] sm:px-6 sm:pt-[max(1.5rem,calc(50dvh-23rem))] sm:pb-[calc(1.5rem+var(--bottom-notice,0px))] [html:has(&)]:[scrollbar-gutter:auto]";

/**
 * The card: a standalone frame (16px, the line, the panel), the picture's
 * panel inside its 8px rim. One column up to 1024px, the picture a short
 * band over the form; from 1024px the picture on the left half, as tall as
 * the card, and the form on the right.
 */
export const accessCardClass =
  "grid w-full max-w-[34rem] min-w-0 gap-2 rounded-16 border border-line bg-panel p-2 shadow-[0_28px_80px_var(--shadow-modal)] lg:min-h-[46rem] lg:max-w-[70rem] lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1fr)]";

/**
 * The picture's panel: the site's mark and the way back to it over the
 * game's artwork, or over the accent's gradient when there is none. An
 * 80px band on a phone and a tablet; the left half from 1024px, the game's
 * name at its foot.
 */
export const accessPanelClass =
  "relative isolate flex h-20 min-w-0 flex-col justify-center overflow-hidden rounded-12 px-4 text-white lg:h-auto lg:justify-between lg:p-6";

/** The accent's gradient, where the catalogue has no picture to give. */
export const accessGradientClass =
  "bg-brand bg-[radial-gradient(130%_90%_at_0%_0%,var(--brand-blurple-bright),transparent_60%),radial-gradient(120%_90%_at_100%_100%,rgb(0_0_0/0.45),transparent_65%)]";

/**
 * The form's column: its inside is at most 26rem, the width the steps'
 * skeletons measure their lines against (`@container/auth`, `/mfa`), held
 * to the top so nothing in it moves when an error appears.
 */
export const accessColumnClass =
  "flex min-w-0 justify-center px-3 pt-5 pb-6 sm:px-6 sm:py-7 lg:px-12 lg:py-12";

export const accessFormWidthClass = "w-full max-w-[26rem] min-w-0";

/**
 * What a page draws inside that column: its `main`, and the `div` its wait
 * state draws in the same place (not a second `main` beside the page Next
 * streams in).
 */
export const authFrameClass = "block w-full min-w-0";

/**
 * A step's content, the login page's form among them: its title, its form
 * and its way out, one under the other. The frame draws the card.
 */
export const authCardClass = "flex w-full min-w-0 flex-col gap-6";

/** The title and the sentence under it. */
export const authHeaderClass = "flex min-w-0 flex-col gap-2";

export const authTitleClass =
  "text-30 leading-[1.08] font-[740] tracking-[-0.04em] text-balance wrap-break-word text-fg";

export const authLeadClass = "text-14 leading-relaxed text-pretty text-dim";

/** A form's fields, one under the other. */
export const authFormClass = "flex flex-col gap-4";

/** "E-mail", "Nova senha": the label around its field. */
export const authLabelClass = fieldLabelClass;

/**
 * A form's text field, the shared one at its form size (44px). The weight is
 * set back to normal because a field inherits its label's semibold. Under a
 * finger the type is 16px: iPhone Safari zooms the page into any field
 * under that size when it takes focus, and these are the fields every new
 * account starts on.
 */
export const authFieldClass = fieldClass({
  size: "lg",
  className: "font-normal pointer-coarse:text-16",
});

/**
 * A field with a mark at its start ("@" before a username, a calendar before
 * a date): the mark sits over the field's left, in `authAffixClass`, inside a
 * `relative` box, and the text starts after it. The field keeps its own
 * outline and ring, so it focuses like every other field.
 */
export const authAffixedFieldClass = fieldClass({
  size: "lg",
  className: "pl-10 font-normal pointer-coarse:text-16",
});

export const authAffixClass =
  "pointer-events-none absolute inset-y-0 left-0 grid w-10 place-items-center text-14 text-muted";

/** A line under a field: what it accepts, or how it went. */
export const authHintClass =
  "flex min-h-4.5 items-center gap-1.5 text-12 leading-snug text-muted [&>svg]:flex-none";

export const authFieldErrorClass = "text-12 font-medium text-danger";

/** A form's submit: the site's large primary button, the card's width. */
export const authSubmitClass = buttonClass({
  tone: "primary",
  size: "lg",
  className: "w-full",
});

/** What went wrong, over or under the form. */
export const authErrorClass =
  "rounded-10 border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-13 leading-relaxed text-danger";

export const authSuccessClass =
  "w-full rounded-10 border border-success/30 bg-success/10 px-3.5 py-2.5 text-13 leading-relaxed text-success";

/** A link-like action inside the card: "Esqueceu a senha?", "Entrar". */
export const authInlineLinkClass =
  "cursor-pointer border-0 bg-transparent p-0 text-12 font-semibold text-brand-bright hover:underline focus-visible:underline";

/**
 * The other way in, on the line under the title: "Ainda não tem uma conta?
 * Criar conta". The sentence at the lead's size, the action in the accent.
 */
export const authSwitchClass = "m-0 text-14 leading-relaxed text-dim";

export const authSwitchActionClass =
  "cursor-pointer border-0 bg-transparent p-0 font-semibold text-brand-bright hover:underline focus-visible:underline";

/**
 * The quiet way out at the card's foot ("Sair"), under a rule like the code
 * step's.
 */
export const authFooterClass = "flex justify-center border-t border-line pt-4";

export const authFooterButtonClass = buttonClass({ tone: "quiet" });

/**
 * The column of sign-up's last step, the library import, shared with its
 * `loading.tsx`. Wider than the cards before it, since the import shows a
 * table of matched games, and centred like them.
 */
export const onboardingLibraryClass =
  "mx-auto grid w-full max-w-[720px] min-w-0 gap-5.5 px-4 pt-10 pb-14";
