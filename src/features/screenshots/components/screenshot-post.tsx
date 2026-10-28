import { getMediaUrl } from "@/features/media/media-url";
import { avatarInitial } from "@/features/profile/avatar";
import type { CommentScope } from "@/features/privacy/comment-scope";
import type {
  ContentResponse,
  ScreenshotRecord,
} from "@/features/activity/content-types";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Gamepad2 } from "lucide-react";
import { ContentComments } from "@/features/comments/components/content-comments";
import { LikeButton } from "@/components/shared/like-button";
import { ShareButton } from "@/components/shared/share-button";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import { ScreenshotActions } from "./screenshot-actions";
import { ShotUnavailable, ShotViewer } from "./screenshot-lightbox";
import { ClipPlayer } from "./clip-player";
import { ShotCover, ShotRevealed, ShotRevealScope } from "./shot-reveal";
import {
  shotBodyClass,
  shotGameClass,
  shotGameCoverClass,
  shotLayoutClass,
  shotPostClass,
} from "@/features/screenshots/screenshot-classes";
import { isClip, screenshotPath } from "@/features/screenshots/screenshot-kind";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { RichText } from "@/components/shared/rich-text/rich-text";
import { RelativeTime } from "@/components/shared/relative-time";
import type { Game } from "@/integrations/igdb/igdb";
import { resolveGameCover } from "@/features/games/game-cover";
import { GameMetaLine } from "@/features/games/components/game-meta-line";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";

/**
 * A shot's page and a clip's page, which are one page with a different
 * thing at the top: the picture (`ShotViewer`, a press from the full-screen
 * viewer) or the player (`ClipPlayer`). Everything else is the same post,
 * because it is the same row: who posted it, the game, the words, the like,
 * the share, the author's menu, staff's removal and the conversation, and
 * the same covers for a spoiler and a sensitive item. The two routes
 * (`/shot/[id]`, `/clip/[id]`) read the row, send an id of the other kind on
 * to its own address, and draw this.
 */

/** A public id: ten characters of the unambiguous alphabet. */
export const SCREENSHOT_ID = /^[23456789A-HJ-NP-Za-km-z]{10}$/;

/**
 * The like and the share under a finger: 40px, the site's touch size, as the
 * header's menu and removal are, where the shared look is 32px. The like's
 * look is utilities now (reaction-classes.ts), but the share's still comes
 * from an unlayered sheet (`.content-share-action` in detail.css), which a
 * plain utility loses to, so this stays important.
 */
const touchActionClass = "pointer-coarse:min-h-10!";

/** "Shot de Celeste" or "Clip de Celeste": what the item is, by its game. */
function itemOf(clip: boolean, name: string, lang: UiLang) {
  return clip
    ? tri(lang, `Clip de ${name}`, `Clip from ${name}`, `Clip de ${name}`)
    : tri(lang, `Shot de ${name}`, `Shot from ${name}`, `Shot de ${name}`);
}

/**
 * The description's words as plain text, "" when it has none: for the
 * picture's `alt` and the page's description, which draw no Markdown. The
 * API answers them beside the description (`description_text`); an answer
 * without them (a replica on the build before) is read here, on the server.
 */
function descriptionWords(shot: ScreenshotRecord) {
  return (
    shot.description_text ?? markdownPlainText(shot.description, "caption")
  );
}

/**
 * Where an id of the wrong kind belongs (a clip asked for at `/shot/`, or a
 * shot at `/clip/`), or null when it is on its own page. A missing kind is a
 * shot, so an answer from a replica on the build before clips never sends a
 * shot away from `/shot/`.
 */
export function elsewhere(
  lang: string,
  shot: { public_id: string; kind?: ScreenshotKind | null },
  page: ScreenshotKind,
) {
  return isClip(shot) === (page === "clip") ? null : screenshotPath(lang, shot);
}

/**
 * The words a shot's or a clip's page is shared with, for its route's
 * `socialMetadata`: the title, the description, and for a clip that anybody
 * may see in the clear (public, no spoiler, not sensitive) its video, for
 * the unfurls that play one in place; every other clip unfurls as its card,
 * the poster or the cover the card draws instead. A spoiler's description
 * stays behind its cover; putting it in the meta tag would spill it into
 * search results and link previews.
 */
export function screenshotMetadata(lang: UiLang, data: ScreenshotRecord) {
  const clip = isClip(data);
  const profile = Array.isArray(data.profiles)
    ? data.profiles[0]
    : data.profiles;
  const username = profile?.username;
  const game = slugTitle(data.game_slug);
  const title = clip
    ? tri(
        lang,
        `Clip de @${username}`,
        `Clip by @${username}`,
        `Clip de @${username}`,
      )
    : tri(
        lang,
        `Shot de @${username}`,
        `Shot by @${username}`,
        `Shot de @${username}`,
      );
  const description = data.contains_spoilers
    ? clip
      ? tri(
          lang,
          `Clip com spoilers publicado por @${username}.`,
          `A spoiler clip posted by @${username}.`,
          `Un clip con spoilers publicado por @${username}.`,
        )
      : tri(
          lang,
          `Shot com spoilers publicado por @${username}.`,
          `A spoiler shot posted by @${username}.`,
          `Un shot con spoilers publicado por @${username}.`,
        )
    : // Its words, never its Markdown markers, then cut by code points so
      // an emoji is never split in half.
      Array.from(descriptionWords(data)).slice(0, 160).join("") ||
      (clip
        ? tri(
            lang,
            `Clip de ${game} publicado por @${username}.`,
            `A ${game} clip posted by @${username}.`,
            `Un clip de ${game} publicado por @${username}.`,
          )
        : tri(
            lang,
            `Shot de ${game} publicado por @${username}.`,
            `A ${game} shot posted by @${username}.`,
            `Un shot de ${game} publicado por @${username}.`,
          ));
  const video = clip ? getMediaUrl(data.video_url) : null;
  const inTheClear =
    data.visibility === "PUBLIC" && !data.contains_spoilers && !data.sensitive;
  const videos =
    video && inTheClear && /^https:\/\//.test(video)
      ? [
          {
            url: video,
            secureUrl: video,
            type: data.video_container === "mp4" ? "video/mp4" : "video/webm",
            width: data.width,
            height: data.height,
          },
        ]
      : null;
  return { title, description, videos };
}

/**
 * The share tags with a clip's video in them, when it has one to share: the
 * Open Graph block `socialMetadata` made, and `og:video` beside its card.
 */
export function withVideos(
  openGraph: Metadata["openGraph"],
  videos: ReturnType<typeof screenshotMetadata>["videos"],
): Pick<Metadata, "openGraph"> {
  return videos ? { openGraph: { ...openGraph, videos } } : {};
}

export function ScreenshotPost({
  lang,
  response,
  viewerId,
  game,
}: {
  lang: UiLang;
  response: ContentResponse<ScreenshotRecord>;
  viewerId: string | null;
  game: Game | null;
}) {
  const t = uiText(lang);
  const { data: shot, context } = response;
  const profile = Array.isArray(shot.profiles)
    ? shot.profiles[0]
    : shot.profiles;
  const clip = isClip(shot);
  const follow = context.viewer_follows;
  // A shot's picture, or a clip's poster.
  const imageUrl = getMediaUrl(shot.image_url);
  const videoUrl = clip ? getMediaUrl(shot.video_url) : null;
  // What the top of the page needs to draw anything: the picture, or the
  // video (a clip without its poster still plays).
  const mediaUrl = clip ? videoUrl : imageUrl;
  const gameName = game?.name ?? slugTitle(shot.game_slug);
  const like = context.like;
  const sensitive = Boolean(shot.sensitive);
  const covered = shot.contains_spoilers || sensitive;
  const neutralAlt = itemOf(clip, gameName, lang);
  // The description sits in the card under the game, covered or not, so the
  // page has one layout. Behind a cover it is part of what is covered: it
  // waits there (`ShotRevealed`, nothing drawn until then) and comes
  // and goes with the picture. Its Markdown is read in the caption dialect
  // (bold, italic, code, lists, mentions), drawn here on the server.
  const description = shot.description?.trim() && (
    <RichText
      text={shot.description}
      dialect="caption"
      lang={lang}
      className="text-13 leading-[1.6] text-pretty text-dim"
    />
  );
  // A spoiler alone is veiled on the picture itself (`ShotViewer`, or the
  // player's frame): blurred in its own box, so revealing it moves nothing.
  // A sensitive item's cover is the one ask when both apply, and what is
  // inside it is not veiled again.
  const spoilerVeil = shot.contains_spoilers && !sensitive;
  // Under a spoiler's veil the description is the spoiler, so a screen
  // reader gets the neutral caption instead; otherwise its words, without
  // the Markdown's markers.
  const alt = (!shot.contains_spoilers && descriptionWords(shot)) || neutralAlt;
  // A row whose file is gone still has an author, a game, a description and a
  // comment thread, and the people in that thread kept their links. Answering
  // 404 threw all of it away to report a missing file, which is the one part
  // of the page that can say so for itself. A file that is named but cannot
  // be loaded says the same, from the viewer or the player.
  const picture = !mediaUrl ? (
    <ShotUnavailable lang={lang} clip={clip} />
  ) : clip ? (
    <ClipPlayer
      url={mediaUrl}
      poster={imageUrl || null}
      width={shot.width}
      height={shot.height}
      container={shot.video_container ?? null}
      durationMs={shot.duration_ms}
      audio={
        shot.audio_codec === undefined ? undefined : shot.audio_codec !== null
      }
      alt={alt}
      lang={lang}
      spoilers={spoilerVeil}
      gated={sensitive}
    />
  ) : (
    <ShotViewer
      id={shot.public_id}
      url={mediaUrl}
      width={shot.width}
      height={shot.height}
      alt={alt}
      title={neutralAlt}
      lang={lang}
      spoilers={spoilerVeil}
    />
  );
  const gallery = `/${lang}/gallery/${profile.username}${clip ? "?kind=clips" : ""}`;
  const authorHref = `/${lang}/u/${profile.username}`;
  const authorHandle = `@${profile.username}`;
  const authorName = profile.display_name || authorHandle;

  return (
    <main
      className="social-page screenshot-page"
      data-kind={clip ? "clip" : "shot"}
      data-context-kind="screenshot"
      data-context-href={screenshotPath(lang, shot)}
    >
      {/* Two columns where there is room: the picture takes the width, and
          the card reads down the side rather than as a narrow strip under a
          much wider picture. One column below 1100px, where the card is the
          bottom of the picture's frame. */}
      <ShotRevealScope>
        <div className={shotLayoutClass}>
          <article className={shotPostClass} data-shot-part="media">
            {/* One ask: a sensitive item's cover is the only one and says it
              holds spoilers too; a spoiler alone is veiled on the picture.
              With the file gone there is no picture to veil, and the spoiler
              row asks instead. */}
            {sensitive || (spoilerVeil && !mediaUrl) ? (
              <ShotCover
                sensitive={sensitive}
                spoilers={shot.contains_spoilers}
                clip={clip}
                lang={lang}
              >
                {picture}
              </ShotCover>
            ) : (
              picture
            )}
          </article>
          <div className={shotBodyClass} data-shot-part="card">
            {/* Who posted it, when, and what can be done about it, in one row:
              the menu used to sit alone on a row of its own under the name,
              a gap between the author and the game that read as something
              missing. The name gives way first. */}
            <header className="flex min-w-0 items-center gap-2">
              {/* The name over the handle, as an opened comment has them,
                and the mark on the name's own line, a sibling of its link
                (the mark opens a dialog, and a button inside a link is
                neither): beside the whole block it stood centred on the two
                lines, under the name. The picture and the handle lead to
                the profile too, but the name is the keyboard's one stop, as
                on a journey's byline. */}
              <span className="flex min-w-0 items-center gap-2.25">
                <Link
                  href={authorHref}
                  data-ui
                  tabIndex={-1}
                  aria-hidden
                  className="relative grid size-9 flex-none place-items-center overflow-hidden rounded-full bg-inset text-12 font-semibold text-dim no-underline"
                >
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
                </Link>
                <span className="grid min-w-0 gap-0.5">
                  {/* The row carries the name's 12px, which the mark is one
                    em of: on the header it was an em of the page's 16px. */}
                  <span className="flex min-w-0 items-center gap-1.5 text-12">
                    <Link
                      href={authorHref}
                      data-ui
                      className="min-w-0 truncate rounded-4 font-semibold text-fg no-underline transition-colors duration-(--motion-quick) hover:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
                    >
                      {authorName}
                    </Link>
                    {profile.verified && (
                      <VerifiedBadge lang={lang} profileId={shot.profile_id} />
                    )}
                  </span>
                  {/* An account without a display name is its handle alone,
                    said once, on the name's line. */}
                  {authorName !== authorHandle && (
                    <Link
                      href={authorHref}
                      data-ui
                      tabIndex={-1}
                      className="min-w-0 truncate text-10 text-dim no-underline transition-colors duration-(--motion-quick) hover:text-fg"
                    >
                      {authorHandle}
                    </Link>
                  )}
                </span>
              </span>
              <span className="ml-auto flex flex-none items-center gap-1">
                <RelativeTime
                  value={shot.created_at}
                  lang={lang}
                  className="mr-1 text-10 whitespace-nowrap text-muted"
                />
                <ScreenshotActions
                  viewerId={viewerId}
                  lang={lang}
                  shot={{
                    id: shot.id,
                    publicId: shot.public_id,
                    clip,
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
                  afterRemove={gallery}
                  compact
                />
              </span>
            </header>
            {/* The game itself, not a chip with its name in it. Somebody who
              arrived at this item from a feed has no idea what it is of
              until they recognise the title; a cover answers that before the
              name is read. `screenshot-game`, its cover and its title stay
              as the specs' hooks. */}
            <div
              className={cn(
                "screenshot-game group/game transition-colors duration-(--motion-quick) hover:border-brand",
                shotGameClass,
              )}
            >
              <Link
                className={cn(
                  "screenshot-game-cover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
                  shotGameCoverClass,
                )}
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
                <small className={eyebrowClass}>
                  {clip
                    ? tri(lang, "Clip de", "Clip from", "Clip de")
                    : tri(lang, "Shot de", "Shot from", "Shot de")}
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
            {covered ? <ShotRevealed>{description}</ShotRevealed> : description}
            <footer className="flex flex-wrap items-center gap-2">
              <LikeButton
                contentType="screenshot"
                contentId={shot.id}
                count={Number(like?.like_count ?? 0)}
                liked={Boolean(like?.liked_by_viewer)}
                canLike={Boolean(viewerId)}
                lang={lang}
                className={touchActionClass}
              />
              {/* The like's partner, as on a review's and a session's page:
                the same height, edge and weight. */}
              <ShareButton
                className={cn("content-share-action", touchActionClass)}
                title={gameName}
                text={
                  clip
                    ? tri(
                        lang,
                        `Clip de ${gameName} no uloggd`,
                        `${gameName} clip on uloggd`,
                        `Clip de ${gameName} en uloggd`,
                      )
                    : tri(
                        lang,
                        `Shot de ${gameName} no uloggd`,
                        `${gameName} shot on uloggd`,
                        `Shot de ${gameName} en uloggd`,
                      )
                }
                label={t.share}
                copiedLabel={t.linkCopied}
                lang={lang}
              />
            </footer>
          </div>
        </div>
      </ShotRevealScope>
      {/* As wide as the picture and its card together. */}
      <div className="max-w-220 min-[1100px]:max-w-360">
        <ContentComments
          contentType="screenshot"
          media={clip ? "clip" : "shot"}
          contentId={shot.id}
          ownerId={shot.profile_id}
          viewerId={viewerId}
          canComment={
            Boolean(viewerId) &&
            (viewerId === shot.profile_id ||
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
