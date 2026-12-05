import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-sections";
import { BadgesPage } from "@/features/badges/components/badges-page";
import { badgeEntries } from "@/features/badges/badge-view";
import type { ProfileBadgesAnswer } from "@/features/badges/badge-types";
import { BADGES } from "@/features/badges/badge-catalogue";
import { getPublicProfile } from "@/features/profile/server/profiles";
import { profileSubpageClass } from "@/features/profile/subpage-classes";
import { serverApi } from "@/server/api/api-server";
import { getAuthUser } from "@/server/auth/session";
import { hasLocale, resolveLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { socialMetadata } from "@/server/seo/seo";

type Props = {
  params: Promise<{ lang: string; username: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang: rawLang, username } = await params;
  const lang = resolveLocale(rawLang);
  const title = tri(
    lang,
    `Insígnias de @${username}`,
    `@${username}'s badges`,
    `Insignias de @${username}`,
  );
  const description = tri(
    lang,
    `As insígnias que @${username} conquistou no uloggd.`,
    `The badges @${username} earned on uloggd.`,
    `Las insignias que @${username} consiguió en uloggd.`,
  );
  return {
    title,
    description,
    ...socialMetadata({
      lang,
      path: `/u/${username}/badges`,
      title,
      description,
      type: "profile",
    }),
  };
}

export default async function ProfileBadgesPage({ params }: Props) {
  const { lang, username } = await params;
  if (!hasLocale(lang)) notFound();
  const profile = (await getPublicProfile(username))?.data;
  if (!profile?.username) notFound();

  const [viewer, answer] = await Promise.all([
    getAuthUser(),
    serverApi.get<{ data: ProfileBadgesAnswer }>(
      `/profiles/${encodeURIComponent(profile.username)}/badges`,
    ),
  ]);
  const isOwner = viewer?.id === profile.id;
  const { earned, locked } = badgeEntries(answer.data, profile.created_at);
  // Hidden badges reach only the owner and the moderators; only the owner
  // is told, on their own page.
  const shown = isOwner ? earned : earned.filter((entry) => !entry.hidden);
  const name = profile.display_name || `@${profile.username}`;
  const count = new Intl.NumberFormat(lang).format(shown.length);
  const total = new Intl.NumberFormat(lang).format(BADGES.length);

  return (
    <main className={profileSubpageClass}>
      <PageHeader
        title={tri(
          lang,
          `Insígnias de ${name}`,
          `${name}'s badges`,
          `Insignias de ${name}`,
        )}
        lead={tri(
          lang,
          `${count} de ${total} insígnias conquistadas.`,
          `${count} of ${total} badges earned.`,
          `${count} de ${total} insignias conseguidas.`,
        )}
        className="mb-6"
      />
      <BadgesPage
        earned={shown}
        locked={isOwner ? locked : []}
        isOwner={isOwner}
        lang={lang}
      />
    </main>
  );
}
