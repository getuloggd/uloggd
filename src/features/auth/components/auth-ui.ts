import { buttonClass } from "@/components/ui/button";
import { fieldClass, fieldLabelClass } from "@/components/ui/field";

/**
 * The sign-in page's look, shared by every step of signing in and signing
 * up: the login card, choosing a username, the birth date and a new
 * password. The steps after the login page wore the legacy access sheet (no
 * card, a 2rem title, 8px fields and a 12px button), so an account changed
 * look a minute after it was made. A plain module, so the pages and their
 * `loading.tsx`, Server Components, read the same strings as the forms.
 */

/**
 * The page around a step that stands alone: one card in a centred column
 * under the header. The card's top sits about where centring would put it,
 * as a fixed offset like the code step's (`mfa-challenge-frame.tsx`), so a
 * hint or an error under a field grows the card downwards instead of moving
 * the field up by half its height.
 */
export const authFrameClass =
  "grid min-h-[calc(100dvh-64px)] w-full grid-cols-[minmax(0,460px)] content-start justify-center bg-canvas px-3 pt-[max(1.25rem,calc(50dvh-32px-16rem))] pb-8 sm:px-6";

/** The card itself, the login page's: an outline at 16px on the panel. */
export const authCardClass =
  "flex w-full min-w-0 flex-col gap-6 rounded-16 border border-line bg-panel p-5 sm:p-8";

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
 * set back to normal because a field inherits its label's semibold.
 */
export const authFieldClass = fieldClass({
  size: "lg",
  className: "font-normal",
});

/**
 * A field with a mark at its start ("@" before a username, a calendar before
 * a date): the mark sits over the field's left, in `authAffixClass`, inside a
 * `relative` box, and the text starts after it. The field keeps its own
 * outline and ring, so it focuses like every other field.
 */
export const authAffixedFieldClass = fieldClass({
  size: "lg",
  className: "pl-10 font-normal",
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
