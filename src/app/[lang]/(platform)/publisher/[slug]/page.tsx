import { getLibraryCards } from "@/features/library/server/library-state";
import { calendarDateFromSeconds } from "@/shared/utils/dates";
import { getCommunityGameRatings } from "@/features/games/server/community-ratings";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  Building2,
  CalendarDays,
  ExternalLink,
  Gamepad2,
  Globe2,
  Layers3,
  Library,
  MonitorPlay,
  Search,
  Star,
} from "lucide-react";
import { QuickGameCard } from "@/features/library/components/quick-game-card";
import { ReleaseDate } from "@/features/games/components/game-meta-line";
import { RelativeTime } from "@/components/shared/relative-time";
import { countryFromIgdb, flagEmoji } from "@/shared/constants/countries";
import { withEmoji } from "@/shared/text/emoji";
import {
  getCompanyBySlug,
  getCompanyEvents,
  getCompanyCatalogue,
  getCompanyTrailers,
  getCompanyUpcoming,
  type CompanyProfile,
  type Game,
} from "@/integrations/igdb/igdb";
import { jsonLd, socialMetadata, SITE_URL } from "@/server/seo/seo";
import { getAuthUser } from "@/server/auth/session";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { hasLocale } from "@/shared/i18n/dictionaries";
import {
  PublisherCardSkeleton,
  PublisherSectionSkeleton,
} from "@/features/catalog/components/publisher-skeleton";
import {
  PublisherSectionHeading,
  publisherSeeAllClass,
} from "@/features/catalog/components/publisher-section-heading";
import {
  CompanyRhythm,
  rhythmTitle,
} from "@/features/catalog/components/company-rhythm";
import { CompanyBreakdown } from "@/features/catalog/components/company-breakdown";
import {
  releaseChart,
  releaseNoun,
  releases,
} from "@/features/catalog/company-timeline";
import {
  companyEventClass,
  companyEventsClass,
  companyIdentityClass,
  companyLayoutClass,
  companyLeadClass,
  companyLogoClass,
  companyMainClass,
  companyMetaClass,
  companyMetaItemClass,
  companyRailCardClass,
  companyRailClass,
  companyRailTitleClass,
  companyShelfClass,
  companyStatClass,
  companyStatLabelClass,
  companyTrailerFrameClass,
  companyTrailersClass,
  companyUpcomingCardClass,
  companyUpcomingClass,
} from "@/features/catalog/company-page-classes";
import { EmptyState } from "@/components/shared/empty-state";
import {
  heroAsideClass,
  heroContentClass,
  heroFrameClass,
  heroStatClass,
  heroStatLabelClass,
  heroStatsClass,
  heroStatValueClass,
  heroTitleClass,
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { buttonClass } from "@/components/ui/button";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { statusPillClass } from "@/components/ui/status-pill";
import { cn } from "@/shared/utils/utils";

type Props = PageProps<"/[lang]/company/[slug]">;

/** A count that opens the search for those games. */
const statLinkClass =
  "rounded-4 text-inherit no-underline transition-colors duration-(--motion-quick) hover:text-brand-bright focus-visible:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

/** A link inside a card, its words the target. */
const textLinkClass =
  "rounded-4 text-fg no-underline transition-colors duration-(--motion-quick) hover:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

function websiteLabel(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) return {};
  const company = await getCompanyBySlug(slug);
  if (!company) return {};
  const description =
    company.description.slice(0, 160) ||
    tri(
      lang,
      `Jogos publicados e desenvolvidos por ${company.name}.`,
      `Games published and developed by ${company.name}.`,
      `Juegos publicados y desarrollados por ${company.name}.`,
    );
  return {
    title: company.name,
    description,
    ...socialMetadata({
      lang,
      path: `/company/${company.slug}`,
      title: company.name,
      description,
      type: "profile",
      // The card at company/[slug]/opengraph-image.tsx answers: the logo on
      // its white plate, where the raw logo was drawn for a white page and
      // vanished on a dark chat.
      image: null,
    }),
  };
}

// Both shelves are in one order (`companyShelf`), so both say it: the
// developer's said nothing, and a company with only that shelf left the
// order unexplained.
const shelfLead = (lang: UiLang) =>
  tri(
    lang,
    "Mais registrados primeiro",
    "Most logged first",
    "Más registrados primero",
  );
const upcomingTitle = (lang: UiLang) =>
  tri(lang, "Em breve", "Coming soon", "Próximamente");
const trailersTitle = (lang: UiLang) =>
  tri(lang, "Trailers", "Trailers", "Tráilers");
const trailersLead = (lang: UiLang) =>
  tri(
    lang,
    "Lançamentos mais recentes com vídeo",
    "Most recent releases with video",
    "Lanzamientos más recientes con video",
  );
const eventsTitle = (lang: UiLang) => tri(lang, "Eventos", "Events", "Eventos");
// Said plainly: IGDB has no company field on events, so this is "events
// that featured their games", not a hosting credit.
const eventsLead = (lang: UiLang) =>
  tri(
    lang,
    "Onde os jogos da empresa apareceram",
    "Where the company's games showed up",
    "Donde aparecieron los juegos de la empresa",
  );

/**
 * A large company needs several IGDB pages to count every dated release, so
 * the chart streams in after the shell instead of delaying the whole page.
 * It used to be a strip of bars with one sentence over it, which said the
 * company existed and nothing else; the same sweep that counts the years
 * carries how long they have been at it, the year they shipped most and the
 * decade they were busiest (`releaseChart`).
 */
async function CatalogueRhythm({
  companyId,
  lang,
}: {
  companyId: number;
  lang: UiLang;
}) {
  const { timeline, counted } = await getCompanyCatalogue(companyId);
  const chart = releaseChart(timeline);
  if (!chart) return null;
  return (
    <CompanyRhythm
      chart={chart}
      counted={counted}
      companyId={companyId}
      lang={lang}
    />
  );
}

/**
 * What the catalogue is made of, from the same sweep that draws the chart.
 *
 * Over every dated release rather than over the dozen games the shelves show,
 * which is the difference between what a company makes and what happens to be
 * popular this week.
 */
async function CatalogueMix({
  companyId,
  lang,
}: {
  companyId: number;
  lang: UiLang;
}) {
  const { genres, platforms, counted } = await getCompanyCatalogue(companyId);
  if (!genres.length && !platforms.length) return null;
  // Each row names a slice of this company's catalogue, so it opens that
  // slice. The search counts a little differently, since it asks for games
  // with a cover and drops editions, which is why the number stays here as
  // what the sweep saw rather than travelling with the link.
  const slice = (filter: "genres" | "platforms", id: number) =>
    `/${lang}/search?publishers=${companyId}&${filter}=${id}`;
  // A release can have several genres and ship on several platforms, so the
  // counts add up to more than the releases, and there is no "Outros" row:
  // the rest cannot be counted without counting a game twice.
  const noun = (count: number) => releaseNoun(count, lang);
  return (
    <>
      <CompanyBreakdown
        id="company-genres"
        icon={Layers3}
        title={tri(lang, "O que fazem", "What they make", "Qué hacen")}
        note={tri(
          lang,
          `Gêneros em ${releases(counted, lang)}`,
          `Genres across ${releases(counted, lang)}`,
          `Géneros en ${releases(counted, lang)}`,
        )}
        rows={genres.slice(0, 6).map((genre) => ({
          ...genre,
          href: slice("genres", genre.id),
        }))}
        noun={noun}
        lang={lang}
      />
      <CompanyBreakdown
        id="company-platforms"
        icon={MonitorPlay}
        title={tri(lang, "Onde saem", "Where they ship", "Dónde salen")}
        note={tri(
          lang,
          `Plataformas em ${releases(counted, lang)}`,
          `Platforms across ${releases(counted, lang)}`,
          `Plataformas en ${releases(counted, lang)}`,
        )}
        rows={platforms.slice(0, 10).map((platform) => ({
          ...platform,
          href: slice("platforms", platform.id),
        }))}
        noun={noun}
        lang={lang}
      />
    </>
  );
}

/**
 * What this company's games look like from inside uloggd, rather than from
 * IGDB: the ratings people here gave them.
 *
 * Only the games on the shelves, because those are the ids the page already
 * has, and the card says so rather than implying it read the whole catalogue.
 */
async function CommunitySignal({
  games,
  lang,
}: {
  games: Game[];
  lang: UiLang;
}) {
  if (!games.length) return null;
  const ratings = await getCommunityGameRatings(games.map((game) => game.id));
  const rated = games
    .map((game) => ({ game, rating: ratings.get(game.id) }))
    .filter(
      (
        entry,
      ): entry is {
        game: Game;
        rating: { rating: number; count: number; weighted: number };
      } => Boolean(entry.rating && entry.rating.count > 0),
    );
  const votes = rated.reduce((sum, entry) => sum + entry.rating.count, 0);
  const average = rated.length
    ? rated.reduce(
        (sum, entry) => sum + entry.rating.rating * entry.rating.count,
        0,
      ) / Math.max(1, votes)
    : 0;
  // Ranked by the weighted score, shown with the real one. Picking the best
  // by plain average hands the title to whichever game one person loved.
  const best = rated.reduce(
    (top, entry) =>
      !top || entry.rating.weighted > top.rating.weighted ? entry : top,
    null as (typeof rated)[number] | null,
  );

  return (
    <section
      className={companyRailCardClass}
      aria-labelledby="company-community"
      data-company-community
    >
      <h2 id="company-community" className={companyRailTitleClass}>
        <Star size={15} aria-hidden />
        {tri(lang, "No uloggd", "On uloggd", "En uloggd")}
      </h2>
      {rated.length === 0 ? (
        <p className="m-0 mt-2 text-12 leading-normal text-pretty text-muted">
          {tri(
            lang,
            "Ninguém aqui avaliou estes jogos ainda. Seja o primeiro.",
            "Nobody here has rated these games yet. Be the first.",
            "Nadie aquí ha valorado estos juegos todavía. Sé el primero.",
          )}
        </p>
      ) : (
        <>
          <p className="m-0 mt-2.5 flex min-w-0 items-baseline gap-2.5">
            <strong className="text-28 leading-8 font-[660] tracking-[-0.03em] text-fg tabular-nums">
              {Math.round(average)}
            </strong>
            {/* Out of a hundred, the scale every rating on the site is stored
                and shown in, whatever the mode it was given in. */}
            <span className="min-w-0 text-11 leading-snug text-pretty text-muted">
              {tri(
                lang,
                `de 100 · ${votes.toLocaleString(lang)} ${votes === 1 ? "nota" : "notas"} em ${rated.length} ${rated.length === 1 ? "jogo" : "jogos"}`,
                `out of 100 · ${votes.toLocaleString(lang)} ${votes === 1 ? "rating" : "ratings"} across ${rated.length} ${rated.length === 1 ? "game" : "games"}`,
                `de 100 · ${votes.toLocaleString(lang)} ${votes === 1 ? "nota" : "notas"} en ${rated.length} ${rated.length === 1 ? "juego" : "juegos"}`,
              )}
            </span>
          </p>
          {best && (
            <Link
              className="mt-3 grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-2.5 rounded-10 border border-edge bg-raised p-2 no-underline transition-colors duration-(--motion-quick) hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
              href={`/${lang}/game/${best.game.slug}`}
              data-ui
            >
              <Image
                src={best.game.coverUrl}
                alt=""
                width={40}
                height={53}
                unoptimized
                className="aspect-3/4 h-auto w-10 rounded-6 bg-inset object-cover"
              />
              <span className="grid min-w-0 gap-0.5">
                <span className="text-11 text-muted">
                  {tri(
                    lang,
                    "Mais bem avaliado",
                    "Best rated",
                    "Mejor valorado",
                  )}
                </span>
                {/* Two lines rather than cut: "The Legend of Zelda: Tears
                    of t..." was the whole of the rail's best-rated game. */}
                <strong className="line-clamp-2 text-13 leading-tight font-semibold wrap-break-word text-fg">
                  {best.game.name}
                </strong>
                <span className="inline-flex items-center gap-1 text-12 font-[650] text-gold tabular-nums">
                  {Math.round(best.rating.rating)}
                  <Star size={11} aria-hidden fill="currentColor" />
                </span>
              </span>
            </Link>
          )}
        </>
      )}
    </section>
  );
}

function GameShelf({
  id,
  title,
  description,
  games,
  total,
  href,
  lang,
  saved,
  signedIn,
}: {
  id: string;
  title: string;
  /** Only when there is something to say the heading does not already say. */
  description?: string;
  games: Game[];
  total: number;
  href: string;
  lang: UiLang;
  saved: Map<number, Parameters<typeof QuickGameCard>[0]["initial"]>;
  signedIn: boolean;
}) {
  if (!games.length) return null;
  return (
    <section aria-labelledby={id} data-company-shelf={id}>
      <PublisherSectionHeading id={id} title={title} lead={description}>
        {/* Wherever there is more than the row shows: the catalogue holds
            more than the shelf, or the row is narrower than the shelf (one
            row of covers from 480px, three of them at the narrowest). */}
        {(total > games.length || games.length > 3) && (
          <Link className={publisherSeeAllClass} href={href} data-ui>
            {tri(
              lang,
              `Ver todos (${total.toLocaleString(lang)})`,
              `See all (${total.toLocaleString(lang)})`,
              `Ver todos (${total.toLocaleString(lang)})`,
            )}
          </Link>
        )}
      </PublisherSectionHeading>
      {/* The profile's shelf: a sliding strip of covers sized by the column
          on a phone, one row of the profile's 132px covers wider
          (`companyShelfClass`). */}
      <div className={companyShelfClass}>
        {games.map((game) => (
          <QuickGameCard
            key={game.id}
            game={game}
            initial={saved.get(game.id) ?? null}
            lang={lang}
            enabled={signedIn}
          />
        ))}
      </div>
    </section>
  );
}

function dateLabel(timestamp: number | null, lang: UiLang) {
  if (!timestamp) return null;
  return calendarDateFromSeconds(timestamp, lang, "shortPadded");
}

/** Announced but unreleased, with the wait spelled out next to each date. */
async function UpcomingGames({
  companyId,
  lang,
}: {
  companyId: number;
  lang: UiLang;
}) {
  const games = await getCompanyUpcoming(companyId);
  if (!games.length) return null;
  return (
    <section aria-labelledby="company-upcoming" data-company-upcoming>
      <PublisherSectionHeading
        id="company-upcoming"
        title={upcomingTitle(lang)}
      />
      <ol className={companyUpcomingClass}>
        {games.map((game) => (
          <li key={game.id} className="min-w-0">
            {/* The whole card opens the game, through its name's link
                stretched across it; the date's year lies over that, a link
                to the year's games as on every other card (2026-10-23). It
                was one link from edge to edge, which left the year a word:
                a link within a link is neither. */}
            <div
              className={cn(
                companyUpcomingCardClass,
                "relative transition-colors duration-(--motion-quick) hover:bg-raised",
              )}
            >
              <Image
                src={game.coverUrl}
                alt=""
                width={56}
                height={75}
                unoptimized
                className="aspect-3/4 h-auto w-full rounded-7 bg-raised object-cover"
              />
              <span className="grid min-w-0 gap-0.5">
                <strong className="line-clamp-2 text-13 leading-tight font-semibold wrap-break-word text-fg">
                  <Link
                    href={`/${lang}/game/${game.slug}`}
                    className="text-fg no-underline after:absolute after:inset-0 after:rounded-12 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-bright focus-visible:after:outline-solid"
                    data-ui
                  >
                    {game.name}
                  </Link>
                </strong>
                <span className="text-11 text-muted">
                  {game.releaseTimestamp ? (
                    <ReleaseDate
                      seconds={game.releaseTimestamp}
                      lang={lang}
                      style="shortPadded"
                    />
                  ) : null}
                </span>
                {/* The wait is the point of this card, so it gets the
                    accent, not the date. */}
                {game.releaseTimestamp && (
                  <RelativeTime
                    value={new Date(game.releaseTimestamp * 1000).toISOString()}
                    lang={lang}
                    className="text-11 font-semibold text-brand-bright"
                  />
                )}
              </span>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

async function RecentTrailers({
  companyId,
  lang,
}: {
  companyId: number;
  lang: UiLang;
}) {
  const trailers = await getCompanyTrailers(companyId);
  if (!trailers.length) return null;
  return (
    <section aria-labelledby="company-trailers" data-company-trailers>
      <PublisherSectionHeading
        id="company-trailers"
        title={trailersTitle(lang)}
        lead={trailersLead(lang)}
      />
      <div className={companyTrailersClass(trailers.length)}>
        {trailers.map((trailer) => (
          <article key={trailer.id} className="min-w-0">
            <div className={companyTrailerFrameClass}>
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${trailer.video.id}`}
                title={trailer.video.name}
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="absolute inset-0 size-full border-0"
              />
            </div>
            <h3 className="m-0 mt-2 text-13 leading-snug font-semibold">
              <Link
                href={`/${lang}/game/${trailer.slug}`}
                className={cn(textLinkClass, "line-clamp-2 wrap-break-word")}
                data-ui
              >
                {trailer.name}
              </Link>
            </h3>
            <p className="m-0 mt-0.5 text-11 text-muted">
              {trailer.releaseTimestamp ? (
                <ReleaseDate
                  seconds={trailer.releaseTimestamp}
                  lang={lang}
                  style="shortPadded"
                />
              ) : null}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

async function CompanyEvents({
  companyId,
  lang,
}: {
  companyId: number;
  lang: UiLang;
}) {
  const events = await getCompanyEvents(companyId);
  if (!events.length) return null;
  return (
    <section aria-labelledby="company-events" data-company-events>
      <PublisherSectionHeading
        id="company-events"
        title={eventsTitle(lang)}
        lead={eventsLead(lang)}
      />
      <ol className={companyEventsClass}>
        {events.map((event) => (
          <li key={event.id} className={companyEventClass}>
            <span className="grid size-10 place-items-center overflow-hidden rounded-10 bg-inset text-muted">
              {event.logoUrl ? (
                <Image
                  src={event.logoUrl}
                  alt=""
                  width={40}
                  height={40}
                  unoptimized
                  className="size-full object-cover"
                />
              ) : (
                <CalendarDays size={16} aria-hidden />
              )}
            </span>
            {/* Two lines rather than cut: a showcase's name is often long. */}
            <span className="grid min-w-0 gap-0.5">
              <strong className="line-clamp-2 text-13 leading-tight font-semibold wrap-break-word text-fg">
                {event.name}
              </strong>
              <span className="text-11 text-muted">
                {dateLabel(event.startTimestamp, lang)}
              </span>
            </span>
            {event.liveStreamUrl ? (
              <a
                href={event.liveStreamUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className={buttonClass({ tone: "neutral", size: "sm" })}
                data-ui
              >
                {tri(lang, "Assistir", "Watch", "Ver")}
                <span className="sr-only"> {event.name}</span>
                <ExternalLink size={12} aria-hidden />
              </a>
            ) : (
              <span />
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

export default async function CompanyPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) notFound();
  const t = uiText(lang);
  const [company, user]: [
    CompanyProfile | null,
    Awaited<ReturnType<typeof getAuthUser>>,
  ] = await Promise.all([getCompanyBySlug(slug), getAuthUser()]);
  if (!company) notFound();

  const highlights = [...company.published, ...company.developed];
  const uniqueHighlights = [
    ...new Map(highlights.map((game) => [game.id, game])).values(),
  ];
  const { data: savedRows } =
    user && uniqueHighlights.length
      ? await getLibraryCards(uniqueHighlights.map((game) => game.id))
      : { data: [] };
  const saved = new Map(savedRows.map((row) => [row.igdb_id, row]));

  const country = countryFromIgdb(company.countryCode, lang);
  const founded = company.foundedTimestamp
    ? new Date(company.foundedTimestamp * 1000).getUTCFullYear()
    : null;
  const summary = company.description.split(/\n{2,}/)[0].trim();
  // A company's visual identity must reflect work it actually developed.
  // Publishing credit still belongs in the catalogue, but never supplies the
  // hero artwork because that would visually attribute another studio's work.
  const backdrop = company.developed.find((game) => game.heroUrl)?.heroUrl;
  const searchHref = `/${lang}/search?publishers=${company.id}`;
  const credited = company.publishedCount + company.developedCount > 0;
  // No shelf to show: the column holds the empty state instead, whose one
  // action is the way to the catalogue.
  const shelvesEmpty = !company.published.length && !company.developed.length;
  const hasWeb = company.websites.length > 0 || Boolean(company.igdbUrl);
  // Nothing certain to put beside the catalogue: it takes the row, and the
  // breakdowns, if the sweep finds any, go under it.
  const rail = !shelvesEmpty || hasWeb;
  // IGDB's own vocabulary, translated where it has an obvious equivalent and
  // passed through capitalised where it does not.
  const status =
    company.status === "active"
      ? tri(lang, "Ativa", "Active", "Activa")
      : company.status === "defunct"
        ? tri(lang, "Extinta", "Defunct", "Extinta")
        : company.status
          ? company.status[0].toUpperCase() + company.status.slice(1)
          : null;

  return (
    <main className={workspacePageClass} data-company-page>
      {/* Organization markup: it is what lets a search engine tie the page to
          the real company entity instead of treating it as a list of links. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: company.name,
          url: `${SITE_URL}/${lang}/company/${company.slug}`,
          ...(company.logoUrl ? { logo: company.logoUrl } : {}),
          ...(summary ? { description: summary } : {}),
          ...(founded ? { foundingDate: String(founded) } : {}),
          ...(country
            ? {
                address: {
                  "@type": "PostalAddress",
                  addressCountry: country.code,
                },
              }
            : {}),
          ...(company.parent
            ? {
                parentOrganization: {
                  "@type": "Organization",
                  name: company.parent.name,
                  url: `${SITE_URL}/${lang}/company/${company.parent.slug}`,
                },
              }
            : {}),
          ...(company.websites.length ? { sameAs: company.websites } : {}),
        })}
      />
      {/* The workspaces' hero (`workspace-hero.tsx`), as a journey's is: the
          art of a game the company developed, dimmed under the same scrims,
          the logo beside the name, the facts and the description under it,
          the counters beside it from 1024px. It opens 20px under the header
          like every other page; the banner of 300 to 400px it replaced put
          the name 554px down at 1440px. */}
      <header className={heroFrameClass} data-company-hero>
        {backdrop && (
          <Image
            src={backdrop}
            alt=""
            fill
            preload
            sizes="100vw"
            className="object-cover object-[center_32%] opacity-34 saturate-62"
          />
        )}
        <span
          aria-hidden
          className="absolute inset-0 bg-linear-to-t from-canvas to-transparent to-72%"
        />
        <span
          aria-hidden
          className="absolute inset-0 bg-linear-to-r from-canvas/96 via-canvas/62 via-55% to-canvas/24"
        />
        <div className={heroContentClass}>
          <div className={companyIdentityClass}>
            <span className={companyLogoClass(Boolean(company.logoUrl))}>
              {company.logoUrl ? (
                // Whole, whatever shape it is: a wordmark under a mark
                // keeps its word, inside the plate's padding.
                <span className="relative size-full">
                  <Image
                    src={company.logoUrl}
                    alt=""
                    fill
                    preload
                    unoptimized
                    sizes="88px"
                    className="object-contain"
                  />
                </span>
              ) : (
                <Building2 size={28} aria-hidden />
              )}
            </span>
            <div className="min-w-0">
              <p className="m-0 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1">
                <span className={eyebrowClass}>
                  {company.publishedCount >= company.developedCount
                    ? tri(lang, "Publicadora", "Publisher", "Distribuidora")
                    : tri(
                        lang,
                        "Desenvolvedora",
                        "Developer",
                        "Desarrolladora",
                      )}
                </span>
                {status && (
                  <span
                    className={statusPillClass({
                      tone:
                        company.status === "active"
                          ? "brand"
                          : company.status === "defunct"
                            ? "danger"
                            : "neutral",
                    })}
                    data-company-status={company.status}
                  >
                    {status}
                  </span>
                )}
              </p>
              <h1 className={cn(heroTitleClass, "mt-1.5")}>{company.name}</h1>
            </div>
            {/* Said once: the rail's "Ficha" repeated the country, the year
                and the parent, and the counters a third time. */}
            {(country || founded || company.parent) && (
              <p className={companyMetaClass}>
                {country && (
                  <span className={companyMetaItemClass}>
                    <span aria-hidden className="text-14 leading-none">
                      {withEmoji(flagEmoji(country.code))}
                    </span>
                    {country.name}
                  </span>
                )}
                {founded && (
                  <span className={companyMetaItemClass}>
                    <CalendarDays size={13} aria-hidden />
                    {tri(
                      lang,
                      `Fundada em ${founded}`,
                      `Founded in ${founded}`,
                      `Fundada en ${founded}`,
                    )}
                  </span>
                )}
                {company.parent && (
                  <span className={companyMetaItemClass}>
                    <Building2 size={13} aria-hidden />
                    <span className="flex-none">
                      {tri(lang, "Parte de", "Part of", "Parte de")}
                    </span>
                    <Link
                      className="text-link min-w-0 truncate"
                      href={`/${lang}/company/${company.parent.slug}`}
                    >
                      {company.parent.name}
                    </Link>
                  </span>
                )}
              </p>
            )}
            {summary && <p className={companyLeadClass}>{summary}</p>}
          </div>
          <div className={heroAsideClass}>
            {/* A count of a company's games is a search for those games, so
                each one opens it rather than only stating a number. */}
            {/* On a phone each counter is as wide as its words: in equal
                thirds a signed-in reader's "Desenvolvidos" ran past its
                cell at 320px. */}
            <dl
              className={cn(heroStatsClass, "max-sm:auto-cols-auto")}
              data-company-stats
            >
              <div className={cn(heroStatClass, companyStatClass)}>
                <dt className={cn(heroStatLabelClass, companyStatLabelClass)}>
                  <Library size={13} aria-hidden /> {t.published}
                </dt>
                <dd className={heroStatValueClass}>
                  <Link
                    className={statLinkClass}
                    href={`${searchHref}&role=publisher`}
                    data-ui
                  >
                    {company.publishedCount.toLocaleString(lang)}
                  </Link>
                </dd>
              </div>
              <div className={cn(heroStatClass, companyStatClass)}>
                <dt className={cn(heroStatLabelClass, companyStatLabelClass)}>
                  <Gamepad2 size={13} aria-hidden /> {t.developed}
                </dt>
                <dd className={heroStatValueClass}>
                  <Link
                    className={statLinkClass}
                    href={`${searchHref}&role=developer`}
                    data-ui
                  >
                    {company.developedCount.toLocaleString(lang)}
                  </Link>
                </dd>
              </div>
              {user && (
                <div className={cn(heroStatClass, companyStatClass)}>
                  <dt className={cn(heroStatLabelClass, companyStatLabelClass)}>
                    <Star size={13} aria-hidden />{" "}
                    {tri(
                      lang,
                      "Na sua biblioteca",
                      "In your library",
                      "En tu biblioteca",
                    )}
                  </dt>
                  <dd className={heroStatValueClass}>
                    {saved.size}
                    <small className="text-12 font-[550] text-muted">
                      /{uniqueHighlights.length}
                    </small>
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      </header>

      <div className={workspaceBodyClass}>
        {/* The catalogue down the middle, and what is said about the company
            beside it from 1024px rather than above it, where it pushed the
            games below the fold. */}
        <div className={companyLayoutClass(rail)}>
          <div className={companyMainClass}>
            {/* The shelves first: they are drawn with the page, so the
                sections that stream in after them (each its own IGDB round
                trip) land under them and never push them down. "Em breve"
                above them waited as a placeholder and, for most companies,
                left nothing behind, moving the shelves up. */}
            <GameShelf
              id="company-published"
              title={t.published}
              description={shelfLead(lang)}
              games={company.published}
              total={company.publishedCount}
              href={`${searchHref}&role=publisher`}
              lang={lang}
              saved={saved}
              signedIn={Boolean(user)}
            />
            <GameShelf
              id="company-developed"
              title={t.developed}
              description={shelfLead(lang)}
              games={company.developed}
              total={company.developedCount}
              href={`${searchHref}&role=developer`}
              lang={lang}
              saved={saved}
              signedIn={Boolean(user)}
            />
            {/* Where the shelves would be, so the column does not open on a
                void beside the rail. A shelf holds only games with a cover
                and some weight in the catalogue, so a company can have games
                and still no shelf: then the way to them is the search. */}
            {shelvesEmpty && (
              <EmptyState
                icon={Gamepad2}
                title={
                  credited
                    ? tri(
                        lang,
                        "Nenhum jogo para mostrar aqui",
                        "No games to show here",
                        "Ningún juego para mostrar aquí",
                      )
                    : tri(
                        lang,
                        "Nenhum jogo no catálogo",
                        "No games in the catalogue",
                        "Ningún juego en el catálogo",
                      )
                }
                lead={
                  credited
                    ? tri(
                        lang,
                        `Os jogos de ${company.name} estão na busca do catálogo.`,
                        `${company.name}'s games are in the catalogue search.`,
                        `Los juegos de ${company.name} están en la búsqueda del catálogo.`,
                      )
                    : tri(
                        lang,
                        `Ainda não temos jogos publicados ou desenvolvidos por ${company.name}.`,
                        `We have no games published or developed by ${company.name} yet.`,
                        `Todavía no tenemos juegos publicados ni desarrollados por ${company.name}.`,
                      )
                }
                action={
                  credited ? (
                    <Link className={buttonClass()} href={searchHref} data-ui>
                      {tri(
                        lang,
                        "Ver no catálogo",
                        "See in the catalogue",
                        "Ver en el catálogo",
                      )}
                    </Link>
                  ) : undefined
                }
              />
            )}

            {/* Each of these costs its own IGDB round trip, so they stream
                instead of holding the shell. React patches them into place,
                so the reading order is what the markup says, not what
                finishes first. */}
            <Suspense
              fallback={
                <PublisherSectionSkeleton
                  kind="upcoming"
                  title={upcomingTitle(lang)}
                />
              }
            >
              <UpcomingGames companyId={company.id} lang={lang} />
            </Suspense>

            <Suspense
              fallback={
                <PublisherSectionSkeleton
                  kind="rhythm"
                  title={rhythmTitle(lang)}
                  lead="long"
                />
              }
            >
              <CatalogueRhythm companyId={company.id} lang={lang} />
            </Suspense>

            <Suspense
              fallback={
                <PublisherSectionSkeleton
                  kind="trailers"
                  title={trailersTitle(lang)}
                  description={trailersLead(lang)}
                />
              }
            >
              <RecentTrailers companyId={company.id} lang={lang} />
            </Suspense>

            <Suspense
              fallback={
                <PublisherSectionSkeleton
                  kind="events"
                  title={eventsTitle(lang)}
                  description={eventsLead(lang)}
                />
              }
            >
              <CompanyEvents companyId={company.id} lang={lang} />
            </Suspense>
          </div>

          <aside className={companyRailClass}>
            {uniqueHighlights.length > 0 && (
              <Suspense fallback={<PublisherCardSkeleton rows={3} />}>
                <CommunitySignal games={uniqueHighlights} lang={lang} />
              </Suspense>
            )}

            <Suspense
              fallback={
                <>
                  <PublisherCardSkeleton rows={6} />
                  <PublisherCardSkeleton rows={8} />
                </>
              }
            >
              <CatalogueMix companyId={company.id} lang={lang} />
            </Suspense>

            {hasWeb && (
              <section
                className={companyRailCardClass}
                aria-labelledby="company-web"
                data-company-web
              >
                <h2 id="company-web" className={companyRailTitleClass}>
                  <Globe2 size={15} aria-hidden />
                  {tri(lang, "Na web", "On the web", "En la web")}
                </h2>
                <ul className="m-0 mt-3 flex list-none flex-wrap gap-2 p-0">
                  {company.websites.map((url) => (
                    <li key={url} className="max-w-full min-w-0">
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className={buttonClass({
                          tone: "neutral",
                          size: "sm",
                          className: "max-w-full min-w-0 flex-auto",
                        })}
                        data-ui
                      >
                        <Globe2 size={13} aria-hidden className="flex-none" />
                        <span className="min-w-0 truncate">
                          {websiteLabel(url)}
                        </span>
                      </a>
                    </li>
                  ))}
                  {company.igdbUrl && (
                    <li>
                      <a
                        href={company.igdbUrl}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className={buttonClass({ tone: "quiet", size: "sm" })}
                        data-ui
                      >
                        {tri(
                          lang,
                          "Fonte: IGDB",
                          "Source: IGDB",
                          "Fuente: IGDB",
                        )}
                        <ExternalLink size={12} aria-hidden />
                      </a>
                    </li>
                  )}
                </ul>
              </section>
            )}

            {/* Beside the shelves only. Without them the empty state already
                leads to the same search, and two buttons to one place, side
                by side, read as two different places. */}
            {!shelvesEmpty && (
              <Link
                className={buttonClass({
                  tone: "neutral",
                  size: "md",
                  className: "w-full md:col-span-2 lg:col-span-1",
                })}
                href={searchHref}
                data-ui
              >
                <Search size={15} aria-hidden />
                {tri(
                  lang,
                  "Ver tudo no catálogo",
                  "See everything in the catalogue",
                  "Ver todo en el catálogo",
                )}
              </Link>
            )}
          </aside>
        </div>
      </div>
    </main>
  );
}
