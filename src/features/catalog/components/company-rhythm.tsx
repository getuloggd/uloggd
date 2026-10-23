import { PublisherSectionHeading } from "@/features/catalog/components/publisher-section-heading";
import { CompanyReleasePlot } from "@/features/catalog/components/company-release-plot";
import {
  companyFactClass,
  companyFactsClass,
} from "@/features/catalog/company-page-classes";
import {
  averageLabel,
  releases,
  yearSpan,
  type ReleaseChart,
} from "@/features/catalog/company-timeline";
import { decadeLabel } from "@/features/lists/list-stats";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Words of the section, for the page and its placeholder alike: the title,
 * and the line under it saying what a bar is and where it leads.
 */
export function rhythmTitle(lang: UiLang) {
  return tri(
    lang,
    "Lançamentos por ano",
    "Releases per year",
    "Lanzamientos por año",
  );
}

/**
 * The catalogue's rhythm: how many releases a year, for how long, and the
 * year and the decade they shipped most, then the chart those come from.
 *
 * The figures are the stat tile's anatomy, as the list statistics draw
 * theirs: an 11px label in sentence case (it was 9.5px in capitals), the
 * number at 20px, the line under it.
 */
export function CompanyRhythm({
  chart,
  counted,
  companyId,
  lang,
}: {
  chart: ReleaseChart;
  /** Releases the sweep counted, dated or not. */
  counted: number;
  companyId: number;
  lang: UiLang;
}) {
  const title = rhythmTitle(lang);
  const facts = [
    {
      label: tri(lang, "Lançamentos", "Releases", "Lanzamientos"),
      value: chart.total.toLocaleString(lang),
      // Short enough for one line in a tile half a phone wide.
      note: tri(
        lang,
        `de ${chart.first} a ${chart.last}`,
        `from ${chart.first} to ${chart.last}`,
        `de ${chart.first} a ${chart.last}`,
      ),
    },
    {
      label: tri(lang, "Em atividade", "Active for", "En actividad"),
      value: yearSpan(chart.span, lang),
      // The number and its unit never part: at 320px "ano" went down to a
      // line of its own. No-break spaces, so the line breaks before them.
      note: tri(
        lang,
        `média de ${averageLabel(chart.average, lang)}\u00a0por\u00a0ano`,
        `${averageLabel(chart.average, lang)}\u00a0a\u00a0year on average`,
        `promedio de ${averageLabel(chart.average, lang)}\u00a0por\u00a0año`,
      ),
    },
    {
      label: tri(lang, "Ano mais cheio", "Busiest year", "Año más lleno"),
      value: String(chart.busiest.year),
      note: releases(chart.busiest.count, lang),
    },
    {
      label: tri(
        lang,
        "Década mais cheia",
        "Busiest decade",
        "Década más llena",
      ),
      value: decadeLabel(chart.decade.start, lang),
      note: releases(chart.decade.count, lang),
    },
  ];

  return (
    <section aria-labelledby="company-rhythm-title" data-company-rhythm>
      <PublisherSectionHeading
        id="company-rhythm-title"
        title={title}
        lead={tri(
          lang,
          `Cada barra é um ano e leva aos jogos dele. Contado sobre ${releases(counted, lang)} com data no IGDB.`,
          `One bar per year, each leading to its games. Counted over ${releases(counted, lang)} with a date on IGDB.`,
          `Cada barra es un año y lleva a sus juegos. Contado sobre ${releases(counted, lang)} con fecha en IGDB.`,
        )}
      />
      <dl className={companyFactsClass}>
        {facts.map((fact) => (
          <div key={fact.label} className={companyFactClass}>
            <dt className="text-11 text-muted">{fact.label}</dt>
            <dd className="m-0 grid gap-1.25">
              <strong className="text-20 leading-tight font-[620] text-fg tabular-nums">
                {fact.value}
              </strong>
              <span className="text-11 text-muted">{fact.note}</span>
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-3">
        <CompanyReleasePlot
          chart={chart}
          companyId={companyId}
          title={title}
          labelledBy="company-rhythm-title"
          lang={lang}
        />
      </div>
    </section>
  );
}
