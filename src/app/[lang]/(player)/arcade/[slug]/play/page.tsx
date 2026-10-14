import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import {
  arcadePlayHref,
  arcadeStoreHref,
} from "@/features/arcade/arcade-links";
import { ArcadePlayer } from "@/features/arcade/components/player/arcade-player";
import {
  readPinnedOrigin,
  requirePlayerSession,
} from "@/features/arcade/components/player/player-page";
import type { AppPage, AppPageResponse } from "@/features/arcade/contracts";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getNavigationAccount } from "@/server/auth/session";
import { privatePageMetadata } from "@/server/seo/seo";
import { hasLocale } from "@/shared/i18n/dictionaries";

type Props = { params: Promise<{ lang: string; slug: string }> };

/** The approved listing, read once for the title and the bar. */
const readGame = cache(async (slug: string) => {
  const { data } = await settleServer(
    serverApi.get<AppPageResponse>(`/arcade/apps/${encodeURIComponent(slug)}`),
  );
  return (data?.data ?? null) as (AppPage & { app_id?: string }) | null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) return privatePageMetadata;
  const game = await readGame(slug);
  return { ...privatePageMetadata, title: game?.name ?? "Arcade" };
}

/**
 * The live player of a listed game (`arcade.md` 4.1). The bar is drawn here
 * from the approved listing, so the name is on the page before any script
 * runs; everything after Jogar is the client's.
 */
export default async function ArcadePlayPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) notFound();
  await requirePlayerSession(lang, arcadePlayHref(lang, slug));
  const [pinnedOrigin, game, account] = await Promise.all([
    readPinnedOrigin(),
    readGame(slug),
    getNavigationAccount(),
  ]);
  return (
    <ArcadePlayer
      lang={lang}
      kind="live"
      target={slug}
      pinnedOrigin={pinnedOrigin}
      closeHref={arcadeStoreHref(lang, slug)}
      initialName={game?.name ?? null}
      initialIconUrl={game?.icon_url ?? null}
      initialAppId={game?.app_id ?? null}
      displayName={account?.displayName ?? null}
    />
  );
}
