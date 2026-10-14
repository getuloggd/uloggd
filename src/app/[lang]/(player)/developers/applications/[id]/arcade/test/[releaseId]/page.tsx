import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  arcadePortalHref,
  arcadeTestHref,
} from "@/features/arcade/arcade-links";
import { ArcadePlayer } from "@/features/arcade/components/player/arcade-player";
import {
  readPinnedOrigin,
  readTestApp,
  requirePlayerSession,
} from "@/features/arcade/components/player/player-page";
import { getNavigationAccount } from "@/server/auth/session";
import { privatePageMetadata } from "@/server/seo/seo";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

type Props = {
  params: Promise<{ lang: string; id: string; releaseId: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return privatePageMetadata;
  return {
    ...privatePageMetadata,
    title: tri(lang, "Teste do Arcade", "Arcade test", "Prueba de Arcade"),
  };
}

/**
 * The owner's test of one release of their app (`arcade.md` 7), under the
 * striped test bar. Anyone but the owner gets a 404 from the layout, which
 * reads the app through the owner-only route before this page's loading
 * boundary; the page reuses that read for the bar. Fechar returns to the
 * portal's Arcade section.
 */
export default async function ArcadeTestPlayPage({ params }: Props) {
  const { lang, id, releaseId } = await params;
  // The ids and the owner were checked by the layout.
  if (!hasLocale(lang)) notFound();
  await requirePlayerSession(lang, arcadeTestHref(lang, id, releaseId));
  const [pinnedOrigin, app, account] = await Promise.all([
    readPinnedOrigin(),
    readTestApp(id),
    getNavigationAccount(),
  ]);
  return (
    <ArcadePlayer
      lang={lang}
      kind="test"
      target={releaseId}
      pinnedOrigin={pinnedOrigin}
      closeHref={arcadePortalHref(lang, id)}
      initialName={app.data?.data.name ?? null}
      initialIconUrl={app.data?.data.icon_url ?? null}
      initialAppId={id}
      displayName={account?.displayName ?? null}
    />
  );
}
