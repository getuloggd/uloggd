import type { Metadata } from "next";
import { calendarFormatter } from "@/shared/utils/dates";
import { playtimeHours } from "@/features/play/playtime";
import Image from "next/image";
import Link from "next/link";
import {
  BookOpen,
  CalendarDays,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Flag,
  Gamepad2,
  Gem,
  Heart,
  ListChecks,
  MessageSquare,
  Route,
  Sparkles,
  Star,
  UserPlus,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import {
  PageHeader,
  sectionTitleClass,
} from "@/components/shared/page-sections";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ShareButton } from "@/components/shared/share-button";
import { YearImageDownload } from "@/features/profile/components/year-image-download";
import type { YearImageModel } from "@/features/profile/export/year-image-layout";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { Tooltip } from "@/components/ui/tooltip";
import {
  getCatalogSearchOptions,
  getGamesByIds,
} from "@/integrations/igdb/igdb";
import { resolveGameCover } from "@/features/games/game-cover";
import { getPublicProfile } from "@/features/profile/server/profiles";
import {
  recapFigureClass,
  recapFiguresClass,
} from "@/features/profile/recap-classes";
import {
  averageRatingLabel,
  yearRatingAverage,
} from "@/features/profile/recap-rating";
import { profileSubpageClass } from "@/features/profile/subpage-classes";
import { cn } from "@/shared/utils/utils";
import { serverApi, settleServer } from "@/server/api/api-server";
import type { ProfileYear } from "@/features/profile/profile-types";
import {
  MIN_WRAPPED_YEAR,
  parseWrappedYear,
} from "@/features/stats/server/year-wrapped";
import { hasLocale, resolveLocale } from "@/shared/i18n/dictionaries";
import "@/features/profile/styles/profile.css";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { socialMetadata } from "@/server/seo/seo";

type Props = {
  params: Promise<{ lang: string; username: string; year: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang: rawLang, username, year } = await params;
  const lang = resolveLocale(rawLang);
  const title = tri(
    lang,
    `${year} em jogos de @${username}`,
    `@${username}'s ${year} in games`,
    `${year} en juegos de @${username}`,
  );
  const description = tri(
    lang,
    `Veja a retrospectiva de jogos de @${username} em ${year} no uloggd.`,
    `See @${username}'s ${year} year in games on uloggd.`,
    `Mira el resumen de juegos de @${username} en ${year} en uloggd.`,
  );
  return {
    title,
    description,
    ...socialMetadata({
      lang,
      path: `/u/${username}/year/${year}`,
      title,
      description,
      image: null,
      largeImage: true,
    }),
  };
}

/** A count and its noun, so no card here has to spell a plural of its own. */
function plural(count: number, one: string, many: string, lang: UiLang) {
  return `${count.toLocaleString(lang)} ${count === 1 ? one : many}`;
}

/** The month a `YYYY-MM-DD` date or an ISO timestamp falls in, or -1. */
function monthOf(value: string | null | undefined) {
  if (!value || value.length < 7) return -1;
  const month = Number(value.slice(5, 7)) - 1;
  return month >= 0 && month < 12 ? month : -1;
}

export default async function YearWrappedPage({ params }: Props) {
  const { lang, username, year: rawYear } = await params;
  if (!hasLocale(lang)) notFound();
  const year = parseWrappedYear(rawYear);
  if (!year) notFound();
  // Both reads go out at once, and the year's is settled rather than awaited
  // bare. A name nobody holds makes the API answer 404, which `serverApi`
  // raises: unsettled, that threw before the line below could turn it into a
  // page that says the account does not exist, so a mistyped handle here was
  // "something went wrong" instead of "not found".
  const [response, result] = await Promise.all([
    getPublicProfile(username),
    settleServer(
      serverApi.get<ProfileYear>(
        `/profiles/${encodeURIComponent(username)}/year/${year}`,
      ),
    ),
  ]);
  const profile = response?.data;
  if (!profile?.username) notFound();
  // The account exists, so a failure here is a real one and still belongs on
  // the error page rather than being drawn as an empty year.
  if (result.error || !result.data) throw result.error ?? new Error("no year");
  const { sessions, reviews, library, lists, screenshots, journeys, totals } =
    result.data.data;
  const t = uiText(lang);
  const name = profile.display_name || `@${profile.username}`;
  const currentYear = new Date().getUTCFullYear();

  const totalMinutes = sessions.reduce(
    (total, session) => total + (session.minutes ?? 0),
    0,
  );

  // Every game the year played, from either side. Writing a session is one
  // way to record playing something and keeping a library is the other, and a
  // page that read only the first told somebody who uses the second that they
  // had done nothing all year. A library row counts only when the year played
  // it (`played`): adding to the wishlist or rating again moves a row too, and
  // used to count as a game played, even as the game of the year.
  const playedIds = [
    ...new Set([
      ...sessions.map((session) => session.igdb_id),
      ...library.filter((row) => row.played).map((row) => row.igdb_id),
    ]),
  ];
  // Dates arrive as YYYY-MM-DD. A row the year moved can carry a finish or a
  // start from another year, which is not something this year did.
  const inYear = (date: string | null) => Boolean(date?.startsWith(`${year}-`));
  const finishedRows = library.filter((row) => inYear(row.completed_at));
  const finishedIds = new Set([
    ...sessions
      .filter((session) => session.marks_finish)
      .map((session) => session.igdb_id),
    ...finishedRows.map((row) => row.igdb_id),
  ]);
  const startedIds = new Set(
    library.filter((row) => inYear(row.started_at)).map((row) => row.igdb_id),
  );
  const addedCount = library.filter((row) => row.added).length;
  const likedCount = library.filter((row) => row.liked).length;

  // One score per game, the year's review where it has one and the
  // library's rating otherwise (`yearRatingAverage` says why), written as
  // the stats page writes its own (`averageRatingLabel`).
  const average = yearRatingAverage(reviews, library);

  // One bar per month over everything that happened in it rather than over the
  // diary alone: a month spent finishing games and writing about them was
  // drawn as an empty one.
  const monthCounts = Array.from({ length: 12 }, () => 0);
  const bump = (month: number) => {
    if (month >= 0 && month < 12) monthCounts[month] += 1;
  };
  for (const session of sessions) bump(monthOf(session.played_on));
  for (const review of reviews) bump(monthOf(review.created_at));
  for (const row of finishedRows) bump(monthOf(row.completed_at));
  for (const shot of screenshots) bump(monthOf(shot.created_at));
  for (const list of lists) bump(monthOf(list.created_at));
  for (const journey of journeys) bump(monthOf(journey.created_at));

  const minutesByGame = new Map<number, number>();
  const sessionsByGame = new Map<number, number>();
  for (const session of sessions) {
    minutesByGame.set(
      session.igdb_id,
      (minutesByGame.get(session.igdb_id) ?? 0) + (session.minutes ?? 0),
    );
    sessionsByGame.set(
      session.igdb_id,
      (sessionsByGame.get(session.igdb_id) ?? 0) + 1,
    );
  }
  const peakCount = Math.max(...monthCounts, 0);
  const peakMonth = peakCount > 0 ? monthCounts.indexOf(peakCount) : -1;
  // Hours first, then sessions, then whatever was finished: a year kept in the
  // library alone has neither of the first two and still had a game in it.
  const topGameId =
    [...minutesByGame.entries()].sort(
      (a, b) =>
        b[1] - a[1] ||
        (sessionsByGame.get(b[0]) ?? 0) - (sessionsByGame.get(a[0]) ?? 0),
    )[0]?.[0] ??
    [...finishedIds][0] ??
    playedIds[0];

  const games = playedIds.length
    ? await getGamesByIds(playedIds.slice(0, 150))
    : [];
  const byId = new Map(games.map((game) => [game.id, game]));
  const genreCounts = new Map<string, number>();
  for (const game of games)
    for (const genre of game.genres)
      genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
  const topGenres = [...genreCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5);
  const maxGenreCount = topGenres[0]?.[1] ?? 0;
  // A genre leads where it does on the stats page: to the catalogue filtered
  // by it, which needs the id the filter list carries. A name the list does
  // not know stays a word.
  const genreIds = new Map(
    topGenres.length
      ? ((await getCatalogSearchOptions().catch(() => null))?.genres.map(
          (one) => [one.name, one.id] as const,
        ) ?? [])
      : [],
  );
  const topGame = byId.get(topGameId) ?? null;

  // Newest completion first, so the shelf reads as the year running backwards
  // from wherever it ended.
  const finishedGames = finishedRows
    .filter((row) => byId.has(row.igdb_id))
    .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""))
    .map((row) => byId.get(row.igdb_id)!)
    .filter(
      (game, index, all) =>
        all.findIndex((one) => one.id === game.id) === index,
    )
    .slice(0, 12);

  const monthFormatter = calendarFormatter(lang, "month");
  const monthLabels = Array.from({ length: 12 }, (_, index) =>
    monthFormatter.format(new Date(Date.UTC(2024, index, 1))).replace(".", ""),
  );

  const social = totals ?? {
    followers: 0,
    following: 0,
    likes: 0,
    comments: 0,
    minerals: 0,
    screenshots: 0,
    lists: 0,
  };
  // Empty now means nothing at all happened, not merely that no session was
  // written down. Anything below this would have had something to say.
  const isEmpty =
    sessions.length === 0 &&
    reviews.length === 0 &&
    library.length === 0 &&
    lists.length === 0 &&
    screenshots.length === 0 &&
    journeys.length === 0 &&
    social.followers === 0 &&
    social.likes === 0 &&
    social.comments === 0 &&
    social.minerals === 0;

  // A card for a number nobody scored is a row of dashes, so each one is here
  // only if the year put something in it. The first two stay either way: they
  // are what the page is about.
  const stats: Array<{ icon: ReactNode; label: string; value: string } | null> =
    [
      {
        icon: <Gamepad2 size={13} />,
        label: t.games,
        value: playedIds.length.toLocaleString(lang),
      },
      {
        icon: <Flag size={13} />,
        label: tri(lang, "Finalizados", "Finished", "Terminados"),
        value: finishedIds.size.toLocaleString(lang),
      },
      startedIds.size > 0
        ? {
            icon: <Sparkles size={13} />,
            label: tri(lang, "Começados", "Started", "Empezados"),
            value: startedIds.size.toLocaleString(lang),
          }
        : null,
      addedCount > 0
        ? {
            icon: <ListChecks size={13} />,
            label: tri(
              lang,
              "Na biblioteca",
              "Added to library",
              "En la biblioteca",
            ),
            value: addedCount.toLocaleString(lang),
          }
        : null,
      sessions.length > 0
        ? {
            icon: <CalendarDays size={13} />,
            label: t.sessions,
            value: sessions.length.toLocaleString(lang),
          }
        : null,
      reviews.length > 0
        ? {
            icon: <BookOpen size={13} />,
            label: t.reviews,
            value: reviews.length.toLocaleString(lang),
          }
        : null,
      average !== null
        ? {
            icon: <Star size={13} />,
            label: tri(lang, "Nota média", "Average rating", "Nota media"),
            value: averageRatingLabel(average, lang),
          }
        : null,
      likedCount > 0
        ? {
            icon: <Heart size={13} />,
            label: tri(lang, "Favoritos", "Favorites", "Favoritos"),
            value: likedCount.toLocaleString(lang),
          }
        : null,
      social.screenshots > 0
        ? {
            icon: <Camera size={13} />,
            label: t.gallery,
            value: social.screenshots.toLocaleString(lang),
          }
        : null,
      social.lists > 0
        ? {
            icon: <ListChecks size={13} />,
            label: t.lists,
            value: social.lists.toLocaleString(lang),
          }
        : null,
      journeys.length > 0
        ? {
            icon: <Route size={13} />,
            label: tri(lang, "Jornadas", "Journeys", "Jornadas"),
            value: journeys.length.toLocaleString(lang),
          }
        : null,
      social.followers > 0
        ? {
            icon: <UserPlus size={13} />,
            label: tri(
              lang,
              "Novos seguidores",
              "New followers",
              "Nuevos seguidores",
            ),
            value: social.followers.toLocaleString(lang),
          }
        : null,
      social.likes > 0
        ? {
            icon: <Heart size={13} />,
            label: tri(lang, "Curtidas dadas", "Likes given", "Me gusta dados"),
            value: social.likes.toLocaleString(lang),
          }
        : null,
      social.comments > 0
        ? {
            icon: <MessageSquare size={13} />,
            label: t.comments,
            value: social.comments.toLocaleString(lang),
          }
        : null,
      social.minerals > 0
        ? {
            icon: <Gem size={13} />,
            label: tri(lang, "Minerais", "Minerals", "Minerales"),
            value: social.minerals.toLocaleString(lang),
          }
        : null,
      peakMonth >= 0
        ? {
            icon: <Clock3 size={13} />,
            label: tri(
              lang,
              "Mês mais ativo",
              "Busiest month",
              "Mes más activo",
            ),
            value: monthLabels[peakMonth],
          }
        : null,
    ];
  const shownStats = stats.filter((stat) => stat !== null);

  const shareText = tri(
    lang,
    `${plural(playedIds.length, "jogo", "jogos", lang)}, ${finishedIds.size} finalizados${totalMinutes > 0 ? ` e ${playtimeHours(totalMinutes, lang)}` : ""} em ${year} no uloggd.`,
    `${plural(playedIds.length, "game", "games", lang)}, ${finishedIds.size} finished${totalMinutes > 0 ? ` and ${playtimeHours(totalMinutes, lang)}` : ""} in ${year} on uloggd.`,
    `${plural(playedIds.length, "juego", "juegos", lang)}, ${finishedIds.size} terminados${totalMinutes > 0 ? ` y ${playtimeHours(totalMinutes, lang)}` : ""} en ${year} en uloggd.`,
  );
  const shareTitle = tri(
    lang,
    `${year} em jogos de ${name}`,
    `${name}'s ${year} in games`,
    `${year} en juegos de ${name}`,
  );
  const topGameMeta = topGame
    ? [
        (minutesByGame.get(topGame.id) ?? 0) >= 60
          ? playtimeHours(minutesByGame.get(topGame.id) ?? 0, lang)
          : null,
        (sessionsByGame.get(topGame.id) ?? 0) > 0
          ? plural(
              sessionsByGame.get(topGame.id) ?? 0,
              tri(lang, "sessão", "session", "sesión"),
              tri(lang, "sessões", "sessions", "sesiones"),
              lang,
            )
          : null,
        finishedIds.has(topGame.id)
          ? tri(lang, "Finalizado", "Finished", "Terminado")
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  // The picture "Baixar imagem" draws: the headline numbers, the game of
  // the year and the finished shelf, as this page shows them to this reader.
  const imageModel: YearImageModel = {
    eyebrow: tri(lang, "Retrospectiva", "Year in review", "Resumen del año"),
    title: tri(
      lang,
      `${year} em jogos`,
      `${year} in games`,
      `${year} en juegos`,
    ),
    person: { displayName: profile.display_name, username: profile.username },
    figures: [
      { label: t.games, value: playedIds.length.toLocaleString(lang) },
      {
        label: tri(lang, "Finalizados", "Finished", "Terminados"),
        value: finishedIds.size.toLocaleString(lang),
      },
      ...(totalMinutes > 0
        ? [
            {
              label: tri(
                lang,
                "Tempo registrado",
                "Time logged",
                "Tiempo registrado",
              ),
              value: playtimeHours(totalMinutes, lang),
            },
          ]
        : []),
    ],
    topGame: topGame
      ? {
          label: tri(lang, "Jogo do ano", "Game of the year", "Juego del año"),
          name: topGame.name,
          url: resolveGameCover(topGame.coverUrl, null),
          meta: topGameMeta,
        }
      : null,
    finished: finishedGames.length
      ? {
          label: tri(
            lang,
            `Finalizados em ${year}`,
            `Finished in ${year}`,
            `Terminados en ${year}`,
          ),
          games: finishedGames.map((game) => ({
            name: game.name,
            url: resolveGameCover(game.coverUrl, null),
          })),
          total: finishedIds.size,
        }
      : null,
    path: `/u/${profile.username}/year/${year}`,
  };

  return (
    <main className={cn(profileSubpageClass, "year-wrapped")}>
      <PageHeader title={shareTitle} className="mb-6" />
      <div className="year-toolbar">
        {year > MIN_WRAPPED_YEAR ? (
          <Link
            className="year-step"
            href={`/${lang}/u/${profile.username}/year/${year - 1}`}
            aria-label={tri(
              lang,
              "Ano anterior",
              "Previous year",
              "Año anterior",
            )}
          >
            <ChevronLeft size={16} />
          </Link>
        ) : (
          <span className="year-step" aria-hidden data-disabled>
            <ChevronLeft size={16} />
          </span>
        )}
        <strong>{year}</strong>
        {year < currentYear ? (
          <Link
            className="year-step"
            href={`/${lang}/u/${profile.username}/year/${year + 1}`}
            aria-label={tri(lang, "Próximo ano", "Next year", "Año siguiente")}
          >
            <ChevronRight size={16} />
          </Link>
        ) : (
          <span className="year-step" aria-hidden data-disabled>
            <ChevronRight size={16} />
          </span>
        )}
        {/* The share and the picture: under the year on a phone, half the
            row each, and at the row's end from 621px. */}
        <div className="flex basis-full gap-2.5 sm:ml-auto sm:basis-auto">
          <ShareButton
            className="flex-1 sm:flex-none"
            title={shareTitle}
            text={shareText}
            label={t.share}
            copiedLabel={t.linkCopied}
            lang={lang}
          />
          {!isEmpty && (
            <YearImageDownload
              className="flex-1 sm:flex-none"
              name={shareTitle}
              model={imageModel}
              lang={lang}
            />
          )}
        </div>
      </div>
      {isEmpty ? (
        <EmptyState
          icon={Sparkles}
          title={tri(
            lang,
            `Nada registrado em ${year}`,
            `Nothing logged in ${year}`,
            `Nada registrado en ${year}`,
          )}
          lead={tri(
            lang,
            "Jogos, sessões, avaliações, listas, shots e clips visíveis para você aparecerão aqui.",
            "Games, sessions, reviews, lists, shots and clips visible to you will appear here.",
            "Juegos, sesiones, reseñas, listas, shots y clips visibles para ti aparecerán aquí.",
          )}
        />
      ) : (
        <>
          <section className="year-hero-card">
            <small className={eyebrowClass}>
              {totalMinutes > 0
                ? tri(
                    lang,
                    "Tempo registrado",
                    "Time logged",
                    "Tiempo registrado",
                  )
                : tri(
                    lang,
                    "Jogos do ano",
                    "Games this year",
                    "Juegos del año",
                  )}
            </small>
            <strong>
              {totalMinutes > 0
                ? playtimeHours(totalMinutes, lang)
                : playedIds.length.toLocaleString(lang)}
            </strong>
            <p>
              {totalMinutes > 0
                ? tri(
                    lang,
                    `Em ${plural(playedIds.length, "jogo", "jogos", lang)} ao longo de ${year}.`,
                    `Across ${plural(playedIds.length, "game", "games", lang)} through ${year}.`,
                    `En ${plural(playedIds.length, "juego", "juegos", lang)} a lo largo de ${year}.`,
                  )
                : tri(
                    lang,
                    `${plural(finishedIds.size, "finalizado", "finalizados", lang)} ao longo de ${year}.`,
                    `${plural(finishedIds.size, "finished", "finished", lang)} through ${year}.`,
                    `${plural(finishedIds.size, "terminado", "terminados", lang)} a lo largo de ${year}.`,
                  )}
            </p>
          </section>
          <div className={recapFiguresClass}>
            {shownStats.map((stat, index) => (
              <div
                className={recapFigureClass(index, shownStats.length)}
                key={stat.label}
              >
                <small>
                  {stat.icon} {stat.label}
                </small>
                <strong>{stat.value}</strong>
              </div>
            ))}
          </div>
          <section className="year-panel">
            <h2 className={sectionTitleClass}>
              {tri(
                lang,
                "Atividade por mês",
                "Activity by month",
                "Actividad por mes",
              )}
            </h2>
            <p>
              {tri(
                lang,
                "Sessões, avaliações, finalizações, listas, jornadas, shots e clips.",
                "Sessions, reviews, finishes, lists, journeys, shots and clips.",
                "Sesiones, reseñas, finalizaciones, listas, jornadas, shots y clips.",
              )}
            </p>
            <div className="year-month-chart">
              {monthCounts.map((count, index) => (
                <div className="year-month-col" key={index}>
                  <Tooltip
                    label={`${monthLabels[index]}: ${plural(
                      count,
                      tri(lang, "registro", "entry", "registro"),
                      tri(lang, "registros", "entries", "registros"),
                      lang,
                    )}`}
                  >
                    <div className="year-month-slot">
                      {index === peakMonth && (
                        <b className="year-month-peak">{count}</b>
                      )}
                      <span
                        className="year-month-bar"
                        style={{
                          height:
                            peakCount > 0 && count > 0
                              ? `${Math.max(5, Math.round((count / peakCount) * 100))}%`
                              : "0%",
                        }}
                      />
                    </div>
                  </Tooltip>
                  <small>{monthLabels[index]}</small>
                </div>
              ))}
            </div>
            <p className="sr-only">
              {monthCounts
                .map((count, index) => `${monthLabels[index]}: ${count}`)
                .join(", ")}
            </p>
          </section>
          {finishedGames.length > 0 && (
            <section className="year-panel">
              <h2 className={sectionTitleClass}>
                {tri(
                  lang,
                  `Finalizados em ${year}`,
                  `Finished in ${year}`,
                  `Terminados en ${year}`,
                )}
              </h2>
              <p>
                {finishedIds.size > finishedGames.length
                  ? tri(
                      lang,
                      `Os ${finishedGames.length} mais recentes de ${finishedIds.size}.`,
                      `The ${finishedGames.length} most recent of ${finishedIds.size}.`,
                      `Los ${finishedGames.length} más recientes de ${finishedIds.size}.`,
                    )
                  : tri(
                      lang,
                      "Na ordem em que o ano os deixou para trás.",
                      "In the order the year left them behind.",
                      "En el orden en que el año los dejó atrás.",
                    )}
              </p>
              <div className="year-finished">
                {finishedGames.map((game) => (
                  <Link key={game.id} href={`/${lang}/game/${game.slug}`}>
                    <span>
                      <Image
                        src={resolveGameCover(game.coverUrl, null)}
                        alt=""
                        fill
                        sizes="96px"
                      />
                    </span>
                    <small>{game.name}</small>
                  </Link>
                ))}
              </div>
            </section>
          )}
          <div className="year-columns">
            {topGame && (
              <section className="year-panel">
                <h2 className={sectionTitleClass}>
                  {tri(
                    lang,
                    "Jogo do ano",
                    "Game of the year",
                    "Juego del año",
                  )}
                </h2>
                <p>
                  {(minutesByGame.get(topGame.id) ?? 0) > 0
                    ? tri(
                        lang,
                        "Onde suas horas foram parar.",
                        "Where your hours went.",
                        "Dónde se fueron tus horas.",
                      )
                    : tri(
                        lang,
                        "O que o ano guardou.",
                        "What the year kept.",
                        "Lo que el año guardó.",
                      )}
                </p>
                <Link
                  className="year-top-game"
                  href={`/${lang}/game/${topGame.slug}`}
                >
                  <span className="year-top-cover">
                    <Image
                      src={resolveGameCover(topGame.coverUrl, null)}
                      alt=""
                      fill
                      sizes="72px"
                    />
                  </span>
                  <span className="year-top-copy">
                    <strong>{topGame.name}</strong>
                    <small>{topGameMeta}</small>
                  </span>
                </Link>
              </section>
            )}
            {topGenres.length > 0 && (
              <section className="year-panel">
                <h2 className={sectionTitleClass}>
                  {tri(
                    lang,
                    "Gêneros do ano",
                    "Genres of the year",
                    "Géneros del año",
                  )}
                </h2>
                <p>
                  {tri(
                    lang,
                    "Contagem dos jogos do ano por gênero.",
                    "The year's games per genre.",
                    "Los juegos del año por género.",
                  )}
                </p>
                <ol className="year-genres">
                  {topGenres.map(([genre, count]) => (
                    <li key={genre}>
                      {genreIds.has(genre) ? (
                        <Link
                          className="year-genre-name"
                          href={`/${lang}/search?genres=${genreIds.get(genre)}`}
                        >
                          {genre}
                        </Link>
                      ) : (
                        <span className="year-genre-name">{genre}</span>
                      )}
                      <span className="year-genre-track">
                        <i
                          style={{
                            width: `${Math.max(6, Math.round((count / maxGenreCount) * 100))}%`,
                          }}
                        />
                      </span>
                      <b>{count.toLocaleString(lang)}</b>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
          {(lists.length > 0 || journeys.length > 0) && (
            <div className="year-columns">
              {lists.length > 0 && (
                <section className="year-panel">
                  <h2 className={sectionTitleClass}>
                    {tri(
                      lang,
                      "Listas criadas",
                      "Lists made",
                      "Listas creadas",
                    )}
                  </h2>
                  <p>
                    {tri(
                      lang,
                      "Coleções, tierlists e bingos que começaram neste ano.",
                      "Collections, tier lists, and bingo cards that started this year.",
                      "Colecciones, tierlists y bingos que empezaron este año.",
                    )}
                  </p>
                  <ol className="year-made">
                    {lists.slice(0, 6).map((list) => (
                      <li key={list.public_id}>
                        <Link href={`/${lang}/lists/${list.public_id}`}>
                          <strong>{list.name}</strong>
                          <small>
                            {[
                              list.kind === "TIERLIST"
                                ? list.tier_shape === "PYRAMID"
                                  ? tri(lang, "Pirâmide", "Pyramid", "Pirámide")
                                  : tri(
                                      lang,
                                      "Tierlist",
                                      "Tier list",
                                      "Tierlist",
                                    )
                                : list.kind === "BINGO"
                                  ? "Bingo"
                                  : tri(
                                      lang,
                                      "Coleção",
                                      "Collection",
                                      "Colección",
                                    ),
                              plural(
                                list.items,
                                t.gameLower,
                                t.gamesLower,
                                lang,
                              ),
                            ].join(" · ")}
                          </small>
                        </Link>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
              {journeys.length > 0 && (
                <section className="year-panel">
                  <h2 className={sectionTitleClass}>
                    {tri(
                      lang,
                      "Jornadas abertas",
                      "Journeys started",
                      "Jornadas abiertas",
                    )}
                  </h2>
                  <p>
                    {tri(
                      lang,
                      "As partidas que ganharam um nome.",
                      "The playthroughs that got a name.",
                      "Las partidas que recibieron un nombre.",
                    )}
                  </p>
                  <ol className="year-made">
                    {journeys.slice(0, 6).map((journey) => (
                      <li key={journey.public_id}>
                        <Link href={`/${lang}/journal/${journey.public_id}`}>
                          <strong>{journey.title}</strong>
                          <small>
                            {byId.get(journey.igdb_id)?.name ??
                              tri(lang, "Jornada", "Journey", "Jornada")}
                          </small>
                        </Link>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
}
