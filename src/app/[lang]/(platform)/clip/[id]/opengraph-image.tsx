import { plainCard, OG_CONTENT_TYPE, OG_SIZE } from "@/server/seo/og-card";
import { screenshotCard } from "@/server/seo/og-screenshot-card";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";

export const alt = "Clip no uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

type Props = { params: Promise<{ lang: string; id: string }> };

// The card lives in `screenshotCard`, served through `shareImage`: a clip's
// card is its poster, covered as a shot's picture is.
export default async function Image(props: Props) {
  const { lang: rawLang, id } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "clip", lang, subject: id },
    () => screenshotCard(id, lang, "clip"),
    plainCard(lang),
  );
}
