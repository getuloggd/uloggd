import { getJourney } from "@/features/activity/server/content";
import { serverApi, settleServer } from "@/server/api/api-server";
import type {
  DiaryRecord,
  JourneySessions,
} from "@/features/activity/content-types";
import type { Copy } from "@/features/library/library-copies";
import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import type { SocialEntry } from "@/features/activity/types";
import { workspacePageClass } from "@/components/shared/workspace-hero";
import {
  JourneyBody,
  JourneyHero,
} from "@/features/journal/components/journey-page";
import {
  JOURNEY_PAGE_SIZE,
  type JourneySessionExtras,
} from "@/features/journal/journey-timeline";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import {
  jsonLd,
  localeAlternates,
  SITE_URL,
  socialLocale,
} from "@/server/seo/seo";
import { getAuthUser } from "@/server/auth/session";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { slugTitle } from "@/shared/utils/slug-title";

type Props = {
  params: Promise<{ lang: string; id: string }>;
  searchParams: Promise<{ page?: string }>;
};

const publicIdPattern = /^[23456789A-HJ-NP-Za-km-z]{10}$/;
const uuidPattern = /^[0-9a-f-]{36}$/i;

function journeyKey(id: string) {
  if (publicIdPattern.test(id)) return ["public_id", id] as const;
  if (uuidPattern.test(id)) return ["id", id] as const;
  return null;
}

async function getJourneyRecord(id: string) {
  const key = journeyKey(id);
  if (!key) return null;
  const result = await getJourney(id);
  return result ? { ...result, journey: result.data, key } : null;
}

function journeyDescription(
  lang: UiLang,
  username: string,
  gameName: string,
  sessionCount: number,
) {
  if (!sessionCount)
    return tri(
      lang,
      `Acompanhe a jornada de @${username} em ${gameName}.`,
      `Follow @${username}'s journey through ${gameName}.`,
      `Sigue el recorrido de @${username} en ${gameName}.`,
    );
  return tri(
    lang,
    `${sessionCount} ${sessionCount === 1 ? "sessão pública" : "sessões públicas"} na jornada de @${username} em ${gameName}.`,
    `${sessionCount} public ${sessionCount === 1 ? "session" : "sessions"} in @${username}'s journey through ${gameName}.`,
    `${sessionCount} ${sessionCount === 1 ? "sesión pública" : "sesiones públicas"} en el recorrido de @${username} en ${gameName}.`,
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, id } = await params;
  if (!hasLocale(lang)) return {};
  const record = await getJourneyRecord(id);
  if (!record) return {};
  if (record.suspended)
    return {
      title: tri(
        lang,
        "Jornada indisponível",
        "Journey unavailable",
        "Recorrido no disponible",
      ),
      robots: { index: false, follow: false },
    };
  const { journey } = record;
  const profile = Array.isArray(journey.profiles)
    ? journey.profiles[0]
    : journey.profiles;
  if (!profile?.username) return {};
  const publicSessionCount = record.public_sessions;
  const game = (await getGamesForRows([journey]))[0];
  const gameName = game?.name ?? slugTitle(journey.game_slug);
  const title = `${journey.title} · ${gameName}`;
  const description = journeyDescription(
    lang,
    profile.username,
    gameName,
    publicSessionCount ?? 0,
  );
  // No image named: the card beside this page (opengraph-image.tsx) answers,
  // wide, with the run's title, sessions and hours. It used to be the game's
  // raw hero or cover, or the site's square logo, and the journey's own card
  // was never seen. Next fills `twitter:image` from it.
  return {
    title,
    description,
    authors: [
      {
        name: profile.display_name || `@${profile.username}`,
        url: `/${lang}/u/${profile.username}`,
      },
    ],
    creator: profile.display_name || `@${profile.username}`,
    publisher: "uloggd",
    category: "games",
    keywords: [gameName, journey.title, "uloggd", "game journal"],
    alternates: localeAlternates(lang, `/journal/${journey.public_id}`),
    robots:
      (publicSessionCount ?? 0) > 0
        ? undefined
        : { index: false, follow: true },
    openGraph: {
      title: `${title} · uloggd`,
      description,
      type: "article",
      siteName: "uloggd",
      url: `/${lang}/journal/${journey.public_id}`,
      locale: socialLocale(lang),
      publishedTime: journey.created_at,
      modifiedTime: journey.updated_at,
      authors: [`${SITE_URL}/${lang}/u/${profile.username}`],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} · uloggd`,
      description,
    },
  };
}

/**
 * A journey: a run through one game, read as a path of sessions. The page
 * reads the run and one page of its sessions; what it draws is
 * `JourneyHero` and `JourneyBody` (`features/journal/components/
 * journey-page.tsx`), which `loading.tsx` waits for in the same classes.
 */
export default async function JournalPage({ params, searchParams }: Props) {
  const { lang, id } = await params;
  if (!hasLocale(lang) || !journeyKey(id)) notFound();
  const [record, user] = await Promise.all([
    getJourneyRecord(id),
    getAuthUser(),
  ]);
  if (!record) notFound();
  if (record.suspended) notFound();
  const { journey, key } = record;
  if (key[0] === "id")
    permanentRedirect(`/${lang}/journal/${journey.public_id}`);

  const profile = Array.isArray(journey.profiles)
    ? journey.profiles[0]
    : journey.profiles;
  if (!profile?.username) notFound();

  const asked = Math.max(1, Math.trunc(Number((await searchParams).page) || 1));
  // The answer refuses a page past 1000.
  const page = Math.min(asked, 1000);
  const [games, sessions] = await Promise.all([
    getGamesForRows([journey]),
    serverApi.get<JourneySessions & JourneySessionExtras>(
      `/journal/journeys/${journey.public_id}/entries?page=${page}`,
    ),
  ]);
  // A page past the last one (an old link, a run that lost sessions, a
  // typed number) goes to the last one. Drawn as it was, it said "Nenhuma
  // sessão ainda" with no way on, under a hero that counted every session
  // and an index that listed every month.
  const pageCount = Math.max(
    1,
    Math.ceil(sessions.summary.length / JOURNEY_PAGE_SIZE),
  );
  if (asked > pageCount)
    redirect(
      pageCount === 1
        ? `/${lang}/journal/${journey.public_id}`
        : `/${lang}/journal/${journey.public_id}?page=${pageCount}`,
    );
  // The pictures this run claims, through a SHOT event on one of its
  // sessions. Never by date: a screenshot that happens to fall between two
  // days is not a screenshot of this run.
  const shots = record.shots ?? [];
  const game = games[0] ?? null;
  const isOwner = user?.id === journey.profile_id;
  // Only the owner is offered the editor, and the copies in it are their own,
  // so nobody else pays for the read.
  const copies = isOwner
    ? ((
        await settleServer(
          serverApi.get<{ data: Copy[] }>(
            `/library/copies?game=${journey.igdb_id}`,
          ),
        )
      ).data?.data ?? [])
    : [];
  const gameName = game?.name ?? slugTitle(journey.game_slug);
  const canonicalUrl = `${SITE_URL}/${lang}/journal/${journey.public_id}`;
  const publicSessions = sessions.summary.filter(
    (session) => session.visibility === "PUBLIC",
  );
  const publicUpdatedAt = publicSessions.reduce(
    (latest, session) =>
      Date.parse(session.updated_at) > Date.parse(latest)
        ? session.updated_at
        : latest,
    journey.updated_at,
  );
  const structuredDescription = journeyDescription(
    lang,
    profile.username,
    gameName,
    publicSessions.length,
  );
  // The owner's edit and remove on each session, which open the same
  // dialog the feed's card does.
  const ownerEntry = (session: DiaryRecord): SocialEntry | null =>
    isOwner
      ? {
          id: session.id,
          publicId: session.public_id,
          kind: "diary",
          profileId: session.profile_id,
          profile,
          igdbId: journey.igdb_id,
          gameSlug: journey.game_slug,
          game,
          playedOn: session.played_on,
          endedOn: session.ended_on,
          startedAt: session.started_at,
          minutes: session.minutes,
          content: session.note,
          marksStart: session.marks_start,
          marksFinish: session.marks_finish,
          journeyId: journey.id,
          journeyTitle: journey.title,
          journeyPublicId: journey.public_id,
          spoilers: session.contains_spoilers,
          visibility: session.visibility,
          commentsScope: session.comments_scope,
          createdAt: session.created_at,
          updatedAt: session.updated_at,
        }
      : null;

  return (
    <main className={workspacePageClass} data-journey-page>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Article",
              "@id": `${canonicalUrl}#journal`,
              url: canonicalUrl,
              headline: journey.title,
              description: structuredDescription,
              inLanguage: lang,
              datePublished: journey.created_at,
              dateModified: publicUpdatedAt,
              ...(game
                ? { image: [game.heroUrl ?? game.coverUrl].filter(Boolean) }
                : {}),
              author: {
                "@type": "Person",
                name: profile.display_name || `@${profile.username}`,
                url: `${SITE_URL}/${lang}/u/${profile.username}`,
              },
              publisher: {
                "@type": "Organization",
                name: "uloggd",
                url: SITE_URL,
              },
              mainEntityOfPage: canonicalUrl,
              about: {
                "@type": "VideoGame",
                name: gameName,
                url: `${SITE_URL}/${lang}/game/${journey.game_slug}`,
              },
              isPartOf: { "@id": `${SITE_URL}/#website` },
            },
            {
              "@type": "BreadcrumbList",
              itemListElement: [
                {
                  "@type": "ListItem",
                  position: 1,
                  name: tri(lang, "Início", "Home", "Inicio"),
                  item: `${SITE_URL}/${lang}`,
                },
                {
                  "@type": "ListItem",
                  position: 2,
                  name: gameName,
                  item: `${SITE_URL}/${lang}/game/${journey.game_slug}`,
                },
                {
                  "@type": "ListItem",
                  position: 3,
                  name: journey.title,
                  item: canonicalUrl,
                },
              ],
            },
          ],
        })}
      />
      <JourneyHero
        journey={journey}
        profile={profile}
        overview={record.overview ?? null}
        game={game}
        gameName={gameName}
        copies={copies}
        summary={sessions.summary}
        isOwner={isOwner}
        lang={lang}
      />
      <JourneyBody
        journey={journey}
        sessions={sessions}
        shots={shots}
        momentCount={record.moment_count}
        page={page}
        viewerId={user?.id ?? null}
        isOwner={isOwner}
        ownerEntry={ownerEntry}
        gameName={gameName}
        lang={lang}
      />
    </main>
  );
}
