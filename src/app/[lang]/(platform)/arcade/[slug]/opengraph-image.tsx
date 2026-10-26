import { ARCADE_SLUG, type AppPageResponse } from "@/features/arcade/contracts";
import { plainCard, plainOgImage } from "@/server/seo/og-card";
import { arcadeGameCard } from "@/server/seo/og-catalogue-cards";
import { readCardData } from "@/server/seo/og-data";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; slug: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  const name = slugTitle(params.slug);
  return cardImageMetadata(
    tri(
      lang,
      `${name}, jogo do Arcade do uloggd`,
      `${name}, a game on uloggd's Arcade`,
      `${name}, juego del Arcade de uloggd`,
    ),
  );
}

/**
 * The card for an Arcade game: its cover edge to edge (the directory's tile
 * when it has none), its icon, name and tagline, and who made it. Only an
 * approved listing is answered by the API; anything else draws the plain
 * card.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, slug } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "arcade", lang, subject: slug },
    async () => {
      const app = ARCADE_SLUG.test(slug)
        ? (
            await readCardData((api) =>
              api.optional<AppPageResponse>(
                `/arcade/apps/${encodeURIComponent(slug)}`,
              ),
            )
          )?.data
        : null;
      if (!app) return plainOgImage(plainCard(lang, "Arcade"));
      return arcadeGameCard({
        lang,
        name: app.name,
        tagline: app.tagline || null,
        developer: app.controller_name || null,
        cover: app.cover_url ?? app.tile_url,
        icon: app.icon_url,
      });
    },
    plainCard(lang, "Arcade"),
  );
}
