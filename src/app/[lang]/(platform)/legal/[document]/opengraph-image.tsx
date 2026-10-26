import {
  getLegalContent,
  isLegalDocument,
} from "@/features/legal/legal-content";
import { ogImage, plainCard, plainOgImage } from "@/server/seo/og-card";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; document: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  const document = params.document ?? "";
  return cardImageMetadata(
    isLegalDocument(document)
      ? `${getLegalContent(lang, document).title} · uloggd`
      : "uloggd",
  );
}

// A policy's own title and opening words. Reads nothing but the text in
// the build.
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, document } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "page", lang, subject: `legal:${document}` },
    async () => {
      if (!isLegalDocument(document)) return plainOgImage(plainCard(lang));
      const content = getLegalContent(lang, document);
      return ogImage({
        title: content.title,
        body: content.intro,
      });
    },
    plainCard(lang),
  );
}
