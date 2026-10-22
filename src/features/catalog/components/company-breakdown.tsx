import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  companyBreakdownRowClass,
  companyRailCardClass,
  companyRailNoteClass,
  companyRailTitleClass,
} from "@/features/catalog/company-page-classes";
import { barPercent } from "@/features/lists/list-stats";
import type { UiLang } from "@/shared/i18n/ui-text";

export type BreakdownEntry = {
  id: number;
  name: string;
  count: number;
  /** The search for this slice of the catalogue. */
  href: string;
};

/**
 * What a company's catalogue is made of (its genres, its platforms), in the
 * bars the list statistics draw a list's with (`BreakdownPanel`): the name,
 * a link to the slice it names; a 10px bar in the accent from one baseline,
 * against the largest; the count at its end, with its noun for a screen
 * reader. One series, so one colour and no legend. The genre rows used to
 * be a 4px track under the name, and the platforms 25px pills, under a
 * finger's reach; each name here is 28px tall, 40px under a finger.
 */
export function CompanyBreakdown({
  id,
  icon: Icon,
  title,
  note,
  rows,
  noun,
  lang,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  note?: string;
  rows: BreakdownEntry[];
  /** "lançamento" or "lançamentos", for the count. */
  noun: (count: number) => string;
  lang: UiLang;
}) {
  if (!rows.length) return null;
  const peak = Math.max(1, ...rows.map((row) => row.count));
  return (
    <section
      className={companyRailCardClass}
      aria-labelledby={id}
      data-company-breakdown={id}
    >
      <h2 id={id} className={companyRailTitleClass}>
        <Icon size={15} aria-hidden />
        {title}
      </h2>
      {note && <p className={companyRailNoteClass}>{note}</p>}
      <ol className="m-0 mt-3 grid list-none gap-0.5 p-0">
        {rows.map((row) => (
          <li key={row.id} className={companyBreakdownRowClass}>
            <Link
              href={row.href}
              prefetch={false}
              data-ui
              className="flex min-h-7 min-w-0 items-center rounded-4 text-12 leading-tight text-fg no-underline transition-colors duration-(--motion-quick) hover:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-10"
            >
              <span className="line-clamp-2 min-w-0 wrap-break-word">
                {row.name}
              </span>
            </Link>
            <span aria-hidden className="block min-w-0">
              <span
                className="block h-2.5 rounded-r-4 bg-brand-bright"
                style={{ width: `${barPercent(row.count, peak)}%` }}
              />
            </span>
            <b className="text-12 font-[620] text-fg tabular-nums">
              {row.count.toLocaleString(lang)}
              <span className="sr-only"> {noun(row.count)}</span>
            </b>
          </li>
        ))}
      </ol>
    </section>
  );
}
