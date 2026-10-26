import type { ProfileWallet } from "@/features/profile/profile-types";
import { plainCard, plainOgImage } from "@/server/seo/og-card";
import { readCardData, readCardProfile } from "@/server/seo/og-data";
import { walletCard } from "@/server/seo/og-person-cards";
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
      `Carteira de @${params.username} no uloggd: os minérios que juntou`,
      `@${params.username}'s wallet on uloggd: the minerals collected`,
      `Cartera de @${params.username} en uloggd: los minerales reunidos`,
    ),
  );
}

/**
 * The card for a wallet link: the minerals somebody holds, each with its art
 * and amount, and how many in all. A wallet is public, so this shows what
 * somebody holds; what it does not show is the transfer ledger, which
 * belongs to the two accounts in it.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, username } = await props.params;
  const lang = resolveLocale(rawLang);
  const eyebrow = uiText(lang).wallet;
  return shareImage(
    { kind: "wallet", lang, subject: username.toLowerCase() },
    async () => {
      const data = await readCardData(async (api) => {
        const profile = await readCardProfile(api, username);
        if (!profile) return null;
        const { data: holdings } = await api.get<ProfileWallet>(
          `/profiles/${encodeURIComponent(profile.username)}/minerals`,
        );
        return { profile, holdings };
      });
      if (!data) return plainOgImage(plainCard(lang, eyebrow));
      return walletCard({ lang, ...data });
    },
    plainCard(lang, eyebrow),
  );
}
