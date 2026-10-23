/**
 * The contact page's measurements, read by the page and its loading state
 * (`contact/loading.tsx`), so the placeholder lands where the form does.
 * A plain module: both are Server Components.
 *
 * One standalone frame at the cards' 16px, the form on one side and a panel
 * on the other from 1024px (the owner's reference, 2026-10-21), stacked on a
 * phone with the form first. The frame sits in the page column's gutters
 * and top (`pageColumnClass`'s 12, 24 and 32px, 20px under the header), and
 * stops at 1180px, centred, so the form never stretches across a wide
 * window.
 */

export const contactPageClass =
  "flex w-full min-w-0 flex-col px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8 lg:pb-18";

export const contactFrameClass =
  "mx-auto grid w-full max-w-[1180px] min-w-0 gap-2 rounded-16 border border-line bg-panel p-2 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]";

/** The form's side: the title, the form, the line for business. */
export const contactMainClass =
  "flex min-w-0 flex-col gap-7 px-3 pt-4 pb-5 sm:px-6 sm:pt-6 sm:pb-7 lg:px-8 lg:pt-8 lg:pb-9";

export const contactHeaderClass = "flex min-w-0 flex-col gap-2";

export const contactFormClass = "flex min-w-0 flex-col gap-5";

/**
 * The six subjects, two to a row on a phone and three from 621px, so no
 * tile is ever alone on its row.
 */
export const contactTilesClass = "grid grid-cols-2 gap-2 sm:grid-cols-3";

/** The radio item, which only lays out its tile. */
export const contactTileItemClass = "group block min-w-0 rounded-9";

/**
 * A subject's tile, a choice card: the icon over the name, on the field's
 * fill inside the choice edge, the chosen one on the accent's wash with the
 * strongest edge of its row and its icon in the accent.
 */
export const contactTileClass =
  "flex h-full min-h-19 min-w-0 flex-col items-center justify-center gap-1.5 rounded-9 border border-(--choice-border) bg-(--field-fill) px-2 py-3 text-center text-12 leading-tight font-[580] text-balance text-dim transition-[background-color,border-color,color] duration-(--motion-quick) group-hover:border-(--choice-border-hover) group-hover:text-fg group-data-checked:border-(--choice-border-checked) group-data-checked:bg-brand-wash group-data-checked:text-fg [&>svg]:flex-none [&>svg]:text-muted group-data-checked:[&>svg]:text-brand-bright";

/**
 * A field with the line under it. The line is outside the label, so it
 * describes the field (`aria-describedby`) without becoming its name.
 */
export const contactFieldClass = "flex min-w-0 flex-col gap-2";

/**
 * Name and e-mail side by side where each gets 14rem, enough for the
 * name's placeholder ("Como podemos te chamar?") whole, and one under the
 * other where they do not. Beside the sidebar from 1024px the form's
 * column is narrower than at 621px, and side by side from 621px cut the
 * placeholder there (2026-10-22).
 */
export const contactPairClass =
  "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(14rem,100%),1fr))] gap-4";

/** The line under a field: a hint, or what is wrong, and a count. */
export const contactHintClass =
  "flex min-h-4.5 min-w-0 items-start justify-between gap-3 text-12 leading-snug text-muted";

export const contactFieldErrorClass = "text-12 font-medium text-danger";

/** A refusal of the whole message, over the button. */
export const contactAlertClass =
  "rounded-10 border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-13 leading-relaxed text-pretty text-danger";

/**
 * "Para assuntos comerciais...", under the button, centred, the icon in the
 * text's first line. Beside the text as a flex item, the icon kept to the
 * column's left edge once the text wrapped (a phone): wrapped, the text's
 * box takes the whole width and only its lines are centred inside it, so
 * the icon stood apart from the words it belongs to (390px, 2026-10-22).
 */
export const contactBusinessClass =
  "min-w-0 text-center text-12 leading-snug text-pretty wrap-break-word text-muted [&>svg]:mr-2 [&>svg]:inline-block";

/**
 * The panel beside the form: the accent's wash inside its edge, as the
 * about page's asides, its words at the bottom. From 1024px the site's
 * feature tiles fill its top, as on the about page's hero, fading out
 * before the words; the panel is then at least tall enough for both, so
 * the words never sit on the tiles when the form beside it is short (sent).
 * Up to 1024px, where there are no tiles, its top is a band of the ambient
 * decoration instead (`contactAmbienceClass`), the words under it.
 */
export const contactPanelClass =
  "relative isolate flex min-w-0 flex-col justify-end gap-6 overflow-hidden rounded-12 border border-brand/25 bg-brand-wash p-5 sm:p-7 lg:min-h-[36rem] lg:p-8";

/**
 * The room of the panel's ambient decoration (`AmbientBackdrop`), the
 * panel's first item, out to its edges: a band over the words up to
 * 1024px; from there all the panel has above the words, which the layout
 * measures, so the words (two lines of title or five of text in a narrow
 * column beside the sidebar, a longer locale, a larger reading size) are
 * never under it. The decoration itself starts below the tiles' fade
 * (`contactAmbienceOffsetClass`); when the panel has no room left there,
 * its box closes.
 */
export const contactAmbienceClass =
  "pointer-events-none relative -z-1 -mx-5 -mt-5 h-18 min-h-0 sm:-mx-7 sm:-mt-7 sm:h-22 lg:-mx-8 lg:-mt-8 lg:h-auto lg:grow";

/** Where the tiles have faded out, from the panel's top (19rem). */
export const contactAmbienceOffsetClass = "lg:top-[19rem]";

export const contactMosaicClass =
  "pointer-events-none absolute inset-x-0 top-0 -z-1 m-0 grid list-none grid-cols-4 gap-3 p-8 [mask-image:linear-gradient(to_bottom,black_35%,transparent_80%)] max-lg:hidden";

/** A way the panel points to, as a row inside a card. */
export const contactPanelLinkClass =
  "flex min-w-0 items-center gap-3 rounded-9 border border-line bg-panel p-3 no-underline transition-[background-color,border-color] duration-(--motion-quick) hover:border-line-strong hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";
