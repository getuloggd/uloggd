import { getMediaUrl } from "@/features/media/media-url";
import { getEntry } from "@/features/activity/server/content";
import { avatarInitial } from "@/features/profile/avatar";
import type { CommentScope } from "@/features/privacy/comment-scope";
import { calendarFormatter } from "@/shared/utils/dates";
import { playtime } from "@/features/play/playtime";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { CalendarDays, Clock3, Flag, Gamepad2, Map, Play } from "lucide-react";
import { notFound, permanentRedirect } from "next/navigation";
import { ActivityEntryActions } from "@/features/activity/components/activity-entry-actions";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { ReportAction } from "@/features/moderation/components/report-action";
import type { SocialEntry } from "@/features/activity/types";
import { ContentComments } from "@/features/comments/components/content-comments";
import { RelativeTime } from "@/components/shared/relative-time";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { LikeButton } from "@/components/shared/like-button";
import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
import { ShareButton } from "@/components/shared/share-button";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import { JournalGallery } from "@/features/journal/components/journal-gallery";
import { PlayTimeline } from "@/features/play/components/play-timeline";
import { SpoilerCover } from "@/components/shared/spoiler-cover";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import { formatEntryTime } from "@/features/journal/journal-entry";
import { getAuthUser } from "@/server/auth/session";
import { tri, uiText } from "@/shared/i18n/ui-text";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { socialMetadata } from "@/server/seo/seo";
import { contentKey } from "@/shared/utils/public-id";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";
import { slugTitle } from "@/shared/utils/slug-title";

type Props = { params: Promise<{ lang: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, id } = await params;
  const key = contentKey(id);
  if (!hasLocale(lang) || !key) return {};
  const entry = (await getEntry(id))?.data;
  if (!entry) return {};
  const profile = Array.isArray(entry.profiles)
    ? entry.profiles[0]
    : entry.profiles;
  const game = (await getGamesForRows([entry]))[0];
  const gameName = game?.name ?? slugTitle(entry.game_slug);
  const title = tri(
    lang,
    `${gameName} no diário de @${profile?.username}`,
    `${gameName} in @${profile?.username}'s journal`,
    `${gameName} en el diario de @${profile?.username}`,
  );
  // The note's words as its page reads them, never its Markdown: the cut
  // comes after, so it cannot leave a marker open.
  const description = entry.contains_spoilers
    ? tri(
        lang,
        `Registro com spoilers de ${gameName}.`,
        `A journal entry with spoilers for ${gameName}.`,
        `Una entrada con spoilers de ${gameName}.`,
      )
    : markdownPlainText(entry.note, "note").slice(0, 160) ||
      tri(
        lang,
        `Sessão de ${gameName} registrada no uloggd.`,
        `A ${gameName} play session logged on uloggd.`,
        `Una sesión de ${gameName} registrada en uloggd.`,
      );
  return {
    title,
    description,
    ...socialMetadata({
      lang,
      path: `/entry/${entry.public_id}`,
      title,
      description,
      type: "article",
      // The card beside this page (opengraph-image.tsx) answers. It used to
      // be the game's raw cover whenever there was one, a portrait picture
      // previewers crop to a strip, and the session's own card was never
      // seen.
      image: null,
    }),
  };
}

export default async function DiaryEntryPage({ params }: Props) {
  const { lang, id } = await params;
  const key = contentKey(id);
  if (!hasLocale(lang) || !key) notFound();
  const [response, user] = await Promise.all([getEntry(id), getAuthUser()]);
  if (!response) notFound();
  const { data: entry, context } = response;
  if (key[0] === "id") permanentRedirect(`/${lang}/entry/${entry.public_id}`);
  const profile = Array.isArray(entry.profiles)
    ? entry.profiles[0]
    : entry.profiles;
  if (!profile) notFound();
  const games = await getGamesForRows([entry]);
  const follow = context.viewer_follows;
  const images = response.images ?? [];
  const events = response.events ?? [];
  const game = games[0];
  const journey = Array.isArray(entry.journeys)
    ? entry.journeys[0]
    : entry.journeys;
  const like = context.like;
  const t = uiText(lang);
  const isOwner = user?.id === entry.profile_id;
  const playedDate = calendarFormatter(lang, "long");
  const canComment =
    Boolean(user) &&
    (user?.id === entry.profile_id ||
      ((profile.content_comment_scope === "EVERYONE" ||
        (profile.content_comment_scope === "FOLLOWERS" && Boolean(follow))) &&
        (entry.comments_scope === "EVERYONE" ||
          (entry.comments_scope === "FOLLOWERS" && Boolean(follow)))));
  const activityEntry: SocialEntry = {
    id: entry.id,
    publicId: entry.public_id,
    kind: "diary",
    profileId: entry.profile_id,
    profile,
    igdbId: entry.igdb_id,
    gameSlug: entry.game_slug,
    game: game ?? null,
    playedOn: entry.played_on,
    endedOn: entry.ended_on,
    startedAt: entry.started_at,
    minutes: entry.minutes,
    content: entry.note,
    marksStart: entry.marks_start,
    marksFinish: entry.marks_finish,
    journeyId: entry.journey_id,
    journeyTitle: journey?.title ?? null,
    journeyPublicId: journey?.public_id ?? null,
    spoilers: entry.contains_spoilers,
    visibility: entry.visibility,
    commentsScope: entry.comments_scope,
    createdAt: entry.created_at,
    updatedAt: entry.updated_at,
  };
  return (
    <main className="social-page diary-entry-page">
      <article className="review-page-card diary-entry-card">
        <header className="review-page-header">
          <Link
            className="review-page-cover"
            href={`/${lang}/game/${entry.game_slug}`}
          >
            {game?.coverUrl && (
              <Image src={game.coverUrl} alt="" fill sizes="96px" />
            )}
          </Link>
          <div className="review-page-identity">
            <span className={eyebrowClass}>
              {tri(lang, "Sessão", "Session", "Sesión")}
            </span>
            <h1>
              {playedDate.format(new Date(`${entry.played_on}T00:00:00Z`))}
            </h1>
            <Link
              className="diary-entry-game"
              href={`/${lang}/game/${entry.game_slug}`}
            >
              <Gamepad2 size={13} /> {game?.name ?? slugTitle(entry.game_slug)}
            </Link>
            <div className="review-page-byline">
              <Link
                href={`/${lang}/u/${profile.username}`}
                className="review-page-avatar"
              >
                {profile.avatar_url ? (
                  <Image
                    src={getMediaUrl(profile.avatar_url)}
                    alt=""
                    fill
                    sizes="28px"
                    unoptimized
                  />
                ) : (
                  avatarInitial(profile)
                )}
              </Link>
              <Link href={`/${lang}/u/${profile.username}`}>
                <strong>
                  {profile.display_name || `@${profile.username}`}
                </strong>
              </Link>
              {profile.verified && (
                <VerifiedBadge lang={lang} profileId={entry.profile_id} />
              )}
              <RelativeTime value={entry.created_at} lang={lang} />
            </div>
            <div className="review-page-verdict">
              {entry.ended_on && (
                <span>
                  <CalendarDays size={13} />
                  {playedDate.format(
                    new Date(`${entry.played_on}T00:00:00Z`),
                  )}{" "}
                  – {playedDate.format(new Date(`${entry.ended_on}T00:00:00Z`))}
                </span>
              )}
              {entry.started_at && (
                <span>
                  <Clock3 size={13} /> {formatEntryTime(entry.started_at, lang)}
                </span>
              )}
              {entry.minutes ? (
                <span>
                  <Clock3 size={13} /> {playtime(entry.minutes)}
                </span>
              ) : null}
              {entry.marks_start && (
                <span>
                  <Play size={12} fill="currentColor" />
                  {t.start}
                </span>
              )}
              {entry.marks_finish && (
                <span>
                  <Flag size={12} fill="currentColor" />
                  {t.finish}
                </span>
              )}
              {journey?.public_id && (
                <Link
                  className="review-page-journey"
                  href={`/${lang}/journal/${journey.public_id}`}
                >
                  <Map size={13} /> {journey.title}
                </Link>
              )}
            </div>
          </div>
        </header>
        {/* Journal notes render through the same restricted markdown as review
            bodies. They used to be plain text, so a pasted image link sat there
            as literal characters. */}
        {entry.note &&
          (entry.contains_spoilers ? (
            <SpoilerCover
              kind="session"
              lang={lang}
              size="page"
              className="review-page-content diary-entry-note"
            >
              <MarkdownContent
                content={entry.note}
                lang={lang}
                variant="review"
              />
            </SpoilerCover>
          ) : (
            <div className="review-page-content diary-entry-note">
              <MarkdownContent
                content={entry.note}
                lang={lang}
                variant="review"
              />
            </div>
          ))}
        {/* The playlog before the pictures: it is the spine of the session,
            and the gallery is what was taken during it. */}
        <PlayTimeline
          events={events}
          lang={lang}
          // A clip previews under the pointer only in a session marked
          // neither way, and then only a clip marked neither way itself:
          // the timeline reads each moment's own marks, and veils a marked
          // picture.
          previews={!entry.contains_spoilers && !entry.sensitive}
        />
        <JournalGallery
          images={images}
          lang={lang}
          spoilers={entry.contains_spoilers}
          sensitive={Boolean(entry.sensitive)}
          className="diary-entry-gallery"
        />
        <footer className="review-page-footer">
          <LikeButton
            contentType="diary"
            contentId={entry.id}
            count={Number(like?.like_count ?? 0)}
            liked={Boolean(like?.liked_by_viewer)}
            canLike={Boolean(user)}
            lang={lang}
          />
          <ShareButton
            className="content-share-action"
            title={game?.name ?? slugTitle(entry.game_slug)}
            text={tri(
              lang,
              `Sessão de ${game?.name ?? slugTitle(entry.game_slug)} por @${profile.username}`,
              `${game?.name ?? slugTitle(entry.game_slug)} session by @${profile.username}`,
              `Sesión de ${game?.name ?? slugTitle(entry.game_slug)} por @${profile.username}`,
            )}
            label={t.share}
            copiedLabel={t.linkCopied}
            lang={lang}
          />
          {/* A reader's action, beside the share: it draws itself only for
              somebody signed in who did not write it. */}
          {profile.username && (
            <ReportAction
              kind="DIARY"
              id={entry.id}
              username={profile.username}
              authorId={entry.profile_id}
              lang={lang}
            />
          )}
          <span className="activity-entry-tools">
            {isOwner && (
              <ActivityEntryActions
                entry={activityEntry}
                lang={lang}
                afterDelete={
                  journey?.public_id
                    ? `/${lang}/journal/${journey.public_id}`
                    : `/${lang}/game/${entry.game_slug}`
                }
              />
            )}
            <StaffRemove
              kind="DIARY"
              id={entry.id}
              lang={lang}
              authorId={entry.profile_id}
              afterRemove={`/${lang}/game/${entry.game_slug}`}
            />
          </span>
        </footer>
      </article>
      <ContentComments
        contentType="diary"
        contentId={entry.id}
        ownerId={entry.profile_id}
        viewerId={user?.id ?? null}
        canComment={canComment}
        commentsScope={entry.comments_scope as CommentScope}
        lang={lang}
      />
    </main>
  );
}
