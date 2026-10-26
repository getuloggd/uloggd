import { getPopularGames } from "@/integrations/igdb/igdb";
import { plainCard } from "@/server/seo/og-card";
import { cardImageMetadata } from "@/server/seo/og-route";
import { markCardDegraded } from "@/server/seo/og-scope";
import { homeCard } from "@/server/seo/og-site-cards";
import { siteCardAlt } from "@/server/seo/seo";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string };

// Under the design's id, as every card (og-route.ts): the address is
// `/<lang>/opengraph-image/card-<design>`, new with each design. It had
// none, and `/pt-BR/opengraph-image` outlived the redesign in every chat
// that had unfurled uloggd.com before. The alt is the locale's: the pages
// that inherit this card as a file are all under the same `[lang]`.
export function generateImageMetadata({ params }: { params: Params }) {
  return cardImageMetadata(siteCardAlt(resolveLocale(params.lang)));
}

/**
 * The site's card: the home's, and the one every page without a card of its
 * own falls back to.
 *
 * It reaches those pages two ways. A page that sets no Open Graph of its own
 * (the sign in screen, the workspace indexes) inherits it as a metadata file.
 * A page that does set Open Graph, which is every page built on
 * `socialMetadata`, does not: Next replaces nested metadata objects rather
 * than merging them, and the inherited image goes with the rest.
 * `socialMetadata` names this card for those pages instead.
 *
 * The covers are the home's most logged games, the shelf it opens with. The
 * card is the same for a day (share-image-core.ts), drawn once a day per
 * locale for the whole fleet.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "site", lang, subject: "home" },
    async () => {
      const covers = (await getPopularGames())
        .map((game) => game.coverUrl)
        .filter(Boolean)
        .slice(0, 16);
      // The catalogue answers an empty shelf rather than an error when it
      // cannot be read, and the home always has popular games: no covers is
      // that failure. The card without them is kept a minute, not the day
      // its kind is kept, or every page falling back to it would share the
      // bare lockup until tomorrow.
      if (!covers.length) markCardDegraded();
      return homeCard({ lang, covers });
    },
    plainCard(lang),
  );
}
