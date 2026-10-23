"use client";

import Link from "next/link";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronRight } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import {
  companyPanelClass,
  companyPlotClass,
} from "@/features/catalog/company-page-classes";
import {
  averageLabel,
  slotCentre,
  yearLabel,
  type ReleaseChart,
} from "@/features/catalog/company-timeline";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * "Lançamentos por ano": a column for every year from the first release to
 * the last, in the list statistics' chart style.
 *
 * - One series, so one colour, solid (`bg-brand-bright`, over 3:1 on the
 *   panel in every theme; the bars at 55% were about 2:1), from one
 *   baseline, drawn to a value axis of at most three hairlines with their
 *   numbers in the text colour beside them. The average a year is a dashed
 *   line across the bars, named in the legend under them.
 * - Each year's label sits under the middle of its own bar, thinned so no
 *   two touch (`yearTicks`): fewer on a phone, always the busiest year, and
 *   both ends unless one is too close to it.
 * - The busiest year carries its count over its bar; a history of eight
 *   years or fewer carries every count, where three bars in a wide panel
 *   read as an empty chart.
 * - A year with releases is a link to the search for that year, its spoken
 *   name and tooltip the year and the count; an empty year is a gap, hidden
 *   from the reader. The bars are one tab stop: the arrows walk the years
 *   that have releases, Home and End go to the ends.
 * - The same numbers as a table behind "Ver como tabela", which is also how
 *   a finger reads an exact count: a tooltip never shows on a touch screen.
 */
export function CompanyReleasePlot({
  chart,
  companyId,
  title,
  labelledBy,
  lang,
}: {
  chart: ReleaseChart;
  companyId: number;
  title: string;
  /** The id of the section's heading, which names the figure. */
  labelledBy: string;
  lang: UiLang;
}) {
  const id = useId();
  const bars = useRef<HTMLDivElement>(null);
  const filled = chart.years.filter((entry) => entry.count > 0);
  const [active, setActive] = useState<number | null>(null);
  const current = active ?? filled[0]?.year;
  const { max, ticks } = chart.scale;
  const height = (count: number) => `${((count / max) * 100).toFixed(3)}%`;
  const empty = chart.years.filter((entry) => entry.count === 0);
  const average = averageLabel(chart.average, lang);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const at = filled.findIndex((entry) => entry.year === current);
    let next: number;
    if (event.key === "ArrowRight") next = Math.min(filled.length - 1, at + 1);
    else if (event.key === "ArrowLeft") next = Math.max(0, at - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = filled.length - 1;
    else return;
    event.preventDefault();
    const year = filled[next].year;
    setActive(year);
    bars.current?.querySelector<HTMLElement>(`[data-year="${year}"]`)?.focus();
  }

  return (
    <figure
      className={companyPanelClass}
      aria-labelledby={labelledBy}
      data-company-chart
    >
      {/* The value axis's numbers in a column as wide as the largest, then
          the plot; the year labels under the plot only. */}
      <div
        className="grid min-w-0 grid-cols-[var(--axis)_minmax(0,1fr)] gap-x-2 text-10"
        style={{ "--axis": `${String(max).length}ch` } as React.CSSProperties}
      >
        <div aria-hidden className={companyPlotClass}>
          <div className="relative h-full">
            {ticks.map((tick) => (
              <span
                key={tick}
                className="absolute right-0 translate-y-1/2 leading-none text-muted tabular-nums"
                style={{ bottom: height(tick) }}
              >
                {tick}
              </span>
            ))}
          </div>
        </div>
        <div className={companyPlotClass}>
          <div className="relative h-full border-b border-line-strong">
            {ticks.map((tick) => (
              <span
                key={tick}
                aria-hidden
                className="absolute inset-x-0 h-px bg-line"
                style={{ bottom: height(tick) }}
              />
            ))}
            <div
              ref={bars}
              role="group"
              aria-label={title}
              aria-describedby={`${id}-legend`}
              className="absolute inset-0 grid items-end"
              style={{
                gridTemplateColumns: `repeat(${chart.span}, minmax(0, 1fr))`,
              }}
              onKeyDown={move}
              data-company-bars
            >
              {chart.years.map((entry) =>
                // A year with releases is a search for that year. An empty
                // one is a gap in the chart: no tooltip and no link, because
                // a reader walking the bars has nothing to be told about a
                // year that had nothing in it.
                entry.count > 0 ? (
                  <Tooltip
                    key={entry.year}
                    label={yearLabel(entry.year, entry.count, lang)}
                  >
                    <Link
                      href={`/${lang}/search?publishers=${companyId}&yearFrom=${entry.year}&yearTo=${entry.year}`}
                      prefetch={false}
                      data-ui
                      data-year={entry.year}
                      tabIndex={entry.year === current ? 0 : -1}
                      aria-label={yearLabel(entry.year, entry.count, lang)}
                      onFocus={() => setActive(entry.year)}
                      className="relative flex h-full min-w-0 items-end justify-center rounded-t-4 transition-colors duration-(--motion-quick) hover:bg-hover focus-visible:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
                    >
                      <span
                        className="relative block min-h-0.5 w-[78%] max-w-12 rounded-t-2 bg-brand-bright"
                        style={{ height: height(entry.count) }}
                      >
                        {(chart.labelAll ||
                          entry.year === chart.busiest.year) && (
                          <span className="absolute bottom-full left-1/2 z-[2] mb-1 -translate-x-1/2 text-11 leading-none font-[620] text-fg tabular-nums">
                            {entry.count.toLocaleString(lang)}
                          </span>
                        )}
                      </span>
                    </Link>
                  </Tooltip>
                ) : (
                  <span key={entry.year} data-empty aria-hidden />
                ),
              )}
            </div>
            {/* The average, drawn across the bars: without it a tall bar is
                only tall next to its neighbours. */}
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-0 z-[1] border-t border-dashed border-muted"
              style={{ bottom: height(chart.average) }}
            />
          </div>
        </div>
        <span aria-hidden />
        <div aria-hidden className="relative h-5" data-company-axis>
          {chart.axis.map((tick) => (
            <span
              key={tick.year}
              className={cn(
                "absolute top-1.5 -translate-x-1/2 leading-none text-muted tabular-nums",
                !tick.phone && "max-sm:hidden",
                !tick.wide && "sm:hidden",
              )}
              style={{ left: slotCentre(tick.index, chart.span) }}
            >
              {tick.year}
            </span>
          ))}
        </div>
      </div>

      <div
        id={`${id}-legend`}
        className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-11 text-muted"
      >
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-2 bg-brand-bright" />
          {tri(
            lang,
            "lançamentos no ano",
            "releases in the year",
            "lanzamientos en el año",
          )}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden
            className="w-4 border-t border-dashed border-muted"
          />
          {tri(
            lang,
            `média de ${average} por ano`,
            `${average} a year on average`,
            `promedio de ${average} por año`,
          )}
        </span>
      </div>

      <details className="mt-3 border-t border-line pt-2">
        <summary
          data-ui
          className={buttonClass({
            tone: "quiet",
            size: "sm",
            className:
              "-ml-2.5 w-fit list-none [&::-webkit-details-marker]:hidden",
          })}
        >
          <ChevronRight
            size={14}
            aria-hidden
            className="transition-transform duration-(--motion-quick) [details[open]>summary>&]:rotate-90"
          />
          {tri(lang, "Ver como tabela", "View as a table", "Ver como tabla")}
        </summary>
        <table className="mt-2 w-full border-collapse text-left text-12">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr className="border-b border-line text-11 text-muted">
              <th scope="col" className="py-1.5 pr-3 font-semibold">
                {tri(lang, "Ano", "Year", "Año")}
              </th>
              <th
                scope="col"
                className="w-px py-1.5 text-right font-semibold whitespace-nowrap"
              >
                {tri(lang, "Lançamentos", "Releases", "Lanzamientos")}
              </th>
            </tr>
          </thead>
          <tbody>
            {filled.map((entry) => (
              <tr
                key={entry.year}
                className="border-b border-line last:border-0"
              >
                <td className="py-1.5 pr-3">
                  <Link
                    href={`/${lang}/search?publishers=${companyId}&yearFrom=${entry.year}&yearTo=${entry.year}`}
                    prefetch={false}
                    data-ui
                    className="rounded-4 text-fg tabular-nums no-underline hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
                  >
                    {entry.year}
                  </Link>
                </td>
                <td className="py-1.5 text-right text-dim tabular-nums">
                  {entry.count.toLocaleString(lang)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {empty.length > 0 && (
          <p className="m-0 mt-2 text-11 leading-normal text-pretty text-muted">
            {tri(
              lang,
              "Sem lançamentos em",
              "No releases in",
              "Sin lanzamientos en",
            )}{" "}
            {empty.map((entry) => entry.year).join(", ")}.
          </p>
        )}
      </details>
    </figure>
  );
}
