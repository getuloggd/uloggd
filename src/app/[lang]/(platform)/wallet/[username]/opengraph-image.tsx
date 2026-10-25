import { getMediaUrl } from "@/features/media/media-url";
import type {
  ProfileResponse,
  ProfileWallet,
} from "@/features/profile/profile-types";
import {
  ogImage,
  plainCard,
  plainOgImage,
  OG_CONTENT_TYPE,
  OG_SIZE,
  type ShareDrawing,
} from "@/server/seo/og-card";
import { renderableImage } from "@/server/seo/og-image-source";
import { readCardData } from "@/server/seo/og-data";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

export const alt = "Carteira no uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

type Props = { params: Promise<{ lang: string; username: string }> };

/**
 * The card for a wallet link.
 *
 * A wallet is public, so this shows what somebody holds rather than refusing
 * to describe the page. What it does not show is the
 * transfer ledger, which belongs to the two accounts in it.
 *
 * The three figures are chosen to be legible at a glance: how many minerals,
 * how much of the set, and the rarest one held. A list of six counts would be
 * unreadable at this size and says less.
 */
async function card(username: string, lang: UiLang): Promise<ShareDrawing> {
  const data = await readCardData(async (api) => {
    const profile = (
      await api.optional<ProfileResponse>(
        `/profiles/${encodeURIComponent(username)}`,
      )
    )?.data;
    if (!profile) return null;
    // The holdings and the picture side by side: neither needs the other.
    const [{ data: holdings }, avatar] = await Promise.all([
      api.get<ProfileWallet>(
        `/profiles/${encodeURIComponent(username)}/minerals`,
      ),
      renderableImage(getMediaUrl(profile.avatar_url)),
    ]);
    return { profile, holdings, avatar };
  });

  const eyebrow = tri(lang, "CARTEIRA", "WALLET", "CARTERA");
  if (!data)
    return plainOgImage({
      eyebrow,
      title: "uloggd",
      body: tri(
        lang,
        "Diário e comunidade de jogos.",
        "A game journal and community.",
        "Diario y comunidad de juegos.",
      ),
    });

  const { profile, holdings, avatar } = data;
  const owned = holdings.reduce((sum, holding) => sum + holding.amount, 0);
  const kinds = holdings.filter((holding) => holding.amount > 0).length;
  // Highest rank held, which is the one worth naming: the rarest thing in a
  // collection is what a collection is about.
  const rarest = [...holdings]
    .filter((holding) => holding.amount > 0)
    .sort((a, b) => b.rank - a.rank)[0];
  const names: Record<string, string> = {
    COPPER: tri(lang, "COBRE", "COPPER", "COBRE"),
    IRON: tri(lang, "FERRO", "IRON", "HIERRO"),
    GOLD: tri(lang, "OURO", "GOLD", "ORO"),
    EMERALD: tri(lang, "ESMERALDA", "EMERALD", "ESMERALDA"),
    DIAMOND: tri(lang, "DIAMANTE", "DIAMOND", "DIAMANTE"),
    RUBY: tri(lang, "RUBI", "RUBY", "RUBÍ"),
  };

  return ogImage({
    eyebrow,
    title: profile.display_name || `@${profile.username}`,
    subtitle: `@${profile.username}`,
    body:
      owned > 0
        ? tri(
            lang,
            "Minérios juntados no uloggd.",
            "Minerals collected on uloggd.",
            "Minerales reunidos en uloggd.",
          )
        : tri(
            lang,
            "Ainda sem minérios. Eles vêm de registrar jogos, sessões e avaliações.",
            "No minerals yet. They come from logging games, sessions and reviews.",
            "Todavía sin minerales. Vienen de registrar juegos, sesiones y reseñas.",
          ),
    image: avatar,
    fallbackText: profile.display_name || profile.username,
    verified: Boolean(profile.verified),
    stats: [
      {
        value: String(owned),
        label: tri(lang, "MINÉRIOS", "MINERALS", "MINERALES"),
      },
      {
        value: `${kinds}/${holdings.length}`,
        label: tri(lang, "TIPOS", "KINDS", "TIPOS"),
      },
      {
        value: rarest ? String(rarest.amount) : "0",
        label: rarest
          ? names[rarest.mineral]
          : tri(lang, "MAIS RARO", "RAREST", "MÁS RARO"),
      },
    ],
  });
}

/** The card, through `shareImage`, stored under the lower-cased username. */
export default async function Image(props: Props) {
  const { lang: rawLang, username } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "wallet", lang, subject: username.toLowerCase() },
    () => card(username, lang),
    plainCard(lang),
  );
}
