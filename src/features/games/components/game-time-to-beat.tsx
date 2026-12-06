import { Clock3, Gauge, Play, Trophy, Users } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import {
  communityTimeSource,
  timeToBeatLength,
  timeToBeatRows,
  timeToBeatSource,
  type CommunityTime,
  type TimeToBeat,
  type TimeToBeatRow,
} from "@/features/games/time-to-beat";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { GameRailHeader } from "./game-rail-header";
import { gameRailNoteClass } from "./game-ui";

const ICONS = {
  hastily: Gauge,
  normally: Play,
  completely: Trophy,
  community: Users,
};

function rowName(key: TimeToBeatRow["key"], lang: UiLang) {
  if (key === "hastily") return tri(lang, "Campanha", "Main story", "Campaña");
  if (key === "normally")
    return tri(lang, "Com extras", "With extras", "Con extras");
  if (key === "community")
    return tri(lang, "No uloggd", "On uloggd", "En uloggd");
  return "100%";
}

/**
 * The time-to-beat chart's rows: one column of names, one of bars and one
 * of times, shared by the three rows (a subgrid), so every bar starts on one
 * line whatever the names' length in each language and the three read on
 * one scale. The site's breakdown bars: one series, so one colour, the
 * accent, and no legend; 8px tall from the baseline with a 4px round end;
 * the time beside each bar in the text colour, never on it. A definition
 * list, so a screen reader hears "Campanha, 32h" and the bar is left out.
 * Exported for its test.
 */
export const timeToBeatListClass =
  "m-0 mt-4 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-2.5";
export const timeToBeatRowClass =
  "col-span-3 grid min-h-5 grid-cols-subgrid items-center";
/** The row's icon centred on its name, as the header's is on its lines. */
export const timeToBeatNameClass =
  "flex min-w-0 items-center gap-1.5 text-12 leading-normal whitespace-nowrap text-dim [&>svg]:flex-none [&>svg]:text-muted";
export const timeToBeatBarClass = "block h-2 rounded-r-4 bg-brand-bright";

/**
 * "Tempo para zerar" in the game page's rail: IGDB's three times and
 * uloggd's own median as a small bar chart, where each comes from, and an
 * empty state when there is none. Drawn on the server and never animated:
 * it is part of the page.
 */
export function GameTimeToBeat({
  time,
  community = null,
  lang,
}: {
  time: TimeToBeat | null;
  community?: CommunityTime | null;
  lang: UiLang;
}) {
  const rows = timeToBeatRows(time, community);
  const fromIgdb = rows.some((row) => row.key !== "community");
  return (
    <section
      className="game-surface"
      aria-labelledby="game-time-title"
      data-game-rail="time"
    >
      <GameRailHeader
        id="game-time-title"
        icon={Clock3}
        title={tri(
          lang,
          "Tempo para zerar",
          "Time to beat",
          "Tiempo para completarlo",
        )}
      />
      {rows.length > 0 ? (
        <>
          <dl className={timeToBeatListClass}>
            {rows.map((row) => {
              const Icon = ICONS[row.key];
              return (
                <div key={row.key} className={timeToBeatRowClass}>
                  <dt className={timeToBeatNameClass}>
                    <Icon size={13} aria-hidden />
                    {rowName(row.key, lang)}
                  </dt>
                  <dd className="col-span-2 m-0 grid grid-cols-subgrid items-center">
                    <span aria-hidden className="block min-w-0">
                      <span
                        className={timeToBeatBarClass}
                        style={{ width: `${row.percent}%` }}
                      />
                    </span>
                    <span className="text-right text-12 leading-normal font-[620] whitespace-nowrap text-fg tabular-nums">
                      {timeToBeatLength(row.seconds, lang)}
                    </span>
                  </dd>
                </div>
              );
            })}
          </dl>
          {fromIgdb && (
            <p className={gameRailNoteClass}>
              {timeToBeatSource(time?.count ?? 0, lang)}
            </p>
          )}
          {community && community.minutes > 0 && (
            <p className={gameRailNoteClass}>
              {communityTimeSource(community.players, lang)}
            </p>
          )}
        </>
      ) : (
        <EmptyState
          variant="inline"
          className="mt-4 min-h-20"
          title={tri(
            lang,
            "Duração ainda não disponível na IGDB.",
            "Playtime is not available on IGDB yet.",
            "La duración todavía no está disponible en IGDB.",
          )}
        />
      )}
    </section>
  );
}
