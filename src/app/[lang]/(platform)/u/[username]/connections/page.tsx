import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-sections";
import { ConnectionsList } from "@/features/connections/components/connections-list";
import { getPublicProfile } from "@/features/profile/server/profiles";
import { profileSubpageClass } from "@/features/profile/subpage-classes";
import { serverApi } from "@/server/api/api-server";
import type { ProfileSummary } from "@/features/profile/profile-types";
import { getAuthUser } from "@/server/auth/session";
import { hasLocale, resolveLocale } from "@/shared/i18n/dictionaries";
import "@/features/profile/styles/profile.css";
import { tri } from "@/shared/i18n/ui-text";
import { socialMetadata } from "@/server/seo/seo";

type Props = {
  params: Promise<{ lang: string; username: string }>;
  searchParams: Promise<{ tab?: string; q?: string }>;
};

export async function generateMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const [{ lang: rawLang, username }, query] = await Promise.all([
    params,
    searchParams,
  ]);
  const lang = resolveLocale(rawLang);
  const title = tri(
    lang,
    `Conexões de @${username}`,
    `@${username}'s connections`,
    `Conexiones de @${username}`,
  );
  const description = tri(
    lang,
    `Pessoas que seguem @${username} e perfis acompanhados por esta conta.`,
    `People following @${username} and profiles followed by this account.`,
    `Personas que siguen a @${username} y perfiles seguidos por esta cuenta.`,
  );
  return {
    title,
    description,
    ...socialMetadata({
      lang,
      path: `/u/${username}/connections`,
      title,
      description,
      type: "profile",
      // The card beside this page (opengraph-image.tsx) answers.
      image: null,
    }),
    robots: query.q || query.tab ? { index: false, follow: true } : undefined,
  };
}

export default async function ProfileConnectionsPage({ params }: Props) {
  const { lang, username } = await params;
  if (!hasLocale(lang)) notFound();
  const profile = (await getPublicProfile(username))?.data;
  if (!profile?.username) notFound();

  // The counts and who is asking; the people themselves are read in the
  // browser, per tab and search (see ConnectionsList).
  const [viewer, summary] = await Promise.all([
    getAuthUser(),
    serverApi.get<{ data: ProfileSummary }>(
      `/profiles/${encodeURIComponent(username)}/summary`,
    ),
  ]);
  const name = profile.display_name || `@${profile.username}`;

  return (
    <main className={profileSubpageClass}>
      <PageHeader
        title={tri(
          lang,
          `Conexões de ${name}`,
          `${name}'s connections`,
          `Conexiones de ${name}`,
        )}
        className="mb-6"
      />
      <ConnectionsList
        username={profile.username}
        lang={lang}
        viewerId={viewer?.id ?? null}
        followers={summary.data.followers ?? 0}
        following={summary.data.following ?? 0}
      />
    </main>
  );
}
