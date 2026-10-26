import { plainCard } from "@/server/seo/og-card";
import { cardImageMetadata } from "@/server/seo/og-route";
import { workspaceCard } from "@/server/seo/og-workspace-card";
import { workspaceEyebrow } from "@/server/seo/og-person-cards";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; username: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  return cardImageMetadata(
    tri(
      lang,
      `Biblioteca de @${params.username} no uloggd`,
      `@${params.username}'s library on uloggd`,
      `Biblioteca de @${params.username} en uloggd`,
    ),
  );
}

// The card itself lives in `workspaceCard`: this route and the two beside it
// differ only in which workspace they ask for.
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, username } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "library", lang, subject: username.toLowerCase() },
    () => workspaceCard("library", username, lang),
    plainCard(lang, workspaceEyebrow("library", lang)),
  );
}
