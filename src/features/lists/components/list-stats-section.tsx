import Link from "next/link";
import type { ReactNode } from "react";
import { ChartBar } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { sectionTitleClass } from "@/components/shared/page-sections";
import {
  barPercent,
  breakdownPeak,
  decadeLabel,
  formatScore,
  PLOT_MIN_SCORED,
  type Breakdown,
  type BreakdownKey,
  type GameRef,
  type ListStats,
} from "@/features/lists/list-stats";
import {
  listStatsPanelClass,
  listStatsPanelsClass,
  listStatsSectionClass,
  listStatsTileClass,
  listStatsTilesClass,
} from "@/features/lists/list-stats-classes";
import { TierScorePlot } from "./tier-score-plot";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

type Tile = { key: string; label: string; value: ReactNode; sub?: ReactNode };

const subLinkClass =
  "min-w-0 truncate rounded-4 text-dim no-underline transition-colors duration-(--motion-quick) hover:text-fg hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

function GameLink({ game, lang }: { game: GameRef; lang: UiLang }) {
  return (
    <Link
      href={`/${lang}/game/${game.slug}`}
      prefetch={false}
      data-ui
      className={subLinkClass}
    >
      {game.name}
    </Link>
  );
}

/** A community score as the game page writes it: the number, then "/100". */
function Score({ value, lang }: { value: number; lang: UiLang }) {
  return (
    <>
      {formatScore(Math.round(value), lang)}
      <small className="ml-0.5 text-12 font-normal text-muted">/100</small>
    </>
  );
}

function breakdownWords(key: BreakdownKey, lang: UiLang) {
  const t = uiText(lang);
  switch (key) {
    case "genres":
      return {
        title: t.genres,
        note: tri(
          lang,
          "Um jogo pode ter mais de um gênero.",
          "A game can have more than one genre.",
          "Un juego puede tener más de un género.",
        ),
      };
    case "decades":
      return {
        title: tri(lang, "Décadas", "Decades", "Décadas"),
        note: tri(
          lang,
          "Pelo ano de lançamento.",
          "By release year.",
          "Por año de lanzamiento.",
        ),
      };
    case "platforms":
      return {
        title: tri(lang, "Plataformas", "Platforms", "Plataformas"),
        note: tri(
          lang,
          "Onde cada jogo saiu; um jogo pode estar em várias.",
          "Where each game came out; a game can be on several.",
          "Dónde salió cada juego; un juego puede estar en varias.",
        ),
      };
    case "developers":
      return {
        title: tri(lang, "Estúdios", "Studios", "Estudios"),
        note: tri(
          lang,
          "Quem desenvolveu; um jogo pode ter mais de um estúdio.",
          "Who developed them; a game can have more than one studio.",
          "Quién los desarrolló; un juego puede tener más de un estudio.",
        ),
      };
    case "series":
      return {
        title: tri(lang, "Séries", "Series", "Series"),
        note: tri(
          lang,
          "De onde os jogos vieram.",
          "Where the games come from.",
          "De dónde vienen los juegos.",
        ),
      };
    case "themes":
      return {
        title: tri(lang, "Temas", "Themes", "Temas"),
        note: tri(
          lang,
          "Um jogo pode ter mais de um tema.",
          "A game can have more than one theme.",
          "Un juego puede tener más de un tema.",
        ),
      };
  }
}

function missingWords(key: BreakdownKey, count: number, lang: UiLang) {
  const n = count.toLocaleString(lang);
  const one = count === 1;
  if (key === "series")
    return one
      ? tri(
          lang,
          "1 jogo não faz parte de uma série.",
          "1 game is not part of a series.",
          "1 juego no forma parte de una serie.",
        )
      : tri(
          lang,
          `${n} jogos não fazem parte de uma série.`,
          `${n} games are not part of a series.`,
          `${n} juegos no forman parte de una serie.`,
        );
  if (key === "decades")
    return one
      ? tri(
          lang,
          "1 jogo sem data de lançamento.",
          "1 game without a release date.",
          "1 juego sin fecha de lanzamiento.",
        )
      : tri(
          lang,
          `${n} jogos sem data de lançamento.`,
          `${n} games without a release date.`,
          `${n} juegos sin fecha de lanzamiento.`,
        );
  return one
    ? tri(
        lang,
        "Sem informação para 1 jogo.",
        "No information for 1 game.",
        "Sin información para 1 juego.",
      )
    : tri(
        lang,
        `Sem informação para ${n} jogos.`,
        `No information for ${n} games.`,
        `Sin información para ${n} juegos.`,
      );
}

/**
 * One breakdown, in the bars "Os números" draws a shelf's genres with: the
 * name (a link to more of the same where there is somewhere to go), a bar
 * in the accent from one baseline, 10px with a rounded end, and the count at
 * its end. One series, so one colour and no legend; "Outros" is the rest,
 * in grey, drawn against the longest named bar and never past the full
 * width (`breakdownPeak`). The names and counts are text, so the list is
 * its own table.
 */
function BreakdownPanel({
  breakdown,
  lang,
}: {
  breakdown: Breakdown;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const { title, note } = breakdownWords(breakdown.key, lang);
  const peak = breakdownPeak(breakdown.rows);
  const titleId = `list-stats-${breakdown.key}`;
  return (
    <section
      className={listStatsPanelClass}
      aria-labelledby={titleId}
      data-breakdown={breakdown.key}
    >
      <h3
        id={titleId}
        className="m-0 text-15 font-[630] tracking-[-0.02em] text-fg"
      >
        {title}
      </h3>
      <p className="m-0 mt-0.5 text-11 text-muted">{note}</p>
      <ol className="m-0 mt-3.5 grid list-none gap-2.5 p-0">
        {breakdown.rows.map((row) => {
          const other = row.folded !== undefined;
          const name = other
            ? tri(lang, "Outros", "Others", "Otros")
            : breakdown.key === "decades"
              ? decadeLabel(Number(row.name), lang)
              : row.name;
          return (
            <li
              key={other ? "" : row.name}
              className="grid min-w-0 grid-cols-[minmax(5.25rem,8rem)_minmax(0,1fr)_auto] items-center gap-2.5"
            >
              {row.href ? (
                <Link
                  href={row.href}
                  prefetch={false}
                  data-ui
                  className="line-clamp-2 min-w-0 rounded-4 text-12 leading-tight wrap-break-word text-fg no-underline transition-colors duration-(--motion-quick) hover:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
                >
                  {name}
                </Link>
              ) : (
                <span
                  className={cn(
                    "line-clamp-2 min-w-0 text-12 leading-tight wrap-break-word",
                    other ? "text-dim" : "text-fg",
                  )}
                >
                  {name}
                  {other && (
                    <span className="text-muted">
                      {" "}
                      (+{row.folded!.toLocaleString(lang)})
                    </span>
                  )}
                </span>
              )}
              <span aria-hidden className="block min-w-0">
                <span
                  className={cn(
                    "block h-2.5 rounded-r-4",
                    other ? "bg-muted/45" : "bg-brand-bright",
                  )}
                  style={{ width: `${barPercent(row.count, peak)}%` }}
                />
              </span>
              <b className="text-12 font-[620] text-fg tabular-nums">
                {row.count.toLocaleString(lang)}
                <span className="sr-only">
                  {" "}
                  {row.count === 1 ? t.gameLower : t.gamesLower}
                </span>
              </b>
            </li>
          );
        })}
      </ol>
      {breakdown.missing > 0 && (
        <p className="m-0 mt-3 text-11 text-muted">
          {missingWords(breakdown.key, breakdown.missing, lang)}
        </p>
      )}
    </section>
  );
}

/**
 * "Estatísticas", under a list's games: a row of figures, on a tierlist the
 * dot plot of its tiers against the community's scores, and what the games
 * are made of, all from the games on the list (`computeListStats`). Drawn
 * by the server; only the plot, which answers the pointer and the arrows,
 * is a client component.
 */
export function ListStatsSection({
  stats,
  tierlist,
  ownerName,
  lang,
}: {
  stats: ListStats;
  tierlist: boolean;
  /** Who made the list, for a reader who is not them; null for its owner. */
  ownerName: string | null;
  lang: UiLang;
}) {
  const games = stats.games.toLocaleString(lang);
  const tiles: Tile[] = [];
  if (stats.averageScore !== null)
    tiles.push({
      key: "average",
      label: tri(
        lang,
        "Nota média na comunidade",
        "Average community score",
        "Nota media en la comunidad",
      ),
      value: <Score value={stats.averageScore} lang={lang} />,
      sub:
        stats.scored === 1
          ? tri(
              lang,
              "de 1 jogo com nota",
              "across 1 rated game",
              "de 1 juego con nota",
            )
          : tri(
              lang,
              `de ${stats.scored.toLocaleString(lang)} jogos com nota`,
              `across ${stats.scored.toLocaleString(lang)} rated games`,
              `de ${stats.scored.toLocaleString(lang)} juegos con nota`,
            ),
    });
  if (stats.agreement)
    tiles.push({
      key: "agreement",
      label: tri(
        lang,
        "Bate com a comunidade",
        "Agrees with the community",
        "Coincide con la comunidad",
      ),
      value: `${Math.round(stats.agreement.share * 100)}%`,
      sub: tri(
        lang,
        "dos pares em tiers diferentes",
        "of pairs across tiers",
        "de los pares entre tiers",
      ),
    });
  if (stats.contrarian)
    tiles.push({
      key: "contrarian",
      label: tri(
        lang,
        "Mais contra a maré",
        "Most against the grain",
        "Más a contracorriente",
      ),
      value: <Score value={stats.contrarian.score} lang={lang} />,
      // Two lines: the game, then where the author put it against the
      // crowd ("tier S, acima da comunidade"). The placeholder does not
      // expect this figure (`expectedStatTiles`), which few boards earn.
      sub: (
        <span className="grid min-w-0 gap-0.5">
          <GameLink game={stats.contrarian.game} lang={lang} />
          <span className="min-w-0 truncate" data-contrarian-direction>
            {stats.contrarian.direction > 0
              ? tri(
                  lang,
                  `tier ${stats.contrarian.tier.label}, acima da comunidade`,
                  `tier ${stats.contrarian.tier.label}, above the community`,
                  `tier ${stats.contrarian.tier.label}, por encima de la comunidad`,
                )
              : tri(
                  lang,
                  `tier ${stats.contrarian.tier.label}, abaixo da comunidade`,
                  `tier ${stats.contrarian.tier.label}, below the community`,
                  `tier ${stats.contrarian.tier.label}, por debajo de la comunidad`,
                )}
          </span>
        </span>
      ),
    });
  if (stats.best)
    tiles.push({
      key: "best",
      label: tri(
        lang,
        "Melhor nota na comunidade",
        "Best community score",
        "Mejor nota en la comunidad",
      ),
      value: <Score value={stats.best.score} lang={lang} />,
      sub: <GameLink game={stats.best.game} lang={lang} />,
    });
  if (stats.oldest && stats.newest)
    tiles.push(
      {
        key: "oldest",
        label: tri(lang, "Mais antigo", "Oldest", "Más antiguo"),
        value: stats.oldest.year,
        sub: <GameLink game={stats.oldest.game} lang={lang} />,
      },
      {
        key: "newest",
        label: tri(lang, "Mais recente", "Newest", "Más reciente"),
        value: stats.newest.year,
        sub: <GameLink game={stats.newest.game} lang={lang} />,
      },
    );

  const plotTitle =
    ownerName === null
      ? tri(
          lang,
          "Você vs. a comunidade",
          "You vs. the community",
          "Tú vs. la comunidad",
        )
      : tri(
          lang,
          `${ownerName} vs. a comunidade`,
          `${ownerName} vs. the community`,
          `${ownerName} vs. la comunidad`,
        );
  const plotLead =
    ownerName === null
      ? tri(
          lang,
          "Cada ponto é um jogo, posicionado pela nota média da comunidade do uloggd. Tiers altas com pontos à esquerda são gosto seu, não da maioria.",
          "Each dot is a game, placed by its average score from uloggd's community. High tiers with dots on the left are your taste, not the crowd's.",
          "Cada punto es un juego, ubicado por su nota media en la comunidad de uloggd. Tiers altas con puntos a la izquierda son gusto tuyo, no de la mayoría.",
        )
      : tri(
          lang,
          `Cada ponto é um jogo, posicionado pela nota média da comunidade do uloggd. Tiers altas com pontos à esquerda são gosto de ${ownerName}, não da maioria.`,
          `Each dot is a game, placed by its average score from uloggd's community. High tiers with dots on the left are ${ownerName}'s taste, not the crowd's.`,
          `Cada punto es un juego, ubicado por su nota media en la comunidad de uloggd. Tiers altas con puntos a la izquierda son gusto de ${ownerName}, no de la mayoría.`,
        );

  return (
    <section
      className={listStatsSectionClass}
      aria-labelledby="list-stats-title"
      data-list-stats
    >
      <header className="grid min-w-0 gap-1">
        <h2 id="list-stats-title" className={sectionTitleClass}>
          <ChartBar size={17} aria-hidden />
          {tri(lang, "Estatísticas", "Statistics", "Estadísticas")}
        </h2>
        <p className="m-0 text-12 leading-normal text-pretty text-muted">
          {tierlist
            ? tri(
                lang,
                `Feitas com os ${games} jogos desta tierlist e as notas que a comunidade do uloggd deu a eles.`,
                `Worked out from the ${games} games in this tier list and the scores uloggd's community gave them.`,
                `Hechas con los ${games} juegos de esta tierlist y las notas que les dio la comunidad de uloggd.`,
              )
            : tri(
                lang,
                `Feitas com os ${games} jogos desta lista e as notas que a comunidade do uloggd deu a eles.`,
                `Worked out from the ${games} games in this list and the scores uloggd's community gave them.`,
                `Hechas con los ${games} juegos de esta lista y las notas que les dio la comunidad de uloggd.`,
              )}
        </p>
      </header>

      {tiles.length > 0 && (
        <div className={listStatsTilesClass}>
          {tiles.map((tile, index) => (
            <div
              key={tile.key}
              className={listStatsTileClass(index, tiles.length)}
              data-stat={tile.key}
            >
              <span className="text-11 text-muted">{tile.label}</span>
              <strong className="text-20 leading-tight font-[620] text-fg">
                {tile.value}
              </strong>
              {tile.sub && (
                <span className="flex min-w-0 text-11 text-muted">
                  {tile.sub}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {tierlist &&
        (stats.plot ? (
          <TierScorePlot
            rows={stats.plot}
            domain={stats.domain}
            ticks={stats.ticks}
            title={plotTitle}
            lead={plotLead}
            agreementNote={Boolean(stats.agreement)}
            lang={lang}
          />
        ) : (
          <EmptyState
            variant="inline"
            title={
              stats.scored === 0
                ? tri(
                    lang,
                    "Nenhum jogo desta tierlist tem nota na comunidade ainda, então ainda não dá para comparar.",
                    "No game in this tier list has a community score yet, so there is nothing to compare.",
                    "Ningún juego de esta tierlist tiene nota en la comunidad todavía, así que aún no se puede comparar.",
                  )
                : stats.scored === 1
                  ? tri(
                      lang,
                      `Só 1 jogo desta tierlist tem nota na comunidade até agora; a comparação aparece a partir de ${PLOT_MIN_SCORED}.`,
                      `Only 1 game in this tier list has a community score so far; the comparison appears from ${PLOT_MIN_SCORED}.`,
                      `Solo 1 juego de esta tierlist tiene nota en la comunidad por ahora; la comparación aparece a partir de ${PLOT_MIN_SCORED}.`,
                    )
                  : tri(
                      lang,
                      `Só ${stats.scored} jogos desta tierlist têm nota na comunidade até agora; a comparação aparece a partir de ${PLOT_MIN_SCORED}.`,
                      `Only ${stats.scored} games in this tier list have a community score so far; the comparison appears from ${PLOT_MIN_SCORED}.`,
                      `Solo ${stats.scored} juegos de esta tierlist tienen nota en la comunidad por ahora; la comparación aparece a partir de ${PLOT_MIN_SCORED}.`,
                    )
            }
          />
        ))}

      {stats.breakdowns.length > 0 && (
        <div className={listStatsPanelsClass}>
          {stats.breakdowns.map((breakdown) => (
            <BreakdownPanel
              key={breakdown.key}
              breakdown={breakdown}
              lang={lang}
            />
          ))}
        </div>
      )}
    </section>
  );
}
