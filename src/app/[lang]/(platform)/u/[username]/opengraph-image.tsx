import type { ProfileSummary } from "@/features/profile/profile-types";
import { clamp, plainCard, plainOgImage } from "@/server/seo/og-card";
import { readCardData, readCardProfile } from "@/server/seo/og-data";
import { profileCard } from "@/server/seo/og-person-cards";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri, uiText } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; username: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  return cardImageMetadata(
    tri(
      lang,
      `Perfil de @${params.username} no uloggd`,
      `@${params.username}'s profile on uloggd`,
      `Perfil de @${params.username} en uloggd`,
    ),
  );
}

/**
 * The card for a profile link: the name with the verified mark, the handle,
 * the bio, three counts, and the avatar standing on the banner.
 *
 * A private profile still gets a card: hiding the existence of an account
 * whose URL someone already has protects nothing, while an empty card looks
 * like the site is broken. What it does not get is the counts, since those
 * are exactly what the setting is about. A suspended account gets the plain
 * card, as its page shows nothing of it (`readCardProfile`).
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, username } = await props.params;
  const lang = resolveLocale(rawLang);
  const eyebrow = uiText(lang).profile;
  return shareImage(
    { kind: "profile", lang, subject: username.toLowerCase() },
    async () => {
      const data = await readCardData(async (api) => {
        const profile = await readCardProfile(api, username);
        if (!profile) return null;
        const counts = profile.is_private
          ? null
          : await api
              .get<{ data: ProfileSummary }>(
                `/profiles/${encodeURIComponent(profile.username)}/summary`,
              )
              .then(({ data }) => ({
                games: data.library ?? 0,
                reviews: data.reviews ?? 0,
                followers: data.followers ?? 0,
              }));
        return { profile, counts };
      });
      if (!data) return plainOgImage(plainCard(lang, eyebrow));
      const { profile, counts } = data;
      return profileCard({
        lang,
        profile,
        // The bio's words: the card draws text, and Markdown would show its
        // markers. Read whole, then cut; the card's lines hold the rest.
        body: clamp(markdownPlainText(profile.bio, "bio"), 130),
        counts,
      });
    },
    plainCard(lang, eyebrow),
  );
}
