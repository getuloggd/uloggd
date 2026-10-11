"use client";

import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import {
  GAME_STATE_EVENT,
  type GameStateEvent,
} from "@/features/games/game-actions";
import { libraryStatusLabel } from "@/features/games/game-status";
import { formatRating } from "@/features/reviews/review-rating";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** The reader's own library row for a game, as the list read returns it. */
export type ListViewerState = {
  igdb_id: number;
  status: string;
  playing: boolean;
  backlog: boolean;
  wishlist: boolean;
  quick_rating: number | null;
};

type Shelf =
  "COMPLETED" | "PLAYING" | "ON_HOLD" | "DROPPED" | "BACKLOG" | "WISHLIST";

/**
 * Which shelves a game sits on. Playing, backlog and wishlist are flags beside
 * the status, so one game can be on two (played and being played again).
 */
function shelvesOf(state: ListViewerState): Shelf[] {
  const shelves: Shelf[] = [];
  if (state.status === "COMPLETED") shelves.push("COMPLETED");
  if (state.playing || state.status === "PLAYING") shelves.push("PLAYING");
  if (state.status === "ON_HOLD") shelves.push("ON_HOLD");
  if (state.status === "DROPPED") shelves.push("DROPPED");
  if (state.backlog) shelves.push("BACKLOG");
  if (state.wishlist || state.status === "WISHLIST") shelves.push("WISHLIST");
  return shelves;
}

const SHELF_ORDER: Shelf[] = [
  "COMPLETED",
  "PLAYING",
  "ON_HOLD",
  "DROPPED",
  "BACKLOG",
  "WISHLIST",
];

/**
 * How far the reader is through a list: the games they have played (played,
 * shelved or abandoned, the statuses that say a game was played at all), each
 * shelf's count, and the average of their own ratings for the games in it,
 * unrated ones left out rather than counted as zero.
 */
export function listPlayedSummary(
  gameIds: readonly number[],
  states: readonly ListViewerState[],
) {
  const ids = new Set(gameIds);
  const mine = states.filter((state) => ids.has(state.igdb_id));
  const counts = new Map<Shelf, number>();
  let played = 0;
  let ratingSum = 0;
  let rated = 0;
  for (const state of mine) {
    const shelves = shelvesOf(state);
    for (const shelf of shelves)
      counts.set(shelf, (counts.get(shelf) ?? 0) + 1);
    if (
      shelves.includes("COMPLETED") ||
      shelves.includes("ON_HOLD") ||
      shelves.includes("DROPPED")
    )
      played += 1;
    if (state.quick_rating != null) {
      ratingSum += state.quick_rating;
      rated += 1;
    }
  }
  const total = ids.size;
  return {
    total,
    played,
    percent: total ? Math.round((played / total) * 100) : 0,
    average: rated ? Math.round(ratingSum / rated) : null,
    rated,
    shelves: SHELF_ORDER.flatMap((shelf) =>
      counts.get(shelf) ? [{ shelf, count: counts.get(shelf)! }] : [],
    ),
  };
}

const SHELF_DOT: Record<Shelf, string> = {
  COMPLETED: "bg-completed",
  PLAYING: "bg-playing",
  ON_HOLD: "bg-muted",
  DROPPED: "bg-muted",
  BACKLOG: "bg-backlog",
  WISHLIST: "bg-wishlist",
};

/**
 * "Você jogou 12 de 40" over a list, for a signed-in reader. Follows the
 * cards: marking a game played from its card in the grid moves the count.
 *
 * No `<p>` inside: the list header's stylesheet sizes and colours every
 * paragraph in it (for the description), and that rule is unlayered, so it
 * would beat these utilities.
 */
export function ListPlayedStats({
  gameIds,
  initial,
  lang,
}: {
  gameIds: number[];
  initial: ListViewerState[];
  lang: UiLang;
}) {
  const [states, setStates] = useState(initial);
  const [seenInitial, setSeenInitial] = useState(initial);
  if (initial !== seenInitial) {
    setSeenInitial(initial);
    setStates(initial);
  }

  useEffect(() => {
    function sync(event: Event) {
      const { gameId, state, removed } = (event as CustomEvent<GameStateEvent>)
        .detail;
      setStates((current) => {
        const others = current.filter((item) => item.igdb_id !== gameId);
        return removed || !state
          ? others
          : [...others, { ...state, igdb_id: gameId }];
      });
    }
    window.addEventListener(GAME_STATE_EVENT, sync);
    return () => window.removeEventListener(GAME_STATE_EVENT, sync);
  }, []);

  const summary = listPlayedSummary(gameIds, states);
  if (!summary.total) return null;
  return (
    <section
      className="mt-4 grid w-full max-w-140 min-w-0 gap-2.5 rounded-10 border border-line bg-panel px-3.5 py-3"
      aria-label={tri(
        lang,
        "Seu progresso nesta lista",
        "Your progress on this list",
        "Tu progreso en esta lista",
      )}
    >
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="text-13 text-dim">
          <strong className="font-semibold text-fg">
            {tri(
              lang,
              `Você jogou ${summary.played} de ${summary.total}`,
              `You played ${summary.played} of ${summary.total}`,
              `Jugaste ${summary.played} de ${summary.total}`,
            )}
          </strong>{" "}
          <span className="text-muted tabular-nums">({summary.percent}%)</span>
        </div>
        {summary.average !== null && (
          <div className="inline-flex items-center gap-1 text-12 text-muted">
            <Star
              size={12}
              fill="currentColor"
              className="text-gold"
              aria-hidden
            />
            {tri(lang, "Sua média", "Your average", "Tu media")}{" "}
            <strong className="font-semibold text-fg tabular-nums">
              {formatRating(summary.average, "stars_5", lang)}
            </strong>
          </div>
        )}
      </div>
      <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-inset">
        <span
          className="block h-full rounded-full bg-completed transition-[width] duration-(--motion-normal) ease-(--ease-out)"
          style={{ width: `${summary.percent}%` }}
        />
      </div>
      {summary.shelves.length > 0 && (
        <ul
          className="flex min-w-0 flex-wrap gap-1.5"
          aria-label={tri(lang, "Por status", "By status", "Por estado")}
        >
          {summary.shelves.map(({ shelf, count }) => (
            <li
              key={shelf}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-raised px-2 py-0.5 text-11 text-dim"
            >
              <span
                aria-hidden
                className={cn("size-1.5 rounded-full", SHELF_DOT[shelf])}
              />
              {libraryStatusLabel(shelf, lang)}
              <strong className="font-semibold text-fg tabular-nums">
                {count}
              </strong>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
