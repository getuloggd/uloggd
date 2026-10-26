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
      `Galeria de @${params.username} no uloggd: shots e clips`,
      `@${params.username}'s gallery on uloggd: shots and clips`,
      `Galería de @${params.username} en uloggd: shots y clips`,
    ),
  );
}

// The card itself lives in `workspaceCard`: this route and the two beside it
// differ only in which workspace they ask for.
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, username } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "gallery", lang, subject: username.toLowerCase() },
    () => workspaceCard("gallery", username, lang),
    plainCard(lang, workspaceEyebrow("gallery", lang)),
  );
}
