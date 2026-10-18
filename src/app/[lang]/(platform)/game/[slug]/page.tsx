import { getMediaUrl } from "@/features/media/media-url";
import type { ComposerDraft } from "@/features/drafts/drafts";
import { contentKey } from "@/shared/utils/public-id";
import {
  serverApi,
  settleServer,
  captureApiRequest,
} from "@/server/api/api-server";
import type { CommentScope } from "@/features/privacy/comment-scope";
import type { Visibility } from "@/features/privacy/visibility";
import { calendarDateFromSeconds } from "@/shared/utils/dates";
import { getLibraryCards } from "@/features/library/server/library-state";
import type {
  DiaryRecord,
  JourneyRecord,
  ReviewRecord,
} from "@/features/activity/content-types";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { Clock3, Gauge, Play, ShieldCheck, Star, Trophy } from "lucide-react";
import { GameExtendedContent } from "@/features/games/components/game-extended-content";
import { RecordView } from "@/features/games/components/record-view";
import { GameAgeGate } from "@/features/games/components/game-age-gate";
import {
  GameMediaGallery,
  GameMediaPreview,
} from "@/features/games/components/game-media-gallery";
import { GamePageTabs } from "@/features/games/components/game-page-tabs";
import { GameLanguageTable } from "@/features/games/components/game-language-table";
import { GameLineageRows } from "@/features/games/components/game-lineage";
import { GameTabTrigger } from "@/features/games/components/game-tab-trigger";
import { SpawndGamePanel } from "@/features/games/components/spawnd-game-panel";
import { CoverSelector } from "@/features/library/components/cover-selector";
import { GameActionPanel } from "@/features/library/components/game-action-panel";
import { GameCopies } from "@/features/library/components/game-copies";
import { SeriesProgress } from "@/features/series/components/series-progress";
import { SeriesProgressSkeleton } from "@/features/series/components/series-progress-skeleton";
import { GameLogActions } from "@/features/journal/components/game-log-actions";
import { ActivityStream } from "@/features/activity/components/activity-stream";
import { getGameBySlug } from "@/integrations/igdb/igdb";
import { isOldEnough } from "@/features/age/age-access";
import { getOwnAgeProfile } from "@/features/age/own-age-profile";
import {
  ANONYMOUS_AGE_COOKIE,
  readAnonymousAgeAssertion,
} from "@/features/age/server/anonymous-age";
import { resolveGameCover } from "@/features/games/game-cover";
import { GameMetaLine } from "@/features/games/components/game-meta-line";
import { jsonLd, socialMetadata, SITE_URL } from "@/server/seo/seo";
import { getAuthUser } from "@/server/auth/session";
import { getActivity } from "@/features/activity/server/activity";
import { getSpawndGame } from "@/integrations/spawnd/spawnd";
import { getCommunityGameStats } from "@/features/games/server/community-stats";
import { SpawndLogo } from "@/features/games/components/spawnd-logo";
import {
  gameGutterClass,
  gamePanelRowClass,
} from "@/features/games/components/game-ui";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { ShareButton } from "@/components/shared/share-button";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { getCommunityGameRatings } from "@/features/games/server/community-ratings";
import type { Copy } from "@/features/library/library-copies";
import { E2E_ENABLED } from "@/server/testing/e2e";
import { cn } from "@/shared/utils/utils";

type Props = PageProps<"/[lang]/game/[slug]">;

// Streams the community feed after first paint: getActivity fans out into
// Supabase and IGDB lookups, so it must not block the page shell.
async function GameCommunityStream({
  gameId,
  lang,
  viewerId,
}: {
  gameId: number;
  lang: UiLang;
  viewerId?: string;
}) {
  if (E2E_ENABLED)
    return <ActivityStream entries={[]} lang={lang} viewerId={viewerId} />;
  const entries = await getActivity({
    gameId,
    limit: 12,
  });
  return <ActivityStream entries={entries} lang={lang} viewerId={viewerId} />;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) return {};
  const game = await getGameBySlug(slug);
  if (!game) return {};
  const description =
    game.summary.slice(0, 180) ||
    tri(
      lang,
      `Informações, mídia e sua jornada em ${game.name}.`,
      `Information, media, and your journey through ${game.name}.`,
      `Información, medios y tu recorrido en ${game.name}.`,
    );
  return {
    title: game.name,
    description,
    ...socialMetadata({
      lang,
      path: `/game/${game.slug}`,
      title: game.name,
      description,
      image: null,
      largeImage: true,
    }),
  };
}

export default async function GamePage({ params, searchParams }: Props) {
  const requestData = captureApiRequest();
  const requestCookies = cookies();
  const requestUser = getAuthUser();
  const [{ lang, slug }, query] = await Promise.all([params, searchParams]);
  if (!hasLocale(lang)) notFound();
  const t = uiText(lang);
  const [game, user, cookieJar] = await Promise.all([
    getGameBySlug(slug),
    requestUser,
    requestCookies,
    requestData,
  ]);
  if (!game) notFound();

  const brazilRating = game.ageRatings.find((rating) => rating.region === "BR");
  const minimumAge = brazilRating?.minimumAge ?? 0;
  const anonymousAge = user
    ? null
    : readAnonymousAgeAssertion(cookieJar.get(ANONYMOUS_AGE_COOKIE)?.value);
  const relatedIds = game.related.flatMap((group) =>
    group.games.map((related) => related.id),
  );
  const [
    ageProfile,
    savedResult,
    logResult,
    journeyResult,
    reviewResult,
    communityRatings,
    copyResult,
    communityStats,
  ] = await Promise.all([
    user ? getOwnAgeProfile() : Promise.resolve(null),
    user
      ? getLibraryCards([game.id, ...relatedIds])
      : Promise.resolve({ data: [] }),
    user
      ? serverApi.get<{ data: DiaryRecord[] }>(
          `/journal/entries?game=${game.id}&limit=366`,
        )
      : Promise.resolve({ data: [] }),
    user
      ? serverApi.get<{ data: JourneyRecord[] }>(
          `/journal/journeys?game=${game.id}&limit=1000`,
        )
      : Promise.resolve({ data: [] }),
    user
      ? serverApi.get<{ data: ReviewRecord[] }>(
          `/reviews?game=${game.id}&limit=20`,
        )
      : Promise.resolve({ data: [] }),
    getCommunityGameRatings([game.id]),
    user
      ? settleServer(
          serverApi.get<{ data: Copy[] }>(`/library/copies?game=${game.id}`),
        )
      : Promise.resolve({ data: null, error: null }),
    getCommunityGameStats([game.id]),
  ]);
  const activity = communityStats.get(game.id) ?? null;
  const communityRating = communityRatings.get(game.id) ?? null;
  const copies = copyResult.data?.data ?? [];
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "VideoGame",
    name: game.name,
    url: `${SITE_URL}/${lang}/game/${game.slug}`,
    image: game.coverUrl,
    ...(game.summary ? { description: game.summary } : {}),
    ...(game.releaseTimestamp
      ? {
          datePublished: new Date(game.releaseTimestamp * 1000)
            .toISOString()
            .slice(0, 10),
        }
      : {}),
    ...(game.genres.length ? { genre: game.genres } : {}),
    ...(game.platforms.length ? { gamePlatform: game.platforms } : {}),
    ...(game.searchFilters.publishers.length
      ? {
          publisher: game.searchFilters.publishers.map((item) => ({
            "@type": "Organization",
            name: item.name,
            ...(item.slug
              ? { url: `${SITE_URL}/${lang}/company/${item.slug}` }
              : {}),
          })),
        }
      : {}),
    ...(game.searchFilters.developers.length
      ? {
          author: game.searchFilters.developers.map((item) => ({
            "@type": "Organization",
            name: item.name,
            ...(item.slug
              ? { url: `${SITE_URL}/${lang}/company/${item.slug}` }
              : {}),
          })),
        }
      : {}),
    // Schema.org describes the score owned by uloggd, the only score the
    // page shows.
    ...(communityRating
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: communityRating.rating,
            ratingCount: communityRating.count,
            bestRating: 100,
            worstRating: 0,
          },
        }
      : {}),
  };
  if (user && !ageProfile?.birth_date) redirect(`/${lang}/onboarding/username`);
  if (
    brazilRating &&
    minimumAge > 0 &&
    (user
      ? !ageProfile?.birth_date ||
        !isOldEnough(ageProfile.birth_date, minimumAge)
      : anonymousAge === null || anonymousAge < minimumAge)
  ) {
    return (
      <>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={jsonLd(structuredData)}
        />
        <GameAgeGate
          gameName={game.name}
          coverUrl={game.coverUrl}
          releaseYear={game.releaseYear}
          platforms={game.platforms}
          rating={brazilRating}
          lang={lang}
          signedIn={Boolean(user)}
        />
      </>
    );
  }
  const savedGames = savedResult.data;
  // A draft being picked up from `/drafts`. Read under the viewer's identity,
  // so only their own answers, and used only when it is about this game.
  const draftKey =
    user && typeof query.draft === "string" ? contentKey(query.draft) : null;
  const initialDraft = draftKey
    ? await settleServer(
        serverApi.get<{ data: ComposerDraft }>(`/drafts/${query.draft}`),
      ).then(({ data }) =>
        data?.data && data.data.igdb_id === game.id ? data.data : null,
      )
    : null;
  const ownJourneys = (logResult.data ?? []).map(
    (entry: {
      id: string;
      played_on: string;
      ended_on: string | null;
      started_at: string | null;
      created_at: string;
      minutes: number | null;
      note: string | null;
      marks_start: boolean;
      marks_finish: boolean;
      contains_spoilers: boolean;
      visibility: Visibility;
      comments_scope: CommentScope;
      journey_id: string | null;
    }) => ({
      id: entry.id,
      start: entry.played_on,
      end: entry.ended_on,
      startedAt: entry.started_at,
      createdAt: entry.created_at,
      minutes: entry.minutes,
      note: entry.note,
      marksStart: entry.marks_start,
      marksFinish: entry.marks_finish,
      spoilers: entry.contains_spoilers,
      visibility: entry.visibility,
      commentsScope: entry.comments_scope,
      journeyId: entry.journey_id,
    }),
  );
  // Oldest first, the order the runs are listed and numbered in. Which one
  // the editor opens on is `defaultJourneyId`'s choice, not this order's.
  const ownJourneyOptions = (journeyResult.data ?? [])
    .toReversed()
    .map((journey) => ({
      id: journey.id,
      title: journey.title,
      publicId: journey.public_id,
      startedOn: journey.started_on ?? null,
      finishedOn: journey.finished_on ?? null,
      status: journey.status ?? null,
    }));
  const ownReviews = (reviewResult.data ?? []).map((review) => {
    const linkedJourney = Array.isArray(review.journeys)
      ? review.journeys[0]
      : review.journeys;
    return {
      publicId: review.public_id,
      title: review.title,
      rating: review.rating,
      ratingMode: review.rating_mode ?? "stars_5",
      recommended: review.recommended,
      createdAt: review.created_at,
      journeyTitle: linkedJourney?.title ?? null,
    };
  });
  const ownLogCount = ownJourneys.length;
  const savedById = new Map(
    (savedGames ?? []).map((saved) => [saved.igdb_id, saved]),
  );
  const state = savedById.get(game.id) ?? null;
  const similarGames =
    game.related.find((group) => group.kind === "similar")?.games ?? [];
  const tabbedRelated = game.related.filter(
    (group) => group.kind !== "similar",
  );
  const savedRelated = Object.fromEntries(
    relatedIds.map((id) => [id, savedById.get(id) ?? null]),
  );
  const releaseDate = game.releaseTimestamp
    ? calendarDateFromSeconds(game.releaseTimestamp, lang, "long")
    : tri(
        lang,
        "Data a confirmar",
        "Date to be confirmed",
        "Fecha por confirmar",
      );
  const duration = (seconds: number | null) => {
    if (!seconds) return "-";
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.round((seconds % 3600) / 60);
    return `${hours}h${minutes ? ` ${minutes}m` : ""}`;
  };
  const spawnd = await getSpawndGame({
    igdbId: game.id,
    steamAppId: game.steamAppId,
    lang,
  });
  const ageRatings = [...game.ageRatings].sort((a, b) => {
    const preferred =
      lang === "pt-BR"
        ? ["ClassInd", "Classificação Indicativa", "ESRB", "PEGI"]
        : lang === "es"
          ? ["PEGI", "ESRB", "ClassInd"]
          : ["ESRB", "PEGI", "ClassInd"];
    const rank = (name: string) => {
      const index = preferred.findIndex((item) =>
        name.toLowerCase().includes(item.toLowerCase()),
      );
      return index === -1 ? preferred.length : index;
    };
    return rank(a.organization) - rank(b.organization);
  });
  return (
    <main
      className="game-page"
      data-context-kind="game"
      data-context-title={game.name}
      data-context-href={`/${lang}/game/${game.slug}`}
    >
      {user && (
        <RecordView type="game" gameIgdbId={game.id} gameSlug={game.slug} />
      )}
      {/* VideoGame markup describes the catalog entity: title, cover, publisher
          and the aggregate score a search engine would otherwise have to infer. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd(structuredData)}
      />
      <section className="game-stage">
        {game.heroUrl && (
          <div className="game-hero">
            <Image src={game.heroUrl} alt="" fill priority sizes="1200px" />
            <div />
          </div>
        )}
        <div className={cn("game-stage-inner", gameGutterClass)}>
          <CoverSelector
            game={{
              id: game.id,
              slug: game.slug,
              name: game.name,
              coverUrl: game.coverUrl,
            }}
            covers={game.alternativeCovers}
            savedCover={state?.custom_cover_url ?? null}
            lang={lang}
            enabled={Boolean(user)}
          />
          <div className="game-page-content">
            <div className="game-title-meta">
              {game.searchFilters.developers.length > 0 && (
                <span className="game-title-companies">
                  {game.searchFilters.developers.map((item, index) => (
                    <span key={item.id}>
                      {index > 0 && ", "}
                      <Link
                        className="game-title-company-link"
                        href={
                          item.slug
                            ? `/${lang}/company/${item.slug}`
                            : `/${lang}/search?publishers=${item.id}&role=developer`
                        }
                      >
                        {item.name}
                      </Link>
                    </span>
                  ))}
                </span>
              )}
              <span>{game.releaseYear ?? "TBA"}</span>
            </div>
            {/* At the weight of the other titles (the workspace and profile
                heroes, PageHeader); its size and tracking are still the
                stage's (game-stage.css and the phone rules in motion.css). */}
            <h1 className="font-[660]">{game.name}</h1>
            {spawnd.available && (
              <GameTabTrigger className="game-spawnd-cta" tab="spawnd">
                <SpawndLogo compact />
                <span>
                  {tri(lang, "Jogar agora", "Play now", "Jugar ahora")}
                </span>
                <Play size={14} fill="currentColor" aria-hidden />
              </GameTabTrigger>
            )}
            {user && (
              <GameLogActions
                game={game}
                viewerId={user.id}
                platforms={game.platforms}
                lang={lang}
                logCount={ownLogCount}
                journeys={ownJourneys}
                journeyOptions={ownJourneyOptions}
                reviews={ownReviews}
                initialMode={
                  query.review === "1"
                    ? "review"
                    : query.screenshot === "1"
                      ? "screenshot"
                      : query.session === "1"
                        ? "diary"
                        : null
                }
                initialJourneyId={
                  typeof query.journey === "string" ? query.journey : null
                }
                initialDraft={initialDraft}
              />
            )}
          </div>
          <aside className="game-stage-rail">
            <GameActionPanel
              game={game}
              initial={state}
              lang={lang}
              enabled={Boolean(user)}
            />
            {/* Beside the status and the rating, because it answers the same
                kind of question: where does this game stand with me. */}
            <GameCopies
              initialError={copyResult.error != null}
              game={game}
              platforms={game.searchFilters.platforms}
              initial={copies}
              lang={lang}
              enabled={Boolean(user)}
            />
            <ShareButton
              className="game-share-action game-stage-share"
              title={`${game.name} · uloggd`}
              text={tri(
                lang,
                `Veja ${game.name} no uloggd`,
                `See ${game.name} on uloggd`,
                `Mira ${game.name} en uloggd`,
              )}
              label={t.share}
              copiedLabel={t.linkCopied}
              lang={lang}
            />
            <div className="game-score-line">
              <span>
                {tri(
                  lang,
                  "NOTA DA COMUNIDADE",
                  "COMMUNITY SCORE",
                  "NOTA DE LA COMUNIDAD",
                )}
              </span>
              <div>
                <Star size={17} fill="currentColor" />
                <strong>{communityRating?.rating ?? "-"}</strong>
                <small>/100</small>
              </div>
              <p>
                {communityRating
                  ? `${communityRating.count.toLocaleString(lang)} ${
                      communityRating.count === 1
                        ? tri(
                            lang,
                            "avaliação no uloggd",
                            "rating on uloggd",
                            "valoración en uloggd",
                          )
                        : tri(
                            lang,
                            "avaliações no uloggd",
                            "ratings on uloggd",
                            "valoraciones en uloggd",
                          )
                    }`
                  : tri(
                      lang,
                      "Ainda sem notas da comunidade",
                      "No community ratings yet",
                      "Aún sin notas de la comunidad",
                    )}
              </p>
              {/* What people here do with the game, beside what they think of
                  it. Both are uloggd's own; no outside score is shown. The
                  row is there for every game: without it the card was 42px
                  shorter (46px on a phone) for those with no count, and the
                  page's tabs moved by that much from where its loading
                  state, which cannot know the count, had drawn them. With no
                  count it shows "-", as the score above does: the counts are
                  rebuilt every few minutes and their read can fail, so a game
                  without one is not a game nobody here has (it said so to
                  the first person to shelve it, beside their own status). */}
              <div className="game-external-score">
                <span>uloggd</span>
                <strong>
                  {activity && activity.libraryCount > 0
                    ? activity.libraryCount.toLocaleString(lang)
                    : "-"}
                </strong>
                <small>
                  {/* One player is one "jogador"; "-" (no count) reads with
                      the plural, as a column heading would. */}
                  {activity?.libraryCount === 1
                    ? tri(lang, "jogador", "player", "jugador")
                    : tri(lang, "jogadores", "players", "jugadores")}
                  {activity && activity.completedCount > 0
                    ? ` · ${activity.completedCount.toLocaleString(lang)} ${
                        activity.completedCount === 1
                          ? tri(lang, "terminou", "finished", "terminó")
                          : tri(lang, "terminaram", "finished", "terminaron")
                      }`
                    : ""}
                </small>
              </div>
            </div>
          </aside>
        </div>
      </section>
      <GamePageTabs
        lang={lang}
        overview={
          <div className="game-body-layout">
            <div className="game-wide-content">
              <section className="game-summary game-surface">
                <header className={gamePanelRowClass}>
                  <h2 className={sectionTitleClass}>
                    {tri(
                      lang,
                      "Sobre o jogo",
                      "About the game",
                      "Sobre el juego",
                    )}
                  </h2>
                </header>
                <p>
                  {game.summary ||
                    tri(
                      lang,
                      "Mais informações em breve.",
                      "More information coming soon.",
                      "Más información próximamente.",
                    )}
                </p>
              </section>
              {/* The newest trailer and a few pictures, so the overview shows
                  what the game looks like; the tab holds the rest. */}
              <GameMediaPreview
                gallery={game.gallery}
                videos={game.videos}
                lang={lang}
              />
              <section className="game-details-panel game-surface">
                <header className={gamePanelRowClass}>
                  <h2 className={sectionTitleClass}>
                    {tri(lang, "Detalhes", "Details", "Detalles")}
                  </h2>
                </header>
                {/* Release, genres and platforms always have a row, with
                    "-" when the catalogue has nothing; the rest only appear
                    with something in them. Each row asks the list it draws:
                    Temas and Modos asked the names and drew the linked
                    entries, so a game with names but no entries got a label
                    with nothing beside it. */}
                <dl className="game-details">
                  <GameLineageRows
                    type={game.type}
                    parent={game.parent}
                    lang={lang}
                  />
                  <div>
                    <dt>
                      {tri(lang, "Lançamento", "Released", "Lanzamiento")}
                    </dt>
                    <dd>{releaseDate}</dd>
                  </div>
                  <div>
                    <dt>{t.genres}</dt>
                    <dd>
                      {game.searchFilters.genres.length
                        ? game.searchFilters.genres.map((item) => (
                            <span key={item.id}>
                              <Link href={`/${lang}/search?genres=${item.id}`}>
                                {item.name}
                              </Link>
                            </span>
                          ))
                        : "-"}
                    </dd>
                  </div>
                  <div>
                    <dt>
                      {tri(lang, "Plataformas", "Platforms", "Plataformas")}
                    </dt>
                    <dd>
                      {game.searchFilters.platforms.length
                        ? game.searchFilters.platforms.map((item) => (
                            <span key={item.id}>
                              <Link
                                href={`/${lang}/search?platforms=${item.id}`}
                              >
                                {item.name}
                              </Link>
                            </span>
                          ))
                        : "-"}
                    </dd>
                  </div>
                  {game.searchFilters.developers.length > 0 && (
                    <div>
                      <dt>
                        {tri(
                          lang,
                          "Desenvolvimento",
                          "Developed by",
                          "Desarrollo",
                        )}
                      </dt>
                      <dd>
                        {game.searchFilters.developers.map((item) => (
                          <Link
                            className="game-detail-filter-link"
                            href={
                              item.slug
                                ? `/${lang}/company/${item.slug}`
                                : `/${lang}/search?publishers=${item.id}&role=developer`
                            }
                            key={item.id}
                          >
                            {item.name}
                          </Link>
                        ))}
                      </dd>
                    </div>
                  )}
                  {game.searchFilters.publishers.length > 0 && (
                    <div>
                      <dt>
                        {tri(lang, "Publicação", "Published by", "Publicación")}
                      </dt>
                      <dd>
                        {/* With a slug the name goes to the company page;
                            without one there is nothing to show, so it falls
                            back to the catalogue filtered by that company. */}
                        {game.searchFilters.publishers.map((item) => (
                          <Link
                            className="game-detail-filter-link"
                            href={
                              item.slug
                                ? `/${lang}/company/${item.slug}`
                                : `/${lang}/search?publishers=${item.id}`
                            }
                            key={item.id}
                          >
                            {item.name}
                          </Link>
                        ))}
                      </dd>
                    </div>
                  )}
                  {game.searchFilters.themes.length > 0 && (
                    <div>
                      <dt>{tri(lang, "Temas", "Themes", "Temas")}</dt>
                      <dd>
                        {game.searchFilters.themes.map((item) => (
                          <span key={item.id}>
                            <Link href={`/${lang}/search?themes=${item.id}`}>
                              {item.name}
                            </Link>
                          </span>
                        ))}
                      </dd>
                    </div>
                  )}
                  {game.searchFilters.modes.length > 0 && (
                    <div>
                      <dt>{tri(lang, "Modos", "Modes", "Modos")}</dt>
                      <dd>
                        {game.searchFilters.modes.map((item) => (
                          <span key={item.id}>
                            <Link href={`/${lang}/search?modes=${item.id}`}>
                              {item.name}
                            </Link>
                          </span>
                        ))}
                      </dd>
                    </div>
                  )}
                  {game.searchFilters.engines.length > 0 && (
                    <div>
                      <dt>{tri(lang, "Engine", "Engine", "Motor")}</dt>
                      <dd>
                        {game.searchFilters.engines.map((item) => (
                          <span key={item.id}>
                            <Link
                              href={`/${lang}/search?engines=${encodeURIComponent(item.name)}`}
                            >
                              {item.name}
                            </Link>
                          </span>
                        ))}
                      </dd>
                    </div>
                  )}
                </dl>
              </section>
              {game.languages.length > 0 && (
                <section className="game-languages-panel game-surface">
                  <header className={gamePanelRowClass}>
                    <h2 className={sectionTitleClass}>
                      {tri(
                        lang,
                        "Idiomas suportados",
                        "Supported languages",
                        "Idiomas compatibles",
                      )}
                    </h2>
                  </header>
                  <GameLanguageTable languages={game.languages} lang={lang} />
                </section>
              )}
            </div>
            <aside className="game-context-rail">
              {ageRatings.length > 0 && (
                <section className="game-age-panel game-surface">
                  <header>
                    <ShieldCheck size={16} aria-hidden />
                    <div>
                      <span>
                        {tri(
                          lang,
                          "CLASSIFICAÇÃO",
                          "AGE RATING",
                          "CLASIFICACIÓN",
                        )}
                      </span>
                      <h2>
                        {tri(
                          lang,
                          "Faixa etária",
                          "Content rating",
                          "Clasificación por edad",
                        )}
                      </h2>
                    </div>
                  </header>
                  <div className="game-age-ratings">
                    {ageRatings.slice(0, 3).map((rating) => (
                      <div key={`${rating.organization}-${rating.rating}`}>
                        <span className="game-age-rating-mark">
                          {rating.imageUrl ? (
                            <Image
                              src={getMediaUrl(rating.imageUrl)}
                              alt={`${rating.organization}: ${rating.rating}`}
                              width={72}
                              height={72}
                            />
                          ) : (
                            <strong>{rating.rating}</strong>
                          )}
                        </span>
                        <span>
                          <strong>{rating.rating}</strong>
                          <small>
                            {rating.organization} · {rating.region}
                          </small>
                        </span>
                      </div>
                    ))}
                  </div>
                  <p>
                    {tri(
                      lang,
                      "Classificações informadas pela IGDB.",
                      "Ratings provided by IGDB.",
                      "Clasificaciones proporcionadas por IGDB.",
                    )}
                  </p>
                </section>
              )}
              <section className="game-time-panel game-surface">
                <header>
                  <Clock3 size={16} />
                  <div>
                    <span>{tri(lang, "DURAÇÃO", "PLAYTIME", "DURACIÓN")}</span>
                    <h2>
                      {tri(
                        lang,
                        "Tempo para zerar",
                        "Time to beat",
                        "Tiempo para completarlo",
                      )}
                    </h2>
                  </div>
                </header>
                <dl>
                  <div>
                    <dt>
                      <Gauge size={13} />
                      {tri(lang, "Campanha", "Main story", "Campaña")}
                    </dt>
                    <dd>{duration(game.timeToBeat?.hastily ?? null)}</dd>
                  </div>
                  <div>
                    <dt>
                      <Play size={13} />
                      {tri(lang, "Com extras", "With extras", "Con extras")}
                    </dt>
                    <dd>{duration(game.timeToBeat?.normally ?? null)}</dd>
                  </div>
                  <div>
                    <dt>
                      <Trophy size={13} />
                      100%
                    </dt>
                    <dd>{duration(game.timeToBeat?.completely ?? null)}</dd>
                  </div>
                </dl>
                {game.timeToBeat && game.timeToBeat.count > 0 ? (
                  <p>
                    {game.timeToBeat.count.toLocaleString(lang)}{" "}
                    {tri(
                      lang,
                      "registros no IGDB",
                      "IGDB submissions",
                      "registros en IGDB",
                    )}
                  </p>
                ) : (
                  <p>
                    {tri(
                      lang,
                      "Duração ainda não disponível na IGDB.",
                      "Playtime is not available on IGDB yet.",
                      "La duración todavía no está disponible en IGDB.",
                    )}
                  </p>
                )}
              </section>
              {similarGames.length > 0 && (
                <section className="game-similar-rail game-surface">
                  <header>
                    <h2>
                      {tri(
                        lang,
                        "Jogos similares",
                        "Similar games",
                        "Juegos similares",
                      )}
                    </h2>
                  </header>
                  <div>
                    {similarGames.slice(0, 5).map((similar) => (
                      <div
                        key={similar.id}
                        className="game-similar-row"
                        data-context-kind="game"
                        data-context-title={similar.name}
                        data-context-href={`/${lang}/game/${similar.slug}`}
                      >
                        <Link
                          className="game-similar-cover"
                          href={`/${lang}/game/${similar.slug}`}
                          aria-label={similar.name}
                        >
                          <Image
                            src={resolveGameCover(
                              similar.coverUrl,
                              savedById.get(similar.id)?.custom_cover_url,
                            )}
                            alt=""
                            fill
                            sizes="42px"
                          />
                        </Link>
                        <span>
                          <strong>
                            <Link
                              className="game-similar-title"
                              href={`/${lang}/game/${similar.slug}`}
                            >
                              {similar.name}
                            </Link>
                          </strong>
                          <small>
                            <GameMetaLine game={similar} lang={lang} />
                          </small>
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </aside>
          </div>
        }
        media={
          game.gallery.length > 0 || game.videos.length > 0 ? (
            <div className="game-tab-stack">
              <GameMediaGallery
                gallery={game.gallery}
                videos={game.videos}
                lang={lang}
              />
            </div>
          ) : undefined
        }
        updates={
          game.events.length > 0 || game.websites.length > 0 ? (
            <GameExtendedContent
              game={game}
              groups={[]}
              saved={{}}
              lang={lang}
              enabled={Boolean(user)}
              sections={["updates", "links"]}
              showRelated={false}
            />
          ) : undefined
        }
        related={
          tabbedRelated.length > 0 || game.series ? (
            <>
              {/* Its own boundary: the series is a second catalogue read, and
                  the tab it lives in should not wait on it to draw. */}
              {game.series && (
                <Suspense
                  fallback={
                    <SeriesProgressSkeleton
                      name={game.series.name}
                      signedIn={Boolean(user)}
                      lang={lang}
                    />
                  }
                >
                  <SeriesProgress
                    game={game}
                    lang={lang}
                    signedIn={Boolean(user)}
                  />
                </Suspense>
              )}
              {tabbedRelated.length > 0 && (
                <GameExtendedContent
                  game={game}
                  groups={tabbedRelated}
                  saved={savedRelated}
                  lang={lang}
                  enabled={Boolean(user)}
                  sections={[]}
                />
              )}
            </>
          ) : undefined
        }
        spawnd={
          <SpawndGamePanel
            lang={lang}
            gameName={game.name}
            available={spawnd.available}
            status={spawnd.status}
            gameUrl={spawnd.gameUrl}
            embedUrl={spawnd.embedUrl}
            catalogUrl={spawnd.catalogUrl}
            game={spawnd.game}
          />
        }
        community={
          <section className="game-community-section game-surface">
            <div className={gamePanelRowClass}>
              <h2 className={sectionTitleClass}>{t.community}</h2>
            </div>
            {/* Cards in the shape the stream lands in (cover, then the author,
                the verb and a line of meta), two to a row where the stream
                puts two, so the section keeps its shape when it arrives. */}
            <Suspense
              fallback={
                <div
                  className="grid gap-4 lg:grid-cols-2"
                  role="status"
                  aria-busy="true"
                  aria-label={t.loading}
                >
                  {Array.from({ length: 4 }, (_, index) => (
                    <div
                      key={index}
                      className="grid grid-cols-[72px_minmax(0,1fr)] gap-4 rounded-12 border border-edge bg-panel p-4.5"
                    >
                      <span className="skeleton-block aspect-3/4 w-18" />
                      <div className="grid content-start gap-3">
                        <span className="skeleton-block h-3 w-2/5" />
                        <span className="skeleton-block h-3.5 w-3/5" />
                        <span className="skeleton-block h-3 w-4/5" />
                      </div>
                    </div>
                  ))}
                </div>
              }
            >
              <GameCommunityStream
                gameId={game.id}
                lang={lang}
                viewerId={user?.id}
              />
            </Suspense>
          </section>
        }
      />
    </main>
  );
}
