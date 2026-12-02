"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { useApi } from "@/shared/hooks/use-api";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { EmptyLibraryCallout } from "./empty-library-callout";
import { homeSectionLinkClass, homeSectionRowClass } from "./home-ui";
import type { LibrarySnapshot } from "@/features/library/server/library-state";

/**
 * Whether this account has anything in its library yet.
 *
 * Asked without any ids, which the route reads as "the summary alone": the
 * counts are over the whole library rather than over the ids, so there is a real
 * question here without a game to name, and `api.get` shares a read already
 * in flight with anything else on the page that asks the same.
 */
const SUMMARY = "/library/cards";

/**
 * The note for an account with nothing in its library.
 *
 * It sits exactly where the shelves that need a library would be, so the answer
 * to "why is this page empty" is in the hole rather than somewhere else. Which
 * means it may not appear while the count is unknown: an empty-library note that
 * flashes onto a stocked library reads as a bug.
 */
export function ViewerEmptyLibrary({
  lang,
  viewerId,
}: {
  lang: UiLang;
  viewerId: string | null;
}) {
  const summary = useApi<LibrarySnapshot>(viewerId ? SUMMARY : null);
  if (!viewerId || summary.loading) return null;
  if (summary.payload?.summary.library !== 0) return null;
  return <EmptyLibraryCallout lang={lang} />;
}

/**
 * The viewer's library in three numbers, over the shelves drawn from it: how
 * many games, how many in progress, how many rated, each one a way into that
 * shelf of the library (its `filter`).
 *
 * The same summary read as the note above, so it costs the page nothing it was
 * not already asking. Nothing for an empty library, which has the note, or
 * while the numbers are unknown: three zeros that turn into a library read as
 * a library that was lost.
 */
export function ViewerLibraryStats({
  lang,
  viewerId,
}: {
  lang: UiLang;
  viewerId: string | null;
}) {
  const summary = useApi<LibrarySnapshot>(viewerId ? SUMMARY : null);
  const counts = summary.payload?.summary;
  if (!viewerId || !counts?.username || !counts.library) return null;
  const library = `/${lang}/library/${encodeURIComponent(counts.username)}`;
  const stats = [
    {
      value: counts.library,
      label: tri(lang, "na biblioteca", "in your library", "en tu biblioteca"),
      filter: "ALL",
    },
    {
      value: counts.playing,
      label: tri(lang, "jogando agora", "playing now", "jugando ahora"),
      filter: "PLAYING",
    },
    {
      value: counts.rated,
      label: tri(lang, "com nota", "rated", "con nota"),
      filter: "RATED",
    },
  ];
  return (
    <section
      className="home-playing-section"
      aria-labelledby="home-library-stats-title"
    >
      <div className={homeSectionRowClass}>
        <h2 id="home-library-stats-title" className={sectionTitleClass}>
          {tri(lang, "Sua biblioteca", "Your library", "Tu biblioteca")}
        </h2>
        <Link href={library} className={homeSectionLinkClass} data-ui>
          {uiText(lang).open}
          <ArrowRight size={14} aria-hidden />
        </Link>
      </div>
      <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:max-w-[36rem] sm:gap-3">
        {stats.map((stat) => (
          <li key={stat.filter} className="min-w-0">
            <Link
              href={`${library}?filter=${stat.filter}`}
              prefetch={false}
              className="grid h-full min-w-0 content-start gap-0.5 rounded-12 border border-edge bg-panel px-3 py-2.5 no-underline transition-colors duration-(--motion-quick) hover:border-dim hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright focus-visible:outline-solid sm:px-4 sm:py-3"
            >
              <span className="text-20 leading-tight font-[660] tracking-[-0.03em] text-fg tabular-nums sm:text-24">
                {stat.value.toLocaleString(lang)}
              </span>
              <span className="truncate text-11 text-muted">{stat.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
