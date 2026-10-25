import type { Metadata } from "next";
import { BookOpen, CalendarDays, Map as MapIcon } from "lucide-react";
import { notFound } from "next/navigation";
import {
  WorkspaceHero,
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { ProfileSummaryCount } from "@/features/profile/components/profile-summary-count";
import { ProfileArchive } from "@/features/profile/components/profile-archive";
import { socialMetadata } from "@/server/seo/seo";
import { getPublicProfile } from "@/features/profile/server/profiles";
import { getAuthUser } from "@/server/auth/session";
import { tri, uiText } from "@/shared/i18n/ui-text";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { cn } from "@/shared/utils/utils";

type Props = {
  params: Promise<{ lang: string; username: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, username } = await params;
  if (!hasLocale(lang)) return {};
  const title = tri(
    lang,
    `Avaliações de @${username}`,
    `@${username}'s reviews`,
    `Reseñas de @${username}`,
  );
  const description = tri(
    lang,
    `Avaliações e sessões de jogos publicadas por @${username}.`,
    `Game reviews and play sessions published by @${username}.`,
    `Reseñas y sesiones publicadas por @${username}.`,
  );
  return {
    title,
    description,
    ...socialMetadata({
      lang,
      path: `/reviews/${username}`,
      title,
      description,
      type: "profile",
      // The card beside this page (opengraph-image.tsx) answers, not the
      // site-wide fallback, and wide: it was announced as the small summary.
      image: null,
      largeImage: true,
    }),
  };
}

export default async function ReviewsByUsernamePage({ params }: Props) {
  // The filters are read in the browser (ProfileArchive), so the page does
  // not depend on them and changing one draws nothing here.
  const { lang, username } = await params;
  if (!hasLocale(lang)) notFound();
  const [response, viewer] = await Promise.all([
    getPublicProfile(username),
    getAuthUser(),
  ]);
  const profile = response?.data;
  if (!profile?.username) notFound();
  const viewerId = viewer?.id ?? null;
  // One page for everybody. It used to fork into an owner workspace with its
  // own title, its own four figures and its own archive component, so the
  // page somebody published was not the page they had been looking at. The
  // owner's extra is per entry, in the stream, where editing belongs, and
  // the title, which says whose archive this is the way every workspace does.

  const t = uiText(lang);
  const name = profile.display_name || `@${profile.username}`;
  const base = `/${lang}/reviews/${profile.username}`;
  return (
    <main className={cn(workspacePageClass, "reviews-page")}>
      <WorkspaceHero
        profile={profile}
        title={
          viewerId === profile.id
            ? tri(lang, "Suas avaliações", "Your reviews", "Tus reseñas")
            : {
                name,
                template: tri(
                  lang,
                  "Avaliações de {name}",
                  "{name}'s reviews",
                  "Reseñas de {name}",
                ),
              }
        }
        description={tri(
          lang,
          `O arquivo público de críticas e jornadas de @${profile.username}.`,
          `@${profile.username}'s public archive of reviews and journeys.`,
          `El archivo público de reseñas y recorridos de @${profile.username}.`,
        )}
        stats={[
          {
            icon: <BookOpen size={14} />,
            label: t.reviews,
            value: (
              <ProfileSummaryCount
                lang={lang}
                username={profile.username}
                field="reviews"
              />
            ),
          },
          {
            icon: <MapIcon size={14} />,
            label: t.journeys,
            value: (
              <ProfileSummaryCount
                lang={lang}
                username={profile.username}
                field="journeys"
              />
            ),
          },
          {
            icon: <CalendarDays size={14} />,
            label: t.sessions,
            value: (
              <ProfileSummaryCount
                lang={lang}
                username={profile.username}
                field="diary"
              />
            ),
          },
        ]}
      />
      <div
        className={cn(
          workspaceBodyClass,
          "workspace-page-body reviews-workspace",
        )}
      >
        <ProfileArchive
          username={profile.username}
          profileId={profile.id}
          lang={lang}
          viewerId={viewerId}
          base={base}
        />
      </div>
    </main>
  );
}
