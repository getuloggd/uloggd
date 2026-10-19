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
 * A clip's page: the player at the top, then the same post a shot's page
 * draws (`ScreenshotPost`). A shot's id asked for here is sent to
 * `/shot/<id>`, temporarily, as `/shot/` sends a clip's here (the reasons
 * are beside that page). So is any id while the API answers from a replica
 * on the build before clips, which knows no kind: every row is a shot
 * there, and a shot's page draws a clip's poster as its picture.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, id } = await params;
  if (!hasLocale(lang) || !SCREENSHOT_ID.test(id)) return {};
  const data = (await getScreenshot(id))?.data;
  if (!data || data.deleted_at) return {};
  const moved = elsewhere(lang, data, "clip");
  if (moved) redirect(moved);
  const { title, description, videos } = screenshotMetadata(lang, data);
  const social = socialMetadata({
    lang,
    path: `/clip/${data.public_id}`,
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

export default async function ClipPage({ params }: Props) {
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
  const moved = elsewhere(lang, response.data, "clip");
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
