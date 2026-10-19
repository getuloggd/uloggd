import { getScreenshot } from "@/features/activity/server/content";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  SCREENSHOT_ID,
  ScreenshotPost,
  elsewhere,
  screenshotMetadata,
  withVideos,
} from "@/features/screenshots/components/screenshot-post";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import { getAuthUser } from "@/server/auth/session";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { socialMetadata } from "@/server/seo/seo";

type Props = { params: Promise<{ lang: string; id: string }> };

/**
 * A shot's page. A clip's id asked for here is sent to `/clip/<id>` with a
 * temporary redirect, from the metadata as well as the page, so a crawler
 * that reads the head alone is sent on too. Not a permanent one, though the
 * id is the clip's for good (a clip's kind is fixed once it exists): while
 * the replicas are replaced, an answer from one that knows no kind sends
 * every id from `/clip/` to here, and a permanent redirect a browser kept
 * from that moment would outlive it. The sitemap and every link on the site
 * name an item's own address, so the redirect is only met by a link written
 * without the kind (docs/architecture/frontend-styling.md, "The Galeria").
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, id } = await params;
  if (!hasLocale(lang) || !SCREENSHOT_ID.test(id)) return {};
  const data = (await getScreenshot(id))?.data;
  if (!data || data.deleted_at) return {};
  const moved = elsewhere(lang, data, "shot");
  if (moved) redirect(moved);
  const { title, description, videos } = screenshotMetadata(lang, data);
  const social = socialMetadata({
    lang,
    path: `/shot/${data.public_id}`,
    title,
    description,
    type: "article",
    // The card beside this page (opengraph-image.tsx) answers.
    image: null,
    largeImage: true,
  });
  return {
    title,
    description,
    ...social,
    ...withVideos(social.openGraph, videos),
  };
}

export default async function ScreenshotPage({ params }: Props) {
  const { lang, id } = await params;
  if (!hasLocale(lang) || !SCREENSHOT_ID.test(id)) notFound();
  const [response, user] = await Promise.all([
    getScreenshot(id),
    getAuthUser(),
  ]);
  if (!response) notFound();
  const profile = Array.isArray(response.data.profiles)
    ? response.data.profiles[0]
    : response.data.profiles;
  if (!profile?.username) notFound();
  const moved = elsewhere(lang, response.data, "shot");
  if (moved) redirect(moved);
  const games = await getGamesForRows([response.data]);
  return (
    <ScreenshotPost
      lang={lang}
      response={response}
      viewerId={user?.id ?? null}
      game={games[0] ?? null}
    />
  );
}
