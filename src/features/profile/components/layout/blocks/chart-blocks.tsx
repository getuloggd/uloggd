import { genreName } from "@/features/profile/genre-names";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { BlockViewProps } from "../block-types";
import { BlockTitle, titleOr } from "./block-parts";
import { HeatmapGrid } from "./heatmap-grid";

/**
 * The profile's charts: the activity map and the genre radar. Both draw an
 * aggregate the server counted (`/profiles/{username}/stats/days` and
 * `/genres`) and fetch nothing themselves, like every block view.
 */

/** The heading of an activity map, for the block and its placeholder. */
export function heatmapTitle(config: { title: string }, lang: UiLang) {
  return titleOr(
    config.title,
    tri(lang, "Mapa de atividade", "Activity map", "Mapa de actividad"),
  );
}

/** "Últimos 90 dias", the window the map covers, beside its heading. */
export function heatmapPeriod(days: number, lang: UiLang) {
  return tri(
    lang,
    `Últimos ${days} dias`,
    `Last ${days} days`,
    `Últimos ${days} días`,
  );
}

/** The heading of a genre chart, for the block and its placeholder. */
export function genresTitle(config: { title: string }, lang: UiLang) {
  return titleOr(
    config.title,
    tri(lang, "Principais gêneros", "Top genres", "Géneros principales"),
  );
}

/** The quiet note at the end of a chart's heading row. */
export function ChartNote({ children }: { children: string }) {
  return (
    <span className="flex-none text-11 font-normal whitespace-nowrap text-muted">
      {children}
    </span>
  );
}

/**
 * Every day of the window as a square, weeks as columns from Monday, shaded
 * by how much happened that day relative to the busiest one.
 */
export function HeatmapBlock({ block, data, lang }: BlockViewProps<"heatmap">) {
  return (
    <section className="min-w-0">
      <BlockTitle
        title={heatmapTitle(block.config, lang)}
        action={<ChartNote>{heatmapPeriod(block.config.days, lang)}</ChartNote>}
      />
      <HeatmapGrid data={data} lang={lang} />
    </section>
  );
}

/**
 * A genre's name short enough to sit around the chart: the catalogue's
 * abbreviation where it gives one ("Role-playing (RPG)" is RPG), the first
 * of two names joined by a slash. The list beside the chart keeps the whole
 * name.
 */
export function shortGenre(name: string) {
  const abbreviation = /\(([^)]+)\)\s*$/.exec(name);
  if (abbreviation) return abbreviation[1].trim();
  const first = name.split("/")[0].trim();
  return first.length > 16 ? `${first.slice(0, 15).trimEnd()}…` : first;
}

/** Room around the chart for its labels, in the drawing's own units. */
const VIEW = { width: 320, height: 236, radius: 78 };
const RINGS = [0.25, 0.5, 0.75, 1];

/** Where the axis of genre `index` of `count` points, starting at the top. */
function corner(index: number, count: number, scale: number) {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
  return {
    x: VIEW.width / 2 + Math.cos(angle) * VIEW.radius * scale,
    y: VIEW.height / 2 + Math.sin(angle) * VIEW.radius * scale,
  };
}

const points = (list: { x: number; y: number }[]) =>
  list.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

/**
 * The genres of the games the profile played, as a radar in the theme's
 * accent (each axis out of the top genre's count), beside the list of their
 * whole names and counts. Under three genres there is no shape to draw, so
 * the list stands alone.
 */
export function GenresBlock({ block, data, lang }: BlockViewProps<"genres">) {
  const { genres, games } = data;
  const top = Math.max(1, ...genres.map((genre) => genre.games));
  const radar = genres.length >= 3;
  const number = new Intl.NumberFormat(lang);
  return (
    <section className="min-w-0">
      <BlockTitle
        title={genresTitle(block.config, lang)}
        action={
          games > 0 ? (
            <ChartNote>
              {tri(
                lang,
                `${number.format(games)} ${games === 1 ? "jogo" : "jogos"}`,
                `${number.format(games)} ${games === 1 ? "game" : "games"}`,
                `${number.format(games)} ${games === 1 ? "juego" : "juegos"}`,
              )}
            </ChartNote>
          ) : undefined
        }
      />
      <div
        className={cn(
          "grid min-w-0 items-center gap-4",
          radar && "@lg/block:grid-cols-[minmax(0,1fr)_minmax(0,13rem)]",
        )}
      >
        {radar && (
          <svg
            viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
            aria-hidden
            className="mx-auto block h-auto w-full max-w-88 overflow-visible"
          >
            {RINGS.map((ring) => (
              <polygon
                key={ring}
                points={points(
                  genres.map((_, index) => corner(index, genres.length, ring)),
                )}
                className="fill-none stroke-line"
                strokeWidth={1}
              />
            ))}
            {genres.map((genre, index) => {
              const end = corner(index, genres.length, 1);
              return (
                <line
                  key={genre.name}
                  x1={VIEW.width / 2}
                  y1={VIEW.height / 2}
                  x2={end.x}
                  y2={end.y}
                  className="stroke-line"
                  strokeWidth={1}
                />
              );
            })}
            <polygon
              points={points(
                genres.map((genre, index) =>
                  corner(index, genres.length, genre.games / top),
                ),
              )}
              className="fill-brand-bright/25 stroke-brand-bright"
              strokeWidth={2}
              strokeLinejoin="round"
            />
            {genres.map((genre, index) => {
              const at = corner(index, genres.length, genre.games / top);
              return (
                <circle
                  key={genre.name}
                  cx={at.x}
                  cy={at.y}
                  r={3.5}
                  className="fill-brand-bright"
                />
              );
            })}
            {genres.map((genre, index) => {
              const at = corner(index, genres.length, 1.14);
              const dx = at.x - VIEW.width / 2;
              const dy = at.y - VIEW.height / 2;
              return (
                <text
                  key={genre.name}
                  x={at.x}
                  y={at.y + (dy > 8 ? 9 : dy < -8 ? -2 : 4)}
                  textAnchor={
                    Math.abs(dx) < 8 ? "middle" : dx > 0 ? "start" : "end"
                  }
                  fontSize={12}
                  fontWeight={600}
                  className="fill-dim"
                >
                  {shortGenre(genreName(genre.name, lang))}
                </text>
              );
            })}
          </svg>
        )}
        <ol className="flex min-w-0 flex-col gap-1.5">
          {genres.map((genre) => (
            <li
              key={genre.name}
              className="flex min-w-0 flex-col gap-1 text-12 text-fg"
            >
              <span className="flex min-w-0 items-baseline justify-between gap-2">
                <span className="min-w-0 truncate font-semibold">
                  {genreName(genre.name, lang)}
                </span>
                <span className="flex-none text-11 text-muted tabular-nums">
                  {number.format(genre.games)}
                </span>
              </span>
              <span aria-hidden className="block h-1 rounded-full bg-inset">
                <span
                  className="block h-full rounded-full bg-brand-bright"
                  style={{
                    width: `${Math.max(4, (genre.games / top) * 100)}%`,
                  }}
                />
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
