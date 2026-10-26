import { ogImage, plainCard } from "@/server/seo/og-card";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { sitePageWords } from "@/server/seo/site-pages";
import { resolveLocale } from "@/shared/i18n/dictionaries";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const words = sitePageWords("verification", resolveLocale(params.lang));
  return cardImageMetadata(`${words.title} · uloggd`);
}

// The page's own words under its footer group (site-pages.ts), the same the
// page's metadata says. Reads nothing, so it is kept a day.
export default async function Image(props: { params: Promise<Params> }) {
  const lang = resolveLocale((await props.params).lang);
  const words = sitePageWords("verification", lang);
  return shareImage(
    { kind: "page", lang, subject: "verification" },
    async () =>
      ogImage({
        eyebrow: words.eyebrow,
        title: words.title,
        body: words.description,
      }),
    plainCard(lang),
  );
}
