"use client";

import Link from "next/link";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronRight } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { SafeImage } from "@/features/media/components/safe-image";
import {
  tierColorStyle,
  tierNameClass,
} from "@/features/tierlists/tier-board-classes";
import {
  formatScore,
  laneOffset,
  type PlotDot,
  type PlotRow,
} from "@/features/lists/list-stats";
import {
  listStatsPanelClass,
  PLOT_LANE_STEP,
  plotDotRingClass,
  plotPlace,
  plotPlateClass,
  plotRowColumnsClass,
  plotRowHeight,
  plotTrackClass,
} from "@/features/lists/list-stats-classes";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

const ratingsWord = (count: number, lang: UiLang) =>
  count === 1
    ? tri(lang, "avaliação", "rating", "valoración")
    : tri(lang, "avaliações", "ratings", "valoraciones");

/**
 * "Você vs. a comunidade": every scored game of a tierlist as a dot on one
 * row per tier, placed by the community's average, with the tier's median
 * marked. After the dot plot of a friend's anime ranking site the owner
 * showed (2026-10-20).
 *
 * - The dots wear the tier's colour, which the list's author chose, so the
 *   tier is also named beside its row: the colour is never the only way to
 *   tell the rows apart. Each row is the board's row at the plot's scale
 *   (`plotPlateClass`, `plotTrackClass`): the name bold on a plate in the
 *   colour, its ink black or white by the contrast it holds, joined to a
 *   track tinted with the colour. Every other word is in the text tokens.
 * - 8px dots with a 2px ring in the track's colour, so dots that touch stay
 *   apart; equal scores stack on lines above and below the middle
 *   (`assignLanes`). Each dot's target is 24px. The axis's ends sit inside
 *   the track by a dot's reach (`plotPlace`), so a score on the first or
 *   last tick is drawn whole.
 * - One tab stop for the whole plot: the arrows walk a row (left and right)
 *   and move between rows to the nearest score (up and down), Home and End
 *   go to a row's ends, Enter opens the game. Focus shows what hover shows.
 * - The same numbers as a table behind "Ver como tabela", and the medians
 *   as text beside their rows.
 */
export function TierScorePlot({
  rows,
  domain,
  ticks,
  title,
  lead,
  agreementNote,
  lang,
}: {
  rows: PlotRow[];
  domain: [number, number];
  ticks: number[];
  title: string;
  lead: string;
  /** Explain "Bate com a comunidade", when the section shows it. */
  agreementNote?: boolean;
  lang: UiLang;
}) {
  const id = useId();
  const plotRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const place = (score: number) => plotPlace(score, domain);
  const firstRow = rows.findIndex((row) => row.dots.length > 0);
  const current = active ?? (firstRow === -1 ? null : `${firstRow}:0`);
  const unscored = rows.reduce((sum, row) => sum + row.unscored.length, 0);
  const lastTick = ticks.length - 1;
  // A phone keeps every other label, both ends always among them.
  const tickOnPhone = (index: number) =>
    index === 0 ||
    index === lastTick ||
    (index % 2 === 0 && !(lastTick % 2 === 1 && index === lastTick - 1));

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const dot = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-plot-dot]",
    );
    if (!dot) return;
    const row = Number(dot.dataset.row);
    const index = Number(dot.dataset.index);
    const dots = rows[row]?.dots ?? [];
    let next: [number, number] | null = null;
    if (event.key === "ArrowRight")
      next = [row, Math.min(dots.length - 1, index + 1)];
    else if (event.key === "ArrowLeft") next = [row, Math.max(0, index - 1)];
    else if (event.key === "Home") next = [row, 0];
    else if (event.key === "End") next = [row, dots.length - 1];
    else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const step = event.key === "ArrowUp" ? -1 : 1;
      let target = row + step;
      while (rows[target] && !rows[target].dots.length) target += step;
      const score = dots[index]?.score ?? 0;
      const candidates = rows[target]?.dots;
      if (candidates?.length) {
        let nearest = 0;
        candidates.forEach((candidate, at) => {
          if (
            Math.abs(candidate.score - score) <
            Math.abs(candidates[nearest].score - score)
          )
            nearest = at;
        });
        next = [target, nearest];
      } else next = [row, index];
    } else return;
    event.preventDefault();
    const key = `${next[0]}:${next[1]}`;
    setActive(key);
    plotRef.current
      ?.querySelector<HTMLElement>(`[data-plot-key="${key}"]`)
      ?.focus();
  }

  const dotLabel = (dot: PlotDot, row: PlotRow) =>
    tri(
      lang,
      `${dot.name}: nota ${dot.score} na comunidade, tier ${row.label}`,
      `${dot.name}: community score ${dot.score}, tier ${row.label}`,
      `${dot.name}: nota ${dot.score} en la comunidad, tier ${row.label}`,
    );

  return (
    <figure
      className={listStatsPanelClass}
      aria-labelledby={`${id}-title`}
      data-tier-plot
    >
      <figcaption className="grid gap-1">
        <h3
          id={`${id}-title`}
          className="m-0 min-w-0 text-15 font-[630] tracking-[-0.02em] wrap-break-word text-fg"
        >
          {title}
        </h3>
        <p className="m-0 max-w-[640px] text-12 leading-normal text-pretty text-dim">
          {lead}
        </p>
      </figcaption>

      <div
        ref={plotRef}
        role="group"
        aria-label={title}
        aria-describedby={`${id}-legend`}
        className="mt-4 grid min-w-0 gap-3 sm:gap-0.5"
        onKeyDown={move}
      >
        {rows.map((row, rowIndex) => {
          const medianText =
            row.median === null ? "-" : formatScore(row.median, lang);
          return (
            <div
              key={row.id}
              className={plotRowColumnsClass}
              style={tierColorStyle(row.color)}
              data-plot-row
            >
              {/* The name wraps rather than being cut: on a 320px phone a
                  name of 30 characters takes a second line. */}
              <div className="mb-1 flex min-w-0 items-center justify-between gap-2 sm:hidden">
                <span className="min-w-0 rounded-6 bg-(--tier) px-1.5 text-12 leading-5 font-bold tracking-[-0.02em] wrap-break-word text-(--tier-ink)">
                  {row.label}
                </span>
                <span className="flex-none text-11 text-muted tabular-nums">
                  {tri(lang, "mediana", "median", "mediana")} {medianText}
                </span>
              </div>
              <span className={plotPlateClass}>
                <span className={tierNameClass(row.label, "plot")}>
                  {row.label}
                </span>
              </span>
              <div
                className={plotTrackClass}
                style={{ minHeight: plotRowHeight(row.lanes) }}
              >
                <div className="absolute inset-0">
                  {ticks.map((tick) => (
                    <span
                      key={tick}
                      aria-hidden
                      className="absolute inset-y-0 w-px bg-line"
                      style={{ left: place(tick) }}
                    />
                  ))}
                  {row.median !== null && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute top-1/2 z-[1] h-5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fg"
                      style={{ left: place(row.median) }}
                      data-plot-median
                    />
                  )}
                  {row.dots.map((dot, index) => {
                    const key = `${rowIndex}:${index}`;
                    return (
                      <Tooltip
                        key={dot.igdbId}
                        label={
                          <span className="flex max-w-60 items-center gap-2.5 text-left">
                            <SafeImage
                              src={dot.coverUrl}
                              fallbackSrc={dot.fallbackUrl}
                              alt=""
                              width={30}
                              height={40}
                              unoptimized
                              className="h-10 w-7.5 flex-none rounded-4 bg-raised object-cover"
                            />
                            <span className="grid min-w-0 gap-0.5">
                              <span className="text-12 font-semibold wrap-break-word text-fg">
                                {dot.name}
                              </span>
                              <span className="text-11 font-normal text-dim">
                                <strong className="font-semibold text-fg">
                                  {dot.score}
                                </strong>{" "}
                                {tri(
                                  lang,
                                  "na comunidade",
                                  "from the community",
                                  "en la comunidad",
                                )}
                                {" · "}
                                {dot.scoreCount.toLocaleString(lang)}{" "}
                                {ratingsWord(dot.scoreCount, lang)}
                                {" · "}
                                {tri(lang, "tier", "tier", "tier")} {row.label}
                              </span>
                            </span>
                          </span>
                        }
                      >
                        <Link
                          href={`/${lang}/game/${dot.slug}`}
                          prefetch={false}
                          data-ui
                          data-plot-dot
                          data-plot-key={key}
                          data-row={rowIndex}
                          data-index={index}
                          tabIndex={key === current ? 0 : -1}
                          aria-label={dotLabel(dot, row)}
                          onFocus={() => setActive(key)}
                          className={cn(
                            "absolute z-[2] size-2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[scale] duration-(--motion-quick) before:absolute before:-inset-2 before:rounded-full before:content-[''] hover:z-[3] hover:scale-150 focus-visible:z-[3] focus-visible:scale-150 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
                            plotDotRingClass,
                          )}
                          style={{
                            left: place(dot.score),
                            top: `calc(50% + ${laneOffset(dot.lane) * PLOT_LANE_STEP}px)`,
                            background: row.color,
                          }}
                        />
                      </Tooltip>
                    );
                  })}
                </div>
                {!row.dots.length && (
                  <span className="absolute inset-0 grid place-items-center text-11 text-muted">
                    {tri(
                      lang,
                      "Nenhum jogo com nota",
                      "No rated games",
                      "Ningún juego con nota",
                    )}
                  </span>
                )}
              </div>
              <span className="self-center text-right text-12 text-dim tabular-nums max-sm:hidden">
                {medianText}
              </span>
            </div>
          );
        })}

        <div className={cn(plotRowColumnsClass, "mt-1")} aria-hidden>
          <span className="max-sm:hidden" />
          <div className="relative h-5 border-t border-line-strong">
            <div className="absolute inset-0">
              {ticks.map((tick, index) => (
                <span
                  key={tick}
                  className={cn(
                    "absolute top-1 -translate-x-1/2 text-10 leading-none text-muted tabular-nums",
                    !tickOnPhone(index) && "max-sm:hidden",
                  )}
                  style={{ left: place(tick) }}
                >
                  {tick}
                </span>
              ))}
            </div>
          </div>
          <span className="pt-1 text-right text-10 leading-none text-muted max-sm:hidden">
            {tri(lang, "mediana", "median", "mediana")}
          </span>
        </div>
      </div>

      <div
        id={`${id}-legend`}
        className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-11 text-muted"
      >
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden
            className="size-2 rounded-full bg-muted ring-2 ring-panel"
          />
          {tri(lang, "um jogo", "a game", "un juego")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3.5 w-0.5 rounded-full bg-fg" />
          {tri(lang, "mediana da tier", "tier median", "mediana de la tier")}
        </span>
        <span>
          {tri(
            lang,
            "eixo: nota média na comunidade do uloggd, de 0 a 100",
            "axis: average score from uloggd's community, 0 to 100",
            "eje: nota media en la comunidad de uloggd, de 0 a 100",
          )}
        </span>
      </div>

      {(unscored > 0 || agreementNote) && (
        <div className="mt-2 grid gap-1 text-11 leading-normal text-pretty text-muted">
          {unscored > 0 && (
            <p className="m-0">
              {unscored === 1
                ? tri(
                    lang,
                    "1 jogo ainda sem nota na comunidade ficou fora do gráfico.",
                    "1 game with no community score yet is left out of the chart.",
                    "1 juego todavía sin nota en la comunidad quedó fuera del gráfico.",
                  )
                : tri(
                    lang,
                    `${unscored.toLocaleString(lang)} jogos ainda sem nota na comunidade ficaram fora do gráfico.`,
                    `${unscored.toLocaleString(lang)} games with no community score yet are left out of the chart.`,
                    `${unscored.toLocaleString(lang)} juegos todavía sin nota en la comunidad quedaron fuera del gráfico.`,
                  )}
            </p>
          )}
          {agreementNote && (
            <p className="m-0">
              {tri(
                lang,
                "“Bate com a comunidade” compara cada par de jogos com nota em tiers diferentes: bate quando o da tier mais alta tem a nota maior.",
                "“Agrees with the community” compares every pair of rated games in different tiers: it agrees when the one in the higher tier has the higher score.",
                "“Coincide con la comunidad” compara cada par de juegos con nota en tiers distintas: coincide cuando el de la tier más alta tiene la nota mayor.",
              )}
            </p>
          )}
        </div>
      )}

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
              <th scope="col" className="w-px py-1.5 pr-3 font-semibold">
                {tri(lang, "Tier", "Tier", "Tier")}
              </th>
              <th scope="col" className="py-1.5 pr-3 font-semibold">
                {tri(lang, "Jogo", "Game", "Juego")}
              </th>
              <th
                scope="col"
                className="w-px py-1.5 pr-3 text-right font-semibold whitespace-nowrap"
              >
                {tri(lang, "Nota", "Score", "Nota")}
              </th>
              <th
                scope="col"
                className="w-px py-1.5 text-right font-semibold whitespace-nowrap"
              >
                {tri(lang, "Avaliações", "Ratings", "Valoraciones")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.flatMap((row) =>
              [
                ...[...row.dots].reverse(),
                ...row.unscored.map((game) => ({
                  ...game,
                  score: null,
                  scoreCount: 0,
                })),
              ].map((game) => (
                <tr
                  key={`${row.id}:${game.igdbId}`}
                  className="border-b border-line align-top last:border-0"
                >
                  <td className="py-1.5 pr-3 whitespace-nowrap text-dim">
                    <span className="inline-flex max-w-24 min-w-0 items-center gap-1.5">
                      <span
                        aria-hidden
                        className="size-2 flex-none rounded-full"
                        style={{ background: row.color }}
                      />
                      <span className="min-w-0 truncate">{row.label}</span>
                    </span>
                  </td>
                  <td className="py-1.5 pr-3 wrap-break-word">
                    <Link
                      href={`/${lang}/game/${game.slug}`}
                      prefetch={false}
                      data-ui
                      className="text-fg no-underline hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
                    >
                      {game.name}
                    </Link>
                  </td>
                  <td className="py-1.5 pr-3 text-right whitespace-nowrap text-fg tabular-nums">
                    {game.score === null
                      ? tri(lang, "sem nota", "no score", "sin nota")
                      : game.score}
                  </td>
                  <td className="py-1.5 text-right text-dim tabular-nums">
                    {game.scoreCount.toLocaleString(lang)}
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
