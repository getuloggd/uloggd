import { OG_CONTENT_TYPE, OG_SIZE, safeOgResponse } from "@/server/seo/og-card";
import {
  plainScreenshotCard,
  screenshotCard,
} from "@/server/seo/og-screenshot-card";
import { resolveLocale } from "@/shared/i18n/dictionaries";

export const alt = "Shot no uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

type Props = { params: Promise<{ lang: string; id: string }> };

// The card lives in `screenshotCard`, behind the `safeOgResponse` guard: a
// shot's and a clip's are the same card with a different word on top.
export default async function Image(props: Props) {
  const { lang: rawLang, id } = await props.params;
  const lang = resolveLocale(rawLang);
  return safeOgResponse(
    "shot",
    () => screenshotCard(id, lang, "shot"),
    plainScreenshotCard(lang),
  );
}
