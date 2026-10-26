import { plainCard } from "@/server/seo/og-card";
import { cardImageMetadata } from "@/server/seo/og-route";
import { screenshotCard } from "@/server/seo/og-screenshot-card";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri, uiText } from "@/shared/i18n/ui-text";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; id: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  return cardImageMetadata(
    tri(
      lang,
      "Shot de um jogo no uloggd",
      "A game shot on uloggd",
      "Shot de un juego en uloggd",
    ),
  );
}

// The card lives in `screenshotCard`, served through `shareImage`: a shot's
// and a clip's are the same card, a clip's with the play mark on its poster.
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, id } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "shot", lang, subject: id },
    () => screenshotCard(id, lang, "shot"),
    plainCard(lang, uiText(lang).shot),
  );
}
