import { plainCard, OG_CONTENT_TYPE, OG_SIZE } from "@/server/seo/og-card";
import { workspaceCard } from "@/server/seo/og-workspace-card";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";

export const alt = "Biblioteca no uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

type Props = { params: Promise<{ lang: string; username: string }> };

// The card itself lives in `workspaceCard`: this route, the two beside it and
// their Twitter twins differ only in which word goes on top.
export default async function Image(props: Props) {
  const { lang: rawLang, username } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "library", lang, subject: username.toLowerCase() },
    () => workspaceCard("library", username, lang),
    plainCard(lang),
  );
}
