import type { DirectoryResponse } from "@/features/arcade/contracts";
import { plainCard } from "@/server/seo/og-card";
import { arcadeDirectoryCard } from "@/server/seo/og-catalogue-cards";
import { readCardData } from "@/server/seo/og-data";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  return cardImageMetadata(
    tri(
      lang,
      "Arcade do uloggd: jogos de navegador feitos pela comunidade",
      "uloggd's Arcade: browser games made by the community",
      "Arcade de uloggd: juegos de navegador hechos por la comunidad",
    ),
  );
}

/**
 * The Arcade's card: what it is, and the first listed games' tiles when
 * there are any. A listing can be withdrawn, so it is kept an hour.
 *
 * It shares the `arcade` kind with the games' cards, whose subject is the
 * slug. The colon keeps the two apart: `directory` is a slug a game may take,
 * and no slug has a colon (ARCADE_SLUG).
 */
export default async function Image(props: { params: Promise<Params> }) {
  const lang = resolveLocale((await props.params).lang);
  return shareImage(
    { kind: "arcade", lang, subject: ":directory" },
    async () => {
      const { data } = await readCardData((api) =>
        api.get<DirectoryResponse>("/arcade/apps?limit=4"),
      );
      return arcadeDirectoryCard({
        lang,
        tiles: data.flatMap((app) => app.tile_url ?? []),
      });
    },
    plainCard(lang, "Arcade"),
  );
}
