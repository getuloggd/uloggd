import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  arcadeReviewCloseHref,
  arcadeReviewHref,
  arcadeReviewItem,
} from "@/features/arcade/arcade-links";
import { ArcadePlayer } from "@/features/arcade/components/player/arcade-player";
import {
  readPinnedOrigin,
  requirePlayerSession,
} from "@/features/arcade/components/player/player-page";
import { privatePageMetadata } from "@/server/seo/seo";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

type Props = {
  params: Promise<{ lang: string; releaseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return privatePageMetadata;
  return {
    ...privatePageMetadata,
    title: tri(
      lang,
      "Revisão do Arcade",
      "Arcade review",
      "Revisión de Arcade",
    ),
  };
}

/**
 * A reviewer's play of the release they hold the claim for (`arcade.md`
 * 4.1, 10.2). The proxy pins the origin only for that reviewer, and the
 * launch refuses anyone else, so the page itself needs no more than a
 * session; the game's name arrives with the launch. Fechar returns to the
 * console's Arcade queue, open on the review named by `?item=` (a release or
 * a re-review), and the sign-in keeps that query for the way back. A
 * reviewer plays as the claim's persona, never as themselves, so the
 * consent dialog is not offered their display name.
 */
export default async function ArcadeReviewPlayPage({
  params,
  searchParams,
}: Props) {
  const { lang, releaseId } = await params;
  if (!hasLocale(lang)) notFound();
  const item = arcadeReviewItem((await searchParams).item);
  const path = arcadeReviewHref(lang, releaseId);
  await requirePlayerSession(lang, item ? `${path}?item=${item}` : path);
  const pinnedOrigin = await readPinnedOrigin();
  return (
    <ArcadePlayer
      lang={lang}
      kind="review"
      target={releaseId}
      pinnedOrigin={pinnedOrigin}
      closeHref={arcadeReviewCloseHref(lang, releaseId, item)}
      initialName={null}
      initialIconUrl={null}
      initialAppId={null}
      displayName={null}
    />
  );
}
