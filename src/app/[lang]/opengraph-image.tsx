import { getPopularGames } from "@/integrations/igdb/igdb";
import { plainCard, OG_CONTENT_TYPE, OG_SIZE } from "@/server/seo/og-card";
import { markCardDegraded } from "@/server/seo/og-scope";
import { homeCard } from "@/server/seo/og-site-cards";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";

// One string for every locale: this card is also inherited as a file by the
// pages that set no Open Graph of their own. The pages that name it
// (`socialMetadata`) give its alt in their own language.
export const alt = "uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ lang: string }> };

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
export default async function Image(props: Props) {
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
