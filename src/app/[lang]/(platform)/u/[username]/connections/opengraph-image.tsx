import type { ProfileSummary } from "@/features/profile/profile-types";
import { plainCard, plainOgImage } from "@/server/seo/og-card";
import { readCardData, readCardProfile } from "@/server/seo/og-data";
import { connectionsCard } from "@/server/seo/og-person-cards";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri, uiText } from "@/shared/i18n/ui-text";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; username: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  return cardImageMetadata(
    tri(
      lang,
      `Conexões de @${params.username} no uloggd: seguidores e seguindo`,
      `@${params.username}'s connections on uloggd: followers and following`,
      `Conexiones de @${params.username} en uloggd: seguidores y seguidos`,
    ),
  );
}

/**
 * The card for somebody's connections: the person, then how many follow them
 * and how many they follow. A private profile keeps its card without the
 * counts, as everywhere.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, username } = await props.params;
  const lang = resolveLocale(rawLang);
  const eyebrow = uiText(lang).connections;
  return shareImage(
    { kind: "connections", lang, subject: username.toLowerCase() },
    async () => {
      const data = await readCardData(async (api) => {
        const profile = await readCardProfile(api, username);
        if (!profile) return null;
        if (profile.is_private) return { profile, counts: null };
        const { data: summary } = await api.get<{ data: ProfileSummary }>(
          `/profiles/${encodeURIComponent(profile.username)}/summary`,
        );
        return {
          profile,
          counts: {
            followers: summary.followers ?? 0,
            following: summary.following ?? 0,
          },
        };
      });
      if (!data) return plainOgImage(plainCard(lang, eyebrow));
      return connectionsCard({ lang, ...data });
    },
    plainCard(lang, eyebrow),
  );
}
