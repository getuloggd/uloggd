import { getMediaUrl } from "@/features/media/media-url";
import { getScreenshot } from "@/features/activity/server/content";
import { avatarInitial } from "@/features/profile/avatar";
import type { CommentScope } from "@/features/privacy/comment-scope";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Gamepad2, ImageOff } from "lucide-react";
import { notFound } from "next/navigation";
import { ContentComments } from "@/features/comments/components/content-comments";
import { LikeButton } from "@/components/shared/like-button";
import { ShareButton } from "@/components/shared/share-button";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import { ProfileLevelBadge } from "@/features/profile/components/profile-level-badge";
import { SensitiveCover } from "@/components/shared/sensitive-cover";
import { SpoilerCover } from "@/components/shared/spoiler-cover";
import { ScreenshotActions } from "@/features/screenshots/components/screenshot-actions";
import { ShotViewer } from "@/features/screenshots/components/screenshot-lightbox";
import {
  shotBodyClass,
  shotLayoutClass,
  shotPostClass,
} from "@/features/screenshots/screenshot-classes";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { MentionText } from "@/features/comments/components/mention-text";
import { RelativeTime } from "@/components/shared/relative-time";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import { resolveGameCover } from "@/features/games/game-cover";
import { GameMetaLine } from "@/features/games/components/game-meta-line";
import { getAuthUser } from "@/server/auth/session";
import { tri, uiText } from "@/shared/i18n/ui-text";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { socialMetadata } from "@/server/seo/seo";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";

type Props = { params: Promise<{ lang: string; id: string }> };

/**
 * The like and the share under a finger: 40px, the site's touch size, as the
 * header's menu and removal are, where the shared look is 32px. Important
 * because that look still comes from unlayered sheets (content-actions.css,
 * detail.css), which a plain utility loses to.
 */
const touchActionClass = "pointer-coarse:min-h-10!";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, id } = await params;
  if (!hasLocale(lang) || !/^[23456789A-HJ-NP-Za-km-z]{10}$/.test(id))
    return {};
  const data = (await getScreenshot(id))?.data;
  if (!data || data.deleted_at) return {};
  const profile = Array.isArray(data.profiles)
    ? data.profiles[0]
    : data.profiles;
  const title = tri(
    lang,
    `Captura de @${profile?.username}`,
    `Screenshot by @${profile?.username}`,
    `Captura de @${profile?.username}`,
  );
  const description = data.contains_spoilers
    ? tri(
        lang,
        `Captura com spoilers publicada por @${profile?.username}.`,
        `A spoiler screenshot published by @${profile?.username}.`,
        `Una captura con spoilers publicada por @${profile?.username}.`,
      )
    : data.description?.slice(0, 160) ||
      tri(
        lang,
        `Captura de ${slugTitle(data.game_slug)} publicada por @${profile?.username}.`,
        `A ${slugTitle(data.game_slug)} screenshot published by @${profile?.username}.`,
        `Una captura de ${slugTitle(data.game_slug)} publicada por @${profile?.username}.`,
      );
  // The description of a spoiler shot stays behind the gate; putting it in the
  // meta tag would spill it into search results and link previews.
  return {
    title,
    description,
    ...socialMetadata({
      lang,
      path: `/shot/${data.public_id}`,
      title,
      description,
      type: "article",
      image: null,
      largeImage: true,
    }),
  };
}

export default async function ScreenshotPage({ params }: Props) {
  const { lang, id } = await params;
  if (!hasLocale(lang) || !/^[23456789A-HJ-NP-Za-km-z]{10}$/.test(id))
    notFound();
  const t = uiText(lang);
  const [response, user] = await Promise.all([
    getScreenshot(id),
    getAuthUser(),
  ]);
  if (!response) notFound();
  const { data: shot, context } = response;
  const profile = Array.isArray(shot.profiles)
    ? shot.profiles[0]
    : shot.profiles;
  const standing = context.standing;
  if (!profile?.username) notFound();
  const games = await getGamesForRows([shot]);
  const follow = context.viewer_follows;
  const imageUrl = getMediaUrl(shot.image_url);
  const game = games[0] ?? null;
  const gameName = game?.name ?? slugTitle(shot.game_slug);
  const like = context.like;
  const sensitive = Boolean(shot.sensitive);
  const covered = shot.contains_spoilers || sensitive;
  const neutralAlt = tri(
    lang,
    `Captura de ${gameName}`,
    `Screenshot from ${gameName}`,
    `Captura de ${gameName}`,
  );
  // Behind a cover the description is part of what is covered: it waits
  // under the picture, revealed with it, rather than in the card beside it.
  const coveredDescription = covered && shot.description && (
    <p className="m-0 border-t border-line px-3.5 py-4 text-13 leading-[1.6] whitespace-pre-wrap text-dim sm:px-4.5">
      <MentionText text={shot.description} lang={lang} />
    </p>
  );
  // A spoiler alone is veiled on the picture itself (`ShotViewer`): blurred
  // in its own box, so revealing it moves nothing. A sensitive capture's
  // cover is the one ask when both apply, and the picture inside it is not
  // veiled again.
  const spoilerVeil = shot.contains_spoilers && !sensitive;
  // A row whose file is gone still has an author, a game, a description and a
  // comment thread, and the people in that thread kept their links. Answering
  // 404 threw all of it away to report a missing picture, which is the one part
  // of the page that can say so for itself.
  const picture = !imageUrl ? (
    <div className="grid min-h-60 place-content-center justify-items-center gap-2 bg-page p-6 text-center text-12 text-muted">
      <ImageOff size={22} aria-hidden />
      <p className="m-0">
        {tri(
          lang,
          "Esta imagem não está mais disponível.",
          "This image is no longer available.",
          "Esta imagen ya no está disponible.",
        )}
      </p>
    </div>
  ) : (
    <ShotViewer
      id={shot.public_id}
      url={imageUrl}
      width={shot.width}
      height={shot.height}
      alt={
        // Under a spoiler's veil the description is the spoiler, so a screen
        // reader gets the neutral caption instead.
        (!shot.contains_spoilers && shot.description) || neutralAlt
      }
      title={neutralAlt}
      lang={lang}
      spoilers={spoilerVeil}
      covered={spoilerVeil ? coveredDescription : undefined}
    />
  );
  // The cover's row sits inside the frame, with the frame's own margin; once
  // it is open the picture runs to the frame's edges, as it does uncovered.
  const coverClass =
    "m-0 [&>summary]:m-3 sm:[&>summary]:m-4 [&[open]>summary]:mb-2.5";

  return (
    <main
      className="social-page screenshot-page"
      data-context-kind="screenshot"
      data-context-href={`/${lang}/shot/${shot.public_id}`}
    >
      {/* Two columns where there is room: the picture takes the width, and
          the card reads down the side rather than as a narrow strip under a
          much wider picture. One column below 1100px, where the card is the
          bottom of the picture's frame. */}
      <div className={shotLayoutClass}>
        <article className={shotPostClass}>
          {/* One ask: a sensitive capture's cover is the only one and says
              it holds spoilers too; a spoiler alone is veiled on the picture.
              With the file gone there is no picture to veil, and the words
              wait behind the spoiler cover instead. */}
          {sensitive ? (
            <SensitiveCover
              sensitive
              spoilers={shot.contains_spoilers}
              lang={lang}
              size="page"
              className={coverClass}
            >
              {picture}
              {coveredDescription}
            </SensitiveCover>
          ) : spoilerVeil && !imageUrl ? (
            <SpoilerCover
              kind="screenshot"
              lang={lang}
              size="page"
              className={coverClass}
            >
              {picture}
              {coveredDescription}
            </SpoilerCover>
          ) : (
            picture
          )}
        </article>
        <div className={shotBodyClass}>
          {/* Who posted it, when, and what can be done about it, in one row:
              the menu used to sit alone on a row of its own under the name,
              a gap between the author and the game that read as something
              missing. The name gives way first. */}
          <header className="flex min-w-0 items-center gap-2">
            <Link
              href={`/${lang}/u/${profile.username}`}
              data-ui
              className="group/author flex min-w-0 items-center gap-2.25 rounded-8 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
            >
              <span className="relative grid size-9 flex-none place-items-center overflow-hidden rounded-full bg-inset text-12 font-semibold text-dim">
                {profile.avatar_url ? (
                  <Image
                    src={getMediaUrl(profile.avatar_url)}
                    alt=""
                    fill
                    sizes="36px"
                    unoptimized
                    className="object-cover"
                  />
                ) : (
                  avatarInitial(profile)
                )}
              </span>
              <span className="grid min-w-0 gap-0.5">
                <strong className="truncate text-12 font-semibold text-fg transition-colors duration-(--motion-quick) group-hover/author:text-brand-bright">
                  {profile.display_name || `@${profile.username}`}
                </strong>
                <small className="truncate text-10 text-dim">
                  @{profile.username}
                </small>
              </span>
            </Link>
            {/* Beside the name and never inside the link: both of these
                open something of their own, and a button inside a link is
                neither. */}
            <span className="flex flex-none items-center gap-1.5">
              {standing && (
                <ProfileLevelBadge lang={lang} standing={standing} />
              )}
              {profile.verified && (
                <VerifiedBadge lang={lang} profileId={shot.profile_id} />
              )}
            </span>
            <span className="ml-auto flex flex-none items-center gap-1">
              <RelativeTime
                value={shot.created_at}
                lang={lang}
                className="mr-1 text-10 whitespace-nowrap text-muted"
              />
              <ScreenshotActions
                viewerId={user?.id ?? null}
                lang={lang}
                shot={{
                  id: shot.id,
                  publicId: shot.public_id,
                  ownerId: shot.profile_id,
                  ownerUsername: profile.username,
                  description: shot.description ?? "",
                  spoilers: shot.contains_spoilers,
                  sensitive,
                  commentsScope: shot.comments_scope as CommentScope,
                  visibility: shot.visibility,
                }}
              />
              <StaffRemove
                kind="SCREENSHOT"
                id={shot.id}
                lang={lang}
                authorId={shot.profile_id}
                afterRemove={`/${lang}/shots/${profile.username}`}
                compact
              />
            </span>
          </header>
          {/* The game itself, not a chip with its name in it. Somebody who
              arrived at this picture from a feed has no idea what it is a
              picture of until they recognise the title; a cover answers that
              before the name is read. `screenshot-game`, its cover and its
              title stay as the specs' hooks. */}
          <div className="screenshot-game group/game grid grid-cols-[52px_minmax(0,1fr)] items-center gap-3 rounded-11 border border-edge bg-inset p-2.25 transition-colors duration-(--motion-quick) hover:border-brand">
            <Link
              className="screenshot-game-cover relative grid aspect-3/4 place-items-center overflow-hidden rounded-7 bg-page text-muted focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
              data-ui
              href={`/${lang}/game/${shot.game_slug}`}
              aria-label={tri(
                lang,
                `Abrir ${gameName}`,
                `Open ${gameName}`,
                `Abrir ${gameName}`,
              )}
            >
              {game ? (
                <Image
                  src={resolveGameCover(game.coverUrl, null)}
                  alt=""
                  fill
                  sizes="52px"
                  unoptimized
                  className="object-cover"
                />
              ) : (
                <Gamepad2 size={16} aria-hidden />
              )}
            </Link>
            <span className="grid min-w-0 gap-0.5">
              <small className="text-10 font-semibold tracking-[0.04em] text-brand-bright uppercase">
                {tri(lang, "Captura de", "Screenshot from", "Captura de")}
              </small>
              <strong className="min-w-0 truncate text-13 font-[620] text-fg">
                <Link
                  className="screenshot-game-title rounded-4 transition-colors duration-(--motion-quick) group-hover/game:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
                  data-ui
                  href={`/${lang}/game/${shot.game_slug}`}
                >
                  {gameName}
                </Link>
              </strong>
              {game && (
                <small className="text-10 text-muted">
                  <GameMetaLine game={game} lang={lang} />
                </small>
              )}
            </span>
          </div>
          {shot.description && !covered && (
            <p className="m-0 text-13 leading-[1.6] text-pretty whitespace-pre-wrap text-dim">
              <MentionText text={shot.description} lang={lang} />
            </p>
          )}
          <footer className="flex flex-wrap items-center gap-2">
            <LikeButton
              contentType="screenshot"
              contentId={shot.id}
              count={Number(like?.like_count ?? 0)}
              liked={Boolean(like?.liked_by_viewer)}
              canLike={Boolean(user)}
              lang={lang}
              className={touchActionClass}
            />
            {/* The like's partner, as on a review's and a session's page:
                the same height, edge and weight. */}
            <ShareButton
              className={cn("content-share-action", touchActionClass)}
              title={gameName}
              text={tri(
                lang,
                `Captura de ${gameName} no uloggd`,
                `${gameName} screenshot on uloggd`,
                `Captura de ${gameName} en uloggd`,
              )}
              label={t.share}
              copiedLabel={t.linkCopied}
              lang={lang}
            />
          </footer>
        </div>
      </div>
      {/* As wide as the picture and its card together. */}
      <div className="max-w-220 min-[1100px]:max-w-360">
        <ContentComments
          contentType="screenshot"
          contentId={shot.id}
          ownerId={shot.profile_id}
          viewerId={user?.id ?? null}
          canComment={
            Boolean(user) &&
            (user?.id === shot.profile_id ||
              ((profile.content_comment_scope === "EVERYONE" ||
                (profile.content_comment_scope === "FOLLOWERS" &&
                  Boolean(follow))) &&
                (shot.comments_scope === "EVERYONE" ||
                  (shot.comments_scope === "FOLLOWERS" && Boolean(follow)))))
          }
          commentsScope={shot.comments_scope as CommentScope}
          lang={lang}
        />
      </div>
    </main>
  );
}
