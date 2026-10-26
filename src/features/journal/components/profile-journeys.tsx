"use client";

import Image from "next/image";
import { playtime } from "@/features/play/playtime";
import Link from "next/link";
import {
  CalendarDays,
  Clock3,
  Flag,
  LoaderCircle,
  Plus,
  Repeat,
  Trophy,
} from "lucide-react";
import { useState } from "react";
import { useApi } from "@/shared/hooks/use-api";
import { api } from "@/shared/api/api-client";
import { LoadError } from "@/components/ui/load-error";
import { ArchiveStreamSkeleton } from "@/components/shared/workspace-body-skeletons";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  isJourneyStatus,
  journeyStatusLabel,
} from "@/features/games/game-status";
import { journeyStatusPillClass } from "@/features/journal/journey-page-classes";
import { slugTitle } from "@/shared/utils/slug-title";

type JourneyRow = {
  id: string;
  public_id: string;
  igdb_id: number;
  game_slug: string;
  title: string;
  status: string | null;
  started_on: string | null;
  finished_on: string | null;
  replay: boolean | null;
  mastered: boolean | null;
  progress: string | null;
  minutes: string | number;
  sessions: string | number;
  last_played: string | null;
};

type CatalogGame = {
  id: number;
  slug: string;
  name: string;
  cover_url: string;
  release_year: number | null;
};

type JourneyPage = {
  data: JourneyRow[];
  games: CatalogGame[];
  page?: { number: number; size: number; has_more: boolean };
};

const PAGE_SIZE = 24;

/**
 * A later page added to what is already listed, without repeating a run that
 * slid from one page into the next while somebody was reading.
 */
export function appendJourneyPage<T extends { id: string }>(
  shown: T[],
  next: T[],
): T[] {
  const seen = new Set(shown.map((run) => run.id));
  return [...shown, ...next.filter((run) => !seen.has(run.id))];
}

/**
 * Somebody's playthroughs, as a list.
 *
 * The archive beside this shows what a person wrote and the days they logged.
 * A run is the thing those days belong to, and it was readable only from the
 * game it was of: this is the same archive asked the third way.
 *
 * What a stranger sees is what the database lets them: a run with nothing
 * public in it is not here, and the hours are the hours of the sessions they
 * are allowed to read.
 */
export function ProfileJourneys({
  username,
  lang,
}: {
  username: string;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const base = `/profiles/${encodeURIComponent(username)}/journeys?limit=${PAGE_SIZE}`;
  const answer = useApi<JourneyPage>(base, { keepPrevious: true });
  // The pages past the first, loaded on request. The list stopped at 24
  // although the API pages, so anybody with more runs than that could not
  // reach the rest. Reset whenever the first page is read again, so a reload
  // never appends to a list it replaced.
  const [more, setMore] = useState<{
    rows: JourneyRow[];
    games: CatalogGame[];
    page: number;
    hasMore: boolean;
  } | null>(null);
  const [seenPayload, setSeenPayload] = useState(answer.payload);
  if (seenPayload !== answer.payload) {
    setSeenPayload(answer.payload);
    setMore(null);
  }
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const rows = appendJourneyPage(answer.payload?.data ?? [], more?.rows ?? []);
  const games = new Map(
    [...(answer.payload?.games ?? []), ...(more?.games ?? [])].map((game) => [
      game.id,
      game,
    ]),
  );
  const hasMore = more ? more.hasMore : Boolean(answer.payload?.page?.has_more);

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    const page = (more?.page ?? 1) + 1;
    setLoadingMore(true);
    setMoreFailed(false);
    // The whole envelope, not only its rows: `page.has_more` is what says
    // whether there is a next one.
    const data = await api
      .get<JourneyPage>(`${base}&page=${page}`)
      .catch(() => null);
    setLoadingMore(false);
    if (!data) {
      setMoreFailed(true);
      return;
    }
    setMore((was) => ({
      rows: [...(was?.rows ?? []), ...data.data],
      games: [...(was?.games ?? []), ...data.games],
      page,
      hasMore: Boolean(data.page?.has_more),
    }));
  }

  if (answer.error && !answer.payload)
    return (
      <LoadError
        lang={lang}
        onRetry={answer.reload}
        what={tri(lang, "as jornadas", "these runs", "los recorridos")}
      />
    );
  if (answer.loading && !answer.payload) return <ArchiveStreamSkeleton />;
  if (!rows.length && !answer.error && !answer.loading)
    return (
      <p className="profile-journeys-empty">
        {tri(
          lang,
          "Nenhuma jornada por aqui ainda.",
          "No runs here yet.",
          "Ningún recorrido por aquí todavía.",
        )}
      </p>
    );

  return (
    <>
      {answer.error != null && (
        <LoadError
          lang={lang}
          onRetry={answer.reload}
          what={tri(lang, "as jornadas", "these runs", "los recorridos")}
        />
      )}
      <div className="pending-region" data-stale={answer.stale || undefined}>
        <ol className="profile-journeys">
          {rows.map((run) => {
            const game = games.get(Number(run.igdb_id));
            const minutes = Number(run.minutes) || 0;
            const sessions = Number(run.sessions) || 0;
            const status = isJourneyStatus(run.status) ? run.status : null;
            return (
              <li key={run.id}>
                <Link href={`/${lang}/journal/${run.public_id}`}>
                  <span className="profile-journey-cover">
                    {game?.cover_url && (
                      <Image src={game.cover_url} alt="" fill sizes="64px" />
                    )}
                  </span>
                  <span className="profile-journey-text">
                    <strong>{run.title}</strong>
                    <small>{game?.name ?? slugTitle(run.game_slug)}</small>
                    <span className="profile-journey-facts">
                      {/* The site's status pill, as the run's own page
                          draws it; it was the one pill in capitals. */}
                      {status && (
                        <span className={journeyStatusPillClass(status)}>
                          {journeyStatusLabel(status, lang)}
                        </span>
                      )}
                      {sessions > 0 && (
                        <span>
                          <CalendarDays size={12} aria-hidden />
                          {tri(
                            lang,
                            `${sessions} ${sessions === 1 ? "sessão" : "sessões"}`,
                            `${sessions} ${sessions === 1 ? "session" : "sessions"}`,
                            `${sessions} ${sessions === 1 ? "sesión" : "sesiones"}`,
                          )}
                        </span>
                      )}
                      {minutes > 0 && (
                        <span>
                          <Clock3 size={12} aria-hidden />
                          {playtime(minutes)}
                        </span>
                      )}
                      {run.replay && (
                        <span>
                          <Repeat size={12} aria-hidden />
                          {tri(lang, "Rejogada", "Replay", "Rejugada")}
                        </span>
                      )}
                      {run.mastered && (
                        <span>
                          <Trophy size={12} aria-hidden />
                          {tri(lang, "Platinada", "Mastered", "Platinada")}
                        </span>
                      )}
                      {run.progress && (
                        <span>
                          <Flag size={12} aria-hidden />
                          {run.progress}
                        </span>
                      )}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
        {/* The archive's own "load more", the one the other tabs beside
            this one use. */}
        {hasMore && !answer.stale && (
          <div className="load-more-row">
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
            >
              {loadingMore ? (
                <LoaderCircle className="spin" size={15} aria-hidden />
              ) : (
                <Plus size={15} aria-hidden />
              )}
              {loadingMore ? t.loading : t.loadMore}
            </button>
            {moreFailed && <span role="alert">{t.couldNotLoad}</span>}
          </div>
        )}
      </div>
    </>
  );
}
