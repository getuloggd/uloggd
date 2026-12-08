import { Suspense } from "react";
import { getLibraryCards } from "@/features/library/server/library-state";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowRight, Compass } from "lucide-react";
import { QuickGameCard } from "@/features/library/components/quick-game-card";
import {
  GameMetaLine,
  ReleaseDate,
} from "@/features/games/components/game-meta-line";
import {
  sectionRowClass,
  sectionTitleClass,
} from "@/components/shared/page-sections";
import { ShelfCarousel } from "@/components/shared/shelf-carousel";
import {
  homeIntroActionsClass,
  homeIntroPrimaryClass,
  homeIntroSecondaryClass,
  homeSectionLeadClass,
} from "@/features/home/components/home-ui";
import {
  ViewerShelves,
  ViewerDiscoveryShelves,
} from "@/features/home/components/viewer-shelves";
import { CommunityFeed } from "@/features/home/components/community-feed";
import { CommunityHighlights } from "@/features/home/components/community-highlights";
import { CommunityAwards } from "@/features/home/components/community-awards";
import { HomeWelcome } from "@/features/home/components/home-welcome";
import { HomeGameShelf } from "@/features/home/components/home-game-shelf";
import { ShelfSkeleton } from "@/features/home/components/shelf-skeleton";
import { HomeSpotlight } from "@/features/home/components/home-spotlight";
import { chooseSpotlight } from "@/features/home/home-spotlight";
import { ViewerEmptyLibrary } from "@/features/home/components/viewer-library-summary";
import { ViewerRecapCallout } from "@/features/home/components/viewer-recap-callout";
import { getCommunityGameRatings } from "@/features/games/server/community-ratings";
import { getCommunityGameStats } from "@/features/games/server/community-stats";
import {
  getDiscoveryGames,
  getPopularGames,
  type Game,
} from "@/integrations/igdb/igdb";
import {
  getRecentReleases,
  getTrendingGames,
} from "@/features/home/server/home-catalogue";
import { siteCardPath, socialMetadata } from "@/server/seo/seo";
import { getAuthUser } from "@/server/auth/session";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { getDictionary, hasLocale } from "@/shared/i18n/dictionaries";
import { cn } from "@/shared/utils/utils";

export async function generateMetadata({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const dictionary = await getDictionary(lang);
  const title = tri(
    lang,
    "Diário e comunidade de jogos",
    "Game journal and community",
    "Diario y comunidad de juegos",
  );
  return {
    title: { absolute: `${title} · uloggd` },
    description: dictionary.home.subtitle,
    ...socialMetadata({
      lang,
      path: "/",
      title,
      description: dictionary.home.subtitle,
      // The site's card, at the address of the design it is drawn in.
      image: siteCardPath(lang),
      largeImage: true,
    }),
  };
}

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <HomeContent lang={lang} />;
}

async function HomeContent({ lang }: { lang: UiLang }) {
  const t = uiText(lang);
  // The frame waits on the dictionary and on who is asking, and on nothing
  // else. Everything under it either fetches itself from the browser or streams
  // in behind a Suspense boundary, so the page is on screen and legible while
  // its slowest read is still running.
  const [d, user] = await Promise.all([getDictionary(lang), getAuthUser()]);

  // Started here and awaited in two places below. One read, two shelves, and
  // this function does not wait for either.
  const catalogue = loadCatalogue(lang, d, user?.id ?? null);

  // `/library` with no username is the shortcut that forwards to the viewer's
  // own, so this no longer waits on a read to know where it points.
  const libraryHref = `/${lang}/library`;

  return (
    <div className="home-shell home-community-shell">
      <main className="feed home-community-main">
        <header className="home-community-intro">
          <div>
            {/* The page still names itself, for anything that reads the page
                rather than looks at it. On screen the name was the largest
                thing in the band and said the least: somebody on the home
                page knows they are on the home page, and it was standing in
                front of the picture. */}
            <h1 className="sr-only">{t.community}</h1>
            {/* The band used to end here, with a sentence describing the site
                to somebody already inside it. The sentence is now what shows
                while the catalogue is still being read, and what shows when it
                cannot be reached at all. */}
            <Suspense fallback={<HomeTagline lang={lang} />}>
              <SpotlightBand lang={lang} catalogue={catalogue} />
            </Suspense>
          </div>
          <div className={homeIntroActionsClass}>
            <Link
              href={`/${lang}/search`}
              className={homeIntroPrimaryClass}
              data-ui
            >
              <Compass size={16} aria-hidden />
              {tri(lang, "Encontrar um jogo", "Find a game", "Buscar un juego")}
            </Link>
            {/* What the right-hand column used to say, where the eye already
                is. The column is gone so the community gets the width: its
                trending list repeated the "most logged" shelf further down,
                and its library pitch is this link. */}
            {user ? (
              <Link
                href={libraryHref}
                className={homeIntroSecondaryClass}
                data-ui
              >
                {tri(lang, "Minha biblioteca", "My library", "Mi biblioteca")}
                <ArrowRight size={15} aria-hidden />
              </Link>
            ) : (
              <Link
                href={`/${lang}/login?next=/${lang}`}
                className={homeIntroSecondaryClass}
                data-ui
              >
                {d.actions.buildLibrary}
                <ArrowRight size={15} aria-hidden />
              </Link>
            )}
          </div>
        </header>

        {/* December and January only, and only for a year with something
            in it: the viewer's recap, which nothing on the site led to. */}
        <ViewerRecapCallout lang={lang} viewerId={user?.id ?? null} />

        <CommunityHighlights lang={lang} />

        {/* Exactly where the shelves that need a library would be, so the
            answer sits in the hole rather than somewhere else on the page. */}
        <ViewerEmptyLibrary lang={lang} viewerId={user?.id ?? null} />

        {/* Before the community shelves on purpose. Nineteen people keep a
            library here and half of them follow nobody, so what is already in
            somebody's own library is the likeliest thing on this page to be
            worth their time. */}
        {/* Play next, friends playing and the taste neighbours, all asked
            for from the browser. None of it is indexable and none of it is the
            same for two visitors, so holding the document open for it only made
            the page slower for everybody. Each one holds its own place. */}
        <ViewerShelves lang={lang} viewerId={user?.id ?? null} />

        {/* The community feed, asked for from the browser. Every review,
            log and screenshot in it has its own page, and those are the pages
            search engines index; a rolling list of the newest few is not
            something anybody reaches from a search result, so it does not need
            to be in the document. */}
        <CommunityFeed lang={lang} viewerId={user?.id ?? null} />

        {/* Under the feed, past the route's placeholder, so neither moves
            what the placeholder drew. The awards fetch themselves as the
            highlights do; the welcome is only for somebody signed out, who
            has no shelves of their own in its place. */}
        <CommunityAwards lang={lang} />
        {!user && <HomeWelcome lang={lang} />}

        {/* Public catalogue, the same for everybody, so it stays in the
            document where a crawler can read it. Behind Suspense it no longer
            holds the rest of the page hostage while IGDB answers. */}
        <Suspense
          fallback={
            <section className="discoveries-section home-discoveries-section">
              <DiscoveriesHeading d={d} />
              <ShelfSkeleton layout="covers" count={8} />
            </section>
          }
        >
          <DiscoveryLanes lang={lang} d={d} catalogue={catalogue} />
        </Suspense>

        <ViewerDiscoveryShelves
          lang={lang}
          viewerId={user?.id ?? null}
          labels={{
            recentlyViewed: tri(
              lang,
              "Vistos recentemente",
              "Recently viewed",
              "Vistos recientemente",
            ),
            recentlyViewedDescription: "",
            forYou: tri(lang, "Pra você", "For you", "Para ti"),
            forYouDescription: "",
          }}
        />

        <Suspense
          fallback={
            <section className="library-section home-catalog-shelf">
              <div className={sectionRowClass}>
                <div className="min-w-0">
                  <h2 className={sectionTitleClass}>{d.home.mostLogged}</h2>
                  <p className={homeSectionLeadClass}>
                    {d.home.mostLoggedDescription}
                  </p>
                </div>
              </div>
              {/* The carousel's 20px and its track's 6px (HomeGameShelf). */}
              <ShelfSkeleton layout="covers" count={5} className="mt-6.5" />
            </section>
          }
        >
          <PopularShelf lang={lang} d={d} catalogue={catalogue} />
        </Suspense>
      </main>
    </div>
  );
}

/**
 * Everything the public shelves need, read once.
 *
 * The chain is unavoidable: the catalogue comes from IGDB, the ids come from the
 * catalogue, and the viewer's own state for those ids comes from us. What is
 * avoidable is making the page wait for it, which is why this is started without
 * being awaited and handed to the two shelves that consume it.
 */
async function loadCatalogue(
  lang: UiLang,
  d: Awaited<ReturnType<typeof getDictionary>>,
  viewerId: string | null,
) {
  const [games, discoveries, trending, recent] = await Promise.all([
    getPopularGames(),
    getDiscoveryGames(),
    getTrendingGames(),
    getRecentReleases(),
  ]);
  const popularGames = games.slice(0, 10);

  const taken = new Set<number>();
  const takeDiscoveryGames = (source: Game[], limit: number) => {
    const result: Game[] = [];
    for (const game of source) {
      if (taken.has(game.id)) continue;
      taken.add(game.id);
      result.push(game);
      if (result.length === limit) break;
    }
    return result;
  };
  const laneGames = {
    anticipated: takeDiscoveryGames(discoveries.anticipated, 8),
    upcoming: takeDiscoveryGames(discoveries.upcoming, 8),
    hiddenGems: takeDiscoveryGames(discoveries.hiddenGems, 8),
  };
  // The two lanes of what is happening now leave out what the "most logged"
  // shelf at the end already shows: a trending list that repeated it is why
  // the band lost its old right-hand column. While the community is small
  // they can come back with two or three games, which reads as a mistake
  // rather than a shelf, so a lane with fewer than four is left out.
  for (const game of popularGames) taken.add(game.id);
  const currentLane = (source: Game[]) => {
    const lane = source.filter((game) => !taken.has(game.id)).slice(0, 8);
    if (lane.length < 4) return [];
    for (const game of lane) taken.add(game.id);
    return lane;
  };
  const trendingGames = currentLane(trending);
  const recentGames = currentLane(recent);

  const visibleGameIds = [
    ...new Set([
      ...popularGames.map((game) => game.id),
      ...[...Object.values(laneGames), trendingGames, recentGames].flatMap(
        (lane) => lane.map((game) => game.id),
      ),
    ]),
  ];
  const [snapshot, ratings, stats] = await Promise.all([
    viewerId
      ? getLibraryCards(visibleGameIds).then((result) => result.data)
      : Promise.resolve([]),
    getCommunityGameRatings(visibleGameIds),
    getCommunityGameStats(visibleGameIds),
  ]);
  // uloggd's own numbers per game, the rating with the wishlist count beside
  // it. Nothing on the home page quotes IGDB any more.
  const communityRatings = new Map(
    visibleGameIds.flatMap((id) => {
      const rating = ratings.get(id);
      const wishlist = stats.get(id)?.wishlistCount ?? 0;
      if (!rating && !wishlist) return [];
      return [
        [
          id,
          {
            rating: rating?.rating ?? 0,
            count: rating?.count ?? 0,
            weighted: rating?.weighted ?? 0,
            wishlist,
          },
        ] as const,
      ];
    }),
  );
  const savedById = new Map(snapshot.map((item) => [item.igdb_id, item]));

  // Each lane's line says why the game is on it (the wishlists, the date)
  // in place of the year and the studio; the hidden gems keep those. Its year
  // is still a link to that year's games, as on every other card
  // (`ReleaseDate`, `GameMetaLine`, 2026-10-23).
  const releaseDate = (game: Game) =>
    game.releaseTimestamp ? (
      <ReleaseDate seconds={game.releaseTimestamp} lang={lang} />
    ) : (
      d.home.releaseDatePending
    );
  const discoveryLanes = [
    {
      key: "trending",
      title: tri(
        lang,
        "Em alta esta semana",
        "Trending this week",
        "En tendencia esta semana",
      ),
      description: tri(
        lang,
        "O que mais gente tem jogado e registrado aqui nos últimos dias.",
        "What more people have been playing and logging here over the last few days.",
        "Lo que más gente ha jugado y registrado aquí en los últimos días.",
      ),
      games: trendingGames,
      meta: (game: Game) =>
        game.releaseYear ? (
          <GameMetaLine game={game} lang={lang} oneLine />
        ) : (
          d.home.releaseDatePending
        ),
    },
    {
      key: "recent",
      title: tri(
        lang,
        "Lançados recentemente",
        "Recently released",
        "Lanzados recientemente",
      ),
      description: tri(
        lang,
        "Saíram nos últimos dois meses, os mais jogados aqui primeiro.",
        "Out in the last two months, the most played here first.",
        "Salieron en los últimos dos meses, los más jugados aquí primero.",
      ),
      games: recentGames,
      meta: releaseDate,
    },
    {
      key: "anticipated",
      title: d.home.mostAnticipated,
      description: d.home.mostAnticipatedDescription,
      games: laneGames.anticipated,
      meta: (game: Game) => {
        const wishlist = communityRatings.get(game.id)?.wishlist ?? 0;
        return wishlist
          ? `${wishlist.toLocaleString(lang)} ${tri(lang, "na lista de desejos", "wishlisting", "en lista de deseos")}`
          : releaseDate(game);
      },
    },
    {
      key: "upcoming",
      title: d.home.comingSoon,
      description: d.home.comingSoonDescription,
      games: laneGames.upcoming,
      meta: releaseDate,
    },
    {
      key: "hidden-gems",
      title: d.home.hiddenGems,
      description: d.home.hiddenGemsDescription,
      games: laneGames.hiddenGems,
      // The year and the studio, as every other card says them: the
      // community's score left the cards (owner, 2026-10-23).
      meta: (game: Game) =>
        game.releaseYear ? (
          <GameMetaLine game={game} lang={lang} oneLine />
        ) : (
          d.home.releaseDatePending
        ),
    },
  ].filter((lane) => lane.games.length > 0);

  return {
    popularGames,
    spotlightCandidates: {
      upcoming: laneGames.upcoming,
      anticipated: laneGames.anticipated,
      popular: popularGames,
    },
    discoveryLanes,
    savedById,
    communityRatings,
    signedIn: Boolean(viewerId),
  };
}

function HomeTagline({ lang }: { lang: UiLang }) {
  return (
    <p>
      {tri(
        lang,
        "Veja o que seus amigos estão jogando, leia avaliações recentes e continue seu próprio diário.",
        "See what friends are playing, read recent reviews, and keep your own journal moving.",
        "Mira qué juegan tus amigos, lee reseñas recientes y continúa tu propio diario.",
      )}
    </p>
  );
}

async function SpotlightBand({
  lang,
  catalogue,
}: {
  lang: UiLang;
  catalogue: Catalogue;
}) {
  await connection();
  const { spotlightCandidates, communityRatings } = await catalogue;
  const spotlight = chooseSpotlight(
    lang,
    spotlightCandidates,
    communityRatings,
  );
  if (!spotlight) return <HomeTagline lang={lang} />;
  return <HomeSpotlight spotlight={spotlight} lang={lang} />;
}

type Catalogue = ReturnType<typeof loadCatalogue>;

/** The discoveries' title, over the lanes and over their placeholder. */
function DiscoveriesHeading({
  d,
  id,
}: {
  d: Awaited<ReturnType<typeof getDictionary>>;
  id?: string;
}) {
  return (
    <div className={cn(sectionRowClass, "mb-6")}>
      <div className="min-w-0">
        <h2 id={id} className={sectionTitleClass}>
          {d.home.discoveries}
        </h2>
        <p className={homeSectionLeadClass}>{d.home.discoveriesDescription}</p>
      </div>
    </div>
  );
}

async function DiscoveryLanes({
  lang,
  d,
  catalogue,
}: {
  lang: UiLang;
  d: Awaited<ReturnType<typeof getDictionary>>;
  catalogue: Catalogue;
}) {
  const { discoveryLanes, savedById, signedIn } = await catalogue;
  if (!discoveryLanes.length) return null;
  return (
    <section
      className="discoveries-section home-discoveries-section"
      aria-labelledby="home-discoveries-title"
    >
      <DiscoveriesHeading d={d} id="home-discoveries-title" />
      <div className="discovery-lanes">
        {discoveryLanes.map((lane) => (
          <section className="discovery-lane" key={lane.key}>
            <header>
              <div>
                <h3>{lane.title}</h3>
                <p>{lane.description}</p>
              </div>
            </header>
            <ShelfCarousel
              label={lane.title}
              lang={lang}
              className="discovery-games"
              autoPlay
            >
              {lane.games.map((game) => (
                <QuickGameCard
                  key={game.id}
                  game={game}
                  initial={savedById.get(game.id) ?? null}
                  lang={lang}
                  enabled={signedIn}
                  meta={lane.meta(game)}
                />
              ))}
            </ShelfCarousel>
          </section>
        ))}
      </div>
    </section>
  );
}

async function PopularShelf({
  lang,
  d,
  catalogue,
}: {
  lang: UiLang;
  d: Awaited<ReturnType<typeof getDictionary>>;
  catalogue: Catalogue;
}) {
  const { popularGames, savedById, signedIn } = await catalogue;
  return (
    <HomeGameShelf
      title={d.home.mostLogged}
      description={d.home.mostLoggedDescription}
      games={popularGames}
      savedById={savedById}
      lang={lang}
      enabled={signedIn}
      ranked
    />
  );
}
