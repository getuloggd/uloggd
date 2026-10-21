import Link from "next/link";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { tabCountClass } from "@/components/ui/tabs";
import { journeyRailCardClass } from "@/features/journal/journey-page-classes";
import {
  journeyMonthShort,
  sessionCountLabel,
  type JourneyIndexMonth,
  type JourneyIndexYear,
} from "@/features/journal/journey-timeline";
import { playtime } from "@/features/play/playtime";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** A month: its short name and how many sessions it holds, a 32px control. */
const monthClass =
  "inline-flex min-h-8 flex-none items-center gap-1.5 rounded-8 border border-line bg-raised py-1 pr-1 pl-2.5 text-11 font-semibold whitespace-nowrap text-dim no-underline transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-10";

/** The address of a month: on this page, its heading; on another, that page. */
export type JourneyMonthHref = (month: JourneyIndexMonth) => string;

function MonthLink({
  month,
  href,
  lang,
}: {
  month: JourneyIndexMonth;
  href: string;
  lang: UiLang;
}) {
  const content = (
    <>
      {journeyMonthShort(month, lang)}
      {/* Read as "mar. 2021, 31 sessões": the year is the row's, said
          again only to a screen reader, which hears the chip alone. */}
      <span className="sr-only">{` ${month.year},`}</span>
      <span className={tabCountClass({ count: month.count })} aria-hidden>
        {month.count.toLocaleString(lang)}
      </span>
      <span className="sr-only">{sessionCountLabel(month.count, lang)}</span>
    </>
  );
  // A month on this page is a plain anchor, which works before the page has
  // hydrated; another page's is a link to it, scrolled to the month there.
  return href.startsWith("#") ? (
    <a href={href} className={monthClass} data-ui>
      {content}
    </a>
  ) : (
    <Link href={href} className={monthClass} data-ui>
      {content}
    </Link>
  );
}

const navLabel = (lang: UiLang) =>
  tri(lang, "Mapa da jornada", "Journey map", "Mapa del recorrido");

/**
 * The months the journey was played in, grouped by year, each with how
 * many sessions it holds, and each a jump to that month in the timeline
 * (on its page, when the journey has several). It replaced a column of one
 * row per session ("05 de mar.", "Sessão", forty times), which said nothing
 * the timeline beside it did not.
 *
 * `rail` is the card in the rail from 1024px, which stays on screen while
 * the timeline scrolls; `strip` is the same index over the timeline below
 * that, one row that slides sideways, so a phone does not meet it as a long
 * column after the last session.
 */
export function JourneyIndex({
  years,
  hrefFor,
  lang,
  variant,
}: {
  years: JourneyIndexYear[];
  hrefFor: JourneyMonthHref;
  lang: UiLang;
  variant: "rail" | "strip";
}) {
  if (variant === "strip")
    return (
      <nav
        aria-label={navLabel(lang)}
        className="-mx-3 min-w-0 overflow-x-auto px-3 pb-1 [scrollbar-width:thin] sm:-mx-6 sm:px-6 lg:hidden"
        data-journey-index="strip"
      >
        <ol className="m-0 flex w-max list-none items-center gap-3 p-0">
          {years.map((year) => (
            <li key={year.year} className="flex items-center gap-1.5">
              <span className="pr-0.5 text-11 font-[650] text-muted tabular-nums">
                {year.year}
              </span>
              <ul className="m-0 flex list-none items-center gap-1.5 p-0">
                {year.months.map((month) => (
                  <li key={month.key}>
                    <MonthLink
                      month={month}
                      href={hrefFor(month)}
                      lang={lang}
                    />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </nav>
    );

  const total = years.reduce((sum, year) => sum + year.count, 0);
  return (
    <nav
      aria-label={navLabel(lang)}
      className={cn(
        journeyRailCardClass,
        "max-lg:hidden lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7.5rem)] lg:overflow-y-auto",
      )}
      data-journey-index="rail"
    >
      <header className="flex min-w-0 items-baseline justify-between gap-3">
        <h2 className={cn(eyebrowClass, "m-0")}>
          {tri(
            lang,
            "Navegue pela jornada",
            "Jump through the journey",
            "Navega por el recorrido",
          )}
        </h2>
        <span className="flex-none text-11 text-muted tabular-nums">
          {sessionCountLabel(total, lang)}
        </span>
      </header>
      <ol className="m-0 mt-3 grid list-none gap-3.5 p-0">
        {years.map((year) => (
          <li key={year.year} className="grid min-w-0 gap-1.5">
            <div className="flex min-w-0 items-baseline justify-between gap-3">
              <span className="text-13 font-[650] text-fg tabular-nums">
                {year.year}
              </span>
              <span className="min-w-0 truncate text-10 text-muted tabular-nums">
                {sessionCountLabel(year.count, lang)}
                {year.minutes ? ` · ${playtime(year.minutes)}` : ""}
              </span>
            </div>
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {year.months.map((month) => (
                <li key={month.key}>
                  <MonthLink month={month} href={hrefFor(month)} lang={lang} />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </nav>
  );
}
