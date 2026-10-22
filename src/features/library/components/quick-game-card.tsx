"use client";

import { api, settle } from "@/shared/api/api-client";
import { formatRating } from "@/features/reviews/review-rating";

import { motion, PresenceContext } from "motion/react";
import { useStill } from "@/shared/hooks/use-still";
import { EASE_OUT, MOTION_MS, SPRING } from "@/shared/constants/motion";
import Link from "next/link";
import { Check, Clock3, Gift, Heart, LoaderCircle, Star } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import { resolveGameCover } from "@/features/games/game-cover";
import { GameMetaLine } from "@/features/games/components/game-meta-line";
import { SafeImage } from "@/features/media/components/safe-image";
import { Tooltip } from "@/components/ui/tooltip";
import { SpawndLogo } from "@/features/games/components/spawnd-logo";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { libraryStatusLabels } from "@/features/games/game-status";
import {
  broadcastGameState,
  GAME_STATE_EVENT,
  type GameStateEvent,
} from "@/features/games/game-actions";
import { requestMineralCheck } from "@/features/wallet/mineral-check";
import { GameQuickActions } from "./game-quick-actions";

type Status =
  "WISHLIST" | "BACKLOG" | "PLAYING" | "COMPLETED" | "DROPPED" | "ON_HOLD";

type State = {
  status: Status;
  playing: boolean;
  backlog: boolean;
  wishlist: boolean;
  liked: boolean;
  quick_rating: number | null;
  custom_cover_url: string | null;
} | null;
/** A viewer's own state for one game, as the card draws it. */
export type QuickGameCardState = NonNullable<State>;

export function QuickGameCard({
  game,
  initial,
  lang,
  rank,
  enabled = true,
  meta,
  removable = false,
  onRemove,
  onStateChange,
  spawndAvailable = false,
  hrefSuffix = "",
  coverMark,
}: {
  game: {
    id: number;
    slug: string;
    name: string;
    coverUrl: string;
    releaseYear: number | null;
    genres: string[];
    publishers?: string[];
    developers?: string[];
    /** The credited company's page, for its link under the name. */
    primaryCompany?: { name: string; slug: string } | null;
  };
  initial: State;
  lang: UiLang;
  rank?: number;
  enabled?: boolean;
  /** The line under the name, in place of the year and the company. */
  meta?: React.ReactNode;
  removable?: boolean;
  onRemove?: () => void;
  onStateChange?: (state: NonNullable<State>) => void;
  spawndAvailable?: boolean;
  hrefSuffix?: string;
  /** Something the context marks on the cover (a showcase's favourite band). */
  coverMark?: React.ReactNode;
}) {
  const t = uiText(lang);
  const [state, setState] = useState<State>(initial);
  // Adopt a new state handed down from above, until the viewer acts here.
  //
  // Shelves that fetch themselves draw their cards first and learn the viewer's
  // own state for those games a moment later, from a second read; a card that
  // only took `initial` at mount kept showing "not in your library" for a game
  // that was. But that read can have left before a click on this card and land
  // after it, carrying the state from before the click. Once the viewer has
  // acted, this card's own write is the newer truth, and it already tells every
  // other card for the game through GAME_STATE_EVENT, so nothing from above is
  // allowed to overwrite it.
  const [acted, setActed] = useState(false);
  const [seenInitial, setSeenInitial] = useState<State>(initial);
  if (seenInitial !== initial) {
    setSeenInitial(initial);
    if (!acted) setState(initial);
  }
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    function sync(event: Event) {
      const detail = (event as CustomEvent<GameStateEvent>).detail;
      if (detail.gameId !== game.id) return;
      if (detail.removed) setRemoved(true);
      else if (detail.state) setState(detail.state);
    }
    window.addEventListener(GAME_STATE_EVENT, sync);
    return () => window.removeEventListener(GAME_STATE_EVENT, sync);
  }, [game.id]);

  // One table, in lib/game-status.ts: this lived here and in the panel on a
  // game's page, word for word, and in two of the three languages the rest of
  // the interface speaks.
  const labels = libraryStatusLabels(lang);

  // Optimistic: flip the card immediately, reconcile with the canonical
  // state from the RPC (broadcast only that), and revert on error.
  function predict(override: Partial<NonNullable<State>>): NonNullable<State> {
    return {
      status: "BACKLOG",
      playing: false,
      backlog: false,
      wishlist: false,
      liked: false,
      quick_rating: null,
      custom_cover_url: null,
      ...(state ?? {}),
      ...override,
    };
  }

  async function update(
    action:
      "status" | "clear_status" | "playing" | "backlog" | "wishlist" | "liked",
    value: boolean | Status,
  ) {
    if (pending) return;
    setActed(true);
    const previous = state;
    // Nothing is predicted for a status being turned off: where the game goes
    // back to is what it was before that status went on, which only the row
    // knows. It arrives with the answer a moment later.
    if (action !== "clear_status")
      setState(
        predict(
          action === "status"
            ? {
                status: value as Status,
                ...(value === "PLAYING" ? { playing: true } : {}),
              }
            : { [action]: value as boolean },
        ),
      );
    setPending(action === "clear_status" ? "status" : action);
    setError(null);
    const { data, error: actionError } = await settle(
      api.post<{ data: unknown }>("/library", {
        igdb_id: game.id,
        game_slug: game.slug,
        [action]: value,
      }),
    );
    if (actionError) {
      setState(previous);
      setError(
        tri(
          lang,
          "Não foi possível atualizar.",
          "Could not update.",
          "No se pudo actualizar.",
        ),
      );
    } else {
      const next = data as NonNullable<State>;
      setState(next);
      onStateChange?.(next);
      broadcastGameState(game.id, next);
      requestMineralCheck();
    }
    setPending(null);
  }

  async function rate(value: number | null) {
    if (pending) return;
    setActed(true);
    const previous = state;
    setState(predict({ quick_rating: value }));
    setPending("rating");
    setError(null);
    const { data, error: actionError } = await settle(
      api.post<{ data: unknown }>("/library", {
        igdb_id: game.id,
        game_slug: game.slug,
        rating: value,
      }),
    );
    if (actionError) {
      setState(previous);
      setError(
        tri(
          lang,
          "Não foi possível salvar sua nota.",
          "Could not save your rating.",
          "No se pudo guardar tu nota.",
        ),
      );
    } else {
      const next = data as NonNullable<State>;
      setState(next);
      onStateChange?.(next);
      broadcastGameState(game.id, next);
      requestMineralCheck();
    }
    setPending(null);
  }

  async function remove() {
    if (pending) return;
    setActed(true);
    setPending("remove");
    setError(null);
    const { error: actionError } = await settle(
      api.delete<{ data: unknown }>(`/library/${game.id}`),
    );
    if (actionError) {
      setError(
        tri(
          lang,
          "Não foi possível remover este jogo.",
          "Could not remove this game.",
          "No se pudo quitar este juego.",
        ),
      );
      setPending(null);
      return;
    }
    setRemoving(true);
    window.setTimeout(() => {
      setRemoved(true);
      onRemove?.();
      broadcastGameState(game.id, null, true);
    }, 180);
  }

  // Above the `removed` early return: hooks have to run in the same order on
  // every render, and this one sat below it.
  const still = useStill();
  // Only a card that joins a list already on screen fades in: one added by a
  // filter or a sort inside an AnimatePresence, which itself skips the cards
  // of its first render. Anywhere else the entrance ran as the card mounted,
  // and Motion writes `initial` into the server's HTML, so every shelf rendered
  // on the server arrived at opacity 0 and stayed blank, after its skeleton had
  // gone, until the scripts ran. Outside a presence list there is no context.
  const joining = useContext(PresenceContext) !== null;
  const played = state?.status === "COMPLETED";
  const image = resolveGameCover(game.coverUrl, state?.custom_cover_url);

  if (removed) return null;

  return (
    // The existing element becomes the animated one rather than being wrapped:
    // this card is a grid item on the library page and a wrapper would take
    // that role, changing how every cell is sized. `layout` is what makes the
    // cards that stay slide when one is filtered out or removed instead of
    // jumping to their new cells.
    <motion.article
      className="quick-game-card"
      data-context-kind="game"
      data-context-title={game.name}
      data-removing={removing || undefined}
      style={{ viewTransitionName: `library-game-${game.id}` }}
      layout={still ? false : "position"}
      initial={still || !joining ? false : { opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={still ? undefined : { opacity: 0, scale: 0.97 }}
      transition={
        still
          ? { duration: 0 }
          : {
              ...SPRING,
              opacity: { duration: MOTION_MS.quick / 1000, ease: EASE_OUT },
            }
      }
    >
      <div className="quick-cover" data-context-image>
        {/* Custom cover selection belongs to the game page; cards only display it. */}
        <SafeImage
          src={image}
          fallbackSrc={game.coverUrl}
          alt={`${t.coverOf} ${game.name}`}
          width={264}
          height={352}
          unoptimized
        />
        {/* No prefetch. A <Link> fetches its target as it scrolls into view,
            and a game page's metadata asks IGDB for the game, so a grid of
            twenty-four covers spent twenty-four of the four requests a second
            the whole deployment has, on games nobody opened. Clicking now
            waits for the first bytes of the answer before the page's own
            skeleton appears, which is a fraction of what those lookups were
            costing every real page load queued behind them. */}
        <Link
          prefetch={false}
          className="quick-game-link"
          data-context-link
          href={`/${lang}/game/${game.slug}${hrefSuffix}`}
          aria-label={`${t.open} ${game.name}`}
        />
        {rank && (
          <span className="quick-rank">{String(rank).padStart(2, "0")}</span>
        )}
        {coverMark}
        {spawndAvailable && (
          <span
            className="quick-spawnd-badge"
            aria-label={tri(
              lang,
              "Jogável no spawnd",
              "Playable on spawnd",
              "Jugable en spawnd",
            )}
          >
            <SpawndLogo compact />
            {t.playable}
          </span>
        )}
        {enabled &&
          state &&
          (state.wishlist || state.backlog || state.liked) && (
            <div
              className="quick-card-flags"
              aria-label={tri(
                lang,
                "Listas salvas",
                "Saved lists",
                "Listas guardadas",
              )}
            >
              {state.wishlist && (
                <Tooltip label={labels.WISHLIST}>
                  <span data-action="wishlist" aria-label={labels.WISHLIST}>
                    <Gift size={11} />
                  </span>
                </Tooltip>
              )}
              {state.backlog && (
                <Tooltip label="Backlog">
                  <span data-action="backlog" aria-label="Backlog">
                    <Clock3 size={11} />
                  </span>
                </Tooltip>
              )}
              {state.liked && (
                <Tooltip label={t.favorite}>
                  <span data-action="liked" aria-label={t.favorite}>
                    <Heart size={11} fill="currentColor" />
                  </span>
                </Tooltip>
              )}
            </div>
          )}
        <div className="quick-card-details">
          <strong>{game.name}</strong>
          {state?.quick_rating ? (
            <span>
              <Star size={11} fill="currentColor" />
              {formatRating(state.quick_rating, "stars_5", lang)}
            </span>
          ) : null}
        </div>
        {enabled && (
          <div className="quick-action-bar">
            <Tooltip label={labels.COMPLETED}>
              <button
                type="button"
                data-action="completed"
                data-active={played || undefined}
                aria-pressed={played}
                aria-label={labels.COMPLETED}
                data-context-action="completed"
                disabled={Boolean(pending)}
                onClick={() =>
                  update(played ? "clear_status" : "status", "COMPLETED")
                }
              >
                {pending === "status" ? (
                  <LoaderCircle className="spin" size={16} aria-hidden />
                ) : (
                  <Check size={16} />
                )}
              </button>
            </Tooltip>
            <Tooltip label="Backlog">
              <button
                type="button"
                data-action="backlog"
                data-active={state?.backlog || undefined}
                aria-pressed={state?.backlog ?? false}
                aria-label="Backlog"
                data-context-action="backlog"
                disabled={Boolean(pending)}
                onClick={() => update("backlog", !state?.backlog)}
              >
                {pending === "backlog" ? (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                ) : (
                  <Clock3 size={15} />
                )}
              </button>
            </Tooltip>
            {/* The shared menu, not a copy: the shelf on the home page uses
                the same component, so the actions cannot drift apart. */}
            <GameQuickActions
              lang={lang}
              game={game}
              state={state}
              pending={pending}
              update={update}
              rate={rate}
              removable={removable}
              onRemove={remove}
            />
          </div>
        )}
        {error && (
          <span className="quick-card-error" role="alert">
            {error}
          </span>
        )}
      </div>
      <h3>
        <Link prefetch={false} href={`/${lang}/game/${game.slug}${hrefSuffix}`}>
          {game.name}
        </Link>
      </h3>
      <p className="quick-card-meta">
        <span>
          {/* The genre used to stand in when IGDB named no company, which is
              why the same card read "1997 · Square" on one shelf and
              "1997 · Role-playing" on another. The year alone is the honest
              answer when nobody is credited. */}
          {meta ?? <GameMetaLine game={game} lang={lang} />}
        </span>
      </p>
    </motion.article>
  );
}
