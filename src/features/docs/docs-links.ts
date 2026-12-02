import type { docsI18n } from "./i18n";

/**
 * Links from the site into the developer docs, built in one place.
 *
 * A docs page lives at `/{lang}/developers/docs/{section}`, and a heading
 * written `## Title [#id]` keeps the same id in every language, so one anchor
 * serves the three. A unit test holds every entry below, and every call in
 * src/ with literal arguments, against the pages and ids on disk
 * (tests/unit/features/docs/docs-links.test.mts): a renamed page or heading
 * fails there, rather than as a link that quietly lands at the top of a page.
 *
 * Plain on purpose, with no "use client" and nothing server-only, so client
 * components and server pages call the same function.
 */

export type DocsLang = (typeof docsI18n.languages)[number];

/** A docs page, or a heading on it; an empty section is the docs root. */
export function docsHref(
  lang: DocsLang,
  section: string,
  anchor?: string | null,
) {
  const page = section
    ? `/${lang}/developers/docs/${section}`
    : `/${lang}/developers/docs`;
  return anchor ? `${page}#${anchor}` : page;
}
