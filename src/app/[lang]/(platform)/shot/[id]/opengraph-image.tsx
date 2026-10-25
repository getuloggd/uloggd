import { plainCard, OG_CONTENT_TYPE, OG_SIZE } from "@/server/seo/og-card";
import { screenshotCard } from "@/server/seo/og-screenshot-card";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";

export const alt = "Shot no uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

type Props = { params: Promise<{ lang: string; id: string }> };

// The card lives in `screenshotCard`, served through `shareImage`: a shot's
// and a clip's are the same card with a different word on top.
export default async function Image(props: Props) {
  const { lang: rawLang, id } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "shot", lang, subject: id },
    () => screenshotCard(id, lang, "shot"),
    plainCard(lang),
  );
}
