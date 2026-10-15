import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  arcadeOverrideHref,
  arcadeOverridePlayHref,
} from "@/features/arcade/arcade-links";
import { ArcadePlayer } from "@/features/arcade/components/player/arcade-player";
import {
  readOverrideUnpinned,
  readPinnedOrigin,
  readTestApp,
  requirePlayerSession,
} from "@/features/arcade/components/player/player-page";
import { getNavigationAccount } from "@/server/auth/session";
import { privatePageMetadata } from "@/server/seo/seo";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

type Props = {
  params: Promise<{ lang: string; id: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return privatePageMetadata;
  return {
    ...privatePageMetadata,
    title: tri(
      lang,
      "URL de desenvolvimento",
      "Development URL",
      "URL de desarrollo",
    ),
  };
}

/**
 * The owner's play of their app's development URL (`arcade.md` 7), under
 * the striped test bar. Anyone but the owner gets a 404 from the layout,
 * which reads the app through the owner-only route before this page's
 * loading boundary; the page reuses that read for the bar. When the proxy
 * pinned nothing, the owner's read of the development URL says why (none
 * saved, expired, or what blocks it). Fechar returns to the portal page
 * where the URL is set.
 */
export default async function ArcadeOverridePlayPage({ params }: Props) {
  const { lang, id } = await params;
  // The id and the owner were checked by the layout.
  if (!hasLocale(lang)) notFound();
  await requirePlayerSession(lang, arcadeOverridePlayHref(lang, id));
  const [pinnedOrigin, app, account] = await Promise.all([
    readPinnedOrigin(),
    readTestApp(id),
    getNavigationAccount(),
  ]);
  const unpinned = pinnedOrigin ? null : await readOverrideUnpinned(id);
  return (
    <ArcadePlayer
      lang={lang}
      kind="override"
      target={id}
      pinnedOrigin={pinnedOrigin}
      closeHref={arcadeOverrideHref(lang, id)}
      initialName={app.data?.data.name ?? null}
      initialIconUrl={app.data?.data.icon_url ?? null}
      initialAppId={id}
      displayName={account?.displayName ?? null}
      unpinned={unpinned}
    />
  );
}
