import { getMediaUrl } from "@/features/media/media-url";
import { getReview } from "@/features/activity/server/content";
import { avatarInitial } from "@/features/profile/avatar";
import { calendarFormatter } from "@/shared/utils/dates";
import {
  formatRating,
  ratingOutOfFive,
} from "@/features/reviews/review-rating";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  CalendarDays,
  Check,
  Gamepad2,
  Map,
  RotateCcw,
  Star,
  Trophy,
  X,
} from "lucide-react";
import { notFound, permanentRedirect } from "next/navigation";
import { ActivityEntryActions } from "@/features/activity/components/activity-entry-actions";
import type { SocialEntry } from "@/features/activity/types";
import { LikeButton } from "@/components/shared/like-button";
import { ShareButton } from "@/components/shared/share-button";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import { RelativeTime } from "@/components/shared/relative-time";
import { resolveGameCover } from "@/features/games/game-cover";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import { ContentComments } from "@/features/comments/components/content-comments";
import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
import { SpoilerCover } from "@/components/shared/spoiler-cover";
import { RichText } from "@/components/shared/rich-text/rich-text";
import { getAuthUser } from "@/server/auth/session";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { ReportAction } from "@/features/moderation/components/report-action";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri, uiText } from "@/shared/i18n/ui-text";
import { jsonLd, socialMetadata, SITE_URL } from "@/server/seo/seo";
import { contentKey } from "@/shared/utils/public-id";
import type { CommentScope } from "@/features/privacy/comment-scope";
import { slugTitle } from "@/shared/utils/slug-title";
import { reviewPlainText } from "@/features/reviews/review-excerpt";

type Props = { params: Promise<{ lang: string; id: string }> };
type RatingMode = NonNullable<SocialEntry["ratingMode"]>;
type Aspect = {
  label: string;
  rating: number;
  note?: string | null;
  custom?: boolean;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, id } = await params;
  const key = contentKey(id);
  if (!hasLocale(lang) || !key) return {};
  const review = (await getReview(id))?.data;
  if (!review) return {};
  const owner = Array.isArray(review.profiles)
    ? review.profiles[0]
    : review.profiles;
  const title =
    review.title ||
    tri(
      lang,
      `Avaliação de @${owner?.username}`,
      `Review by @${owner?.username}`,
      `Reseña de @${owner?.username}`,
    );
  const description = review.contains_spoilers
    ? tri(
        lang,
        `Avaliação com spoilers publicada por @${owner?.username}.`,
        `A spoiler review published by @${owner?.username}.`,
        `Una reseña con spoilers publicada por @${owner?.username}.`,
      )
    : reviewPlainText(review.content, 160) ||
      tri(
        lang,
        `Avaliação de ${slugTitle(review.game_slug)} publicada por @${owner?.username}.`,
        `A review of ${slugTitle(review.game_slug)} published by @${owner?.username}.`,
        `Una reseña de ${slugTitle(review.game_slug)} publicada por @${owner?.username}.`,
      );
  return {
    title,
    description,
    ...socialMetadata({
      lang,
      path: `/review/${review.public_id}`,
      title,
      description,
      type: "article",
      image: null,
      largeImage: true,
    }),
  };
}

export default async function ReviewPage({ params }: Props) {
  const { lang, id } = await params;
  const key = contentKey(id);
  if (!hasLocale(lang) || !key) notFound();
  const [response, user] = await Promise.all([getReview(id), getAuthUser()]);
  if (!response) notFound();
  const { data: review, context } = response;
  if (key[0] === "id") permanentRedirect(`/${lang}/review/${review.public_id}`);
  const profile = Array.isArray(review.profiles)
    ? review.profiles[0]
    : review.profiles;
  if (!profile?.username) notFound();
  const t = uiText(lang);
  const isOwner = user?.id === review.profile_id;

  const games = await getGamesForRows([review]);
  const customCovers = context.covers;
  const viewerPreference = { custom_cover_scope: context.custom_cover_scope };
  const follow = context.viewer_follows;
  const game = games[0] ?? null;
  const gameName = game?.name ?? slugTitle(review.game_slug);
  const coverOwner =
    viewerPreference?.custom_cover_scope === "EVERYONE"
      ? review.profile_id
      : user?.id;
  const customCover = customCovers?.find(
    (cover) => cover.profile_id === coverOwner,
  );
  const coverUrl = game
    ? resolveGameCover(game.coverUrl, customCover?.custom_cover_url)
    : null;
  const likeState = context.like;

  const journeyJoin = Array.isArray(review.journeys)
    ? review.journeys[0]
    : review.journeys;
  const journeyTitle = journeyJoin?.title ?? null;
  const journeyPublicId = journeyJoin?.public_id ?? null;
  const ratingMode = (review.rating_mode ?? "stars_5") as RatingMode;
  const aspects = (review.aspect_ratings ?? []) as Aspect[];
  const playedDate = calendarFormatter(lang);
  // Two rules decide who may comment, and both apply, as on a screenshot or
  // a diary entry: the author's, for everything they post, and this review's
  // own (set in the review editor; the database enforces both). Gating on the
  // author's alone showed the box on a review closed to comments, and the
  // post then failed.
  const allows = (scope: CommentScope) =>
    scope === "EVERYONE" || (scope === "FOLLOWERS" && Boolean(follow));
  const authorScope = profile.content_comment_scope ?? "EVERYONE";
  const reviewScope = review.comments_scope ?? "EVERYONE";
  const canComment =
    Boolean(user) && (isOwner || (allows(authorScope) && allows(reviewScope)));
  // The notice under a closed box describes whichever rule is stricter.
  const commentsScope: CommentScope =
    authorScope === "NOBODY" || reviewScope === "NOBODY"
      ? "NOBODY"
      : authorScope === "FOLLOWERS" || reviewScope === "FOLLOWERS"
        ? "FOLLOWERS"
        : "EVERYONE";
  const edited =
    new Date(review.updated_at).getTime() -
      new Date(review.created_at).getTime() >
    1000;

  const entry: SocialEntry = {
    id: review.id,
    publicId: review.public_id,
    kind: "review",
    profileId: review.profile_id,
    profile,
    igdbId: review.igdb_id,
    gameSlug: review.game_slug,
    game: game ? { ...game, coverUrl: coverUrl ?? game.coverUrl } : null,
    rating: typeof review.rating === "number" ? review.rating : undefined,
    ratingMode,
    recommended: review.recommended,
    title: review.title,
    aspects,
    mastered: Boolean(review.mastered),
    replay: Boolean(review.replay),
    platform: review.platform,
    startedOn: review.started_on,
    finishedOn: review.finished_on,
    content: review.content,
    journeyId: review.journey_id,
    journeyTitle,
    journeyPublicId,
    spoilers: Boolean(review.contains_spoilers),
    visibility: review.visibility,
    createdAt: review.created_at,
    updatedAt: review.updated_at,
  };

  return (
    <main className="social-page review-page">
      {/* A review with a rating is the one thing here a search engine can show
          as more than a blue link. Only emitted for a public review with a
          rating: describing a followers-only post to a crawler would be
          publishing it, and a Review without reviewRating is ignored anyway. */}
      {review.visibility === "PUBLIC" && typeof review.rating === "number" && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={jsonLd({
            "@context": "https://schema.org",
            "@type": "Review",
            "@id": `${SITE_URL}/${lang}/review/${review.public_id}`,
            url: `${SITE_URL}/${lang}/review/${review.public_id}`,
            name: review.title || undefined,
            datePublished: review.created_at,
            dateModified: review.updated_at ?? undefined,
            inLanguage: lang,
            // Spoiler text stays out: the flag exists so the words are not read
            // before someone chooses to, and a search snippet is not a choice.
            // The same for the spoilers inside an unflagged review (`||...||`,
            // `<spoiler>`), left out of its words read as plain text; it was
            // the raw Markdown, spoilers and marks and all.
            reviewBody: review.contains_spoilers
              ? undefined
              : reviewPlainText(review.content) || undefined,
            author: {
              "@type": "Person",
              name: profile?.display_name || `@${profile?.username}`,
              url: `${SITE_URL}/${lang}/u/${profile?.username}`,
            },
            itemReviewed: {
              "@type": "VideoGame",
              name: game?.name ?? slugTitle(review.game_slug),
              url: `${SITE_URL}/${lang}/game/${review.game_slug}`,
              image: game?.coverUrl ?? undefined,
            },
            reviewRating: {
              "@type": "Rating",
              // Normalised to a five-point scale regardless of the scale the
              // author writes in, since the schema needs one consistent range.
              ratingValue: ratingOutOfFive(review.rating),
              bestRating: 5,
              worstRating: 0,
            },
            publisher: { "@id": `${SITE_URL}/#organization` },
          })}
        />
      )}

      <article className="review-page-card">
        <header className="review-page-header">
          <Link
            className="review-page-cover"
            href={`/${lang}/game/${review.game_slug}`}
          >
            {coverUrl && <Image src={coverUrl} alt="" fill sizes="120px" />}
          </Link>
          <div className="review-page-identity">
            <h1>
              {review.title ||
                tri(
                  lang,
                  `Avaliação de ${gameName}`,
                  `${gameName} review`,
                  `Reseña de ${gameName}`,
                )}
            </h1>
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
                <VerifiedBadge lang={lang} profileId={review.profile_id} />
              )}
              <RelativeTime value={review.created_at} lang={lang}>
                {edited && (
                  <small className="activity-edited">
                    {" "}
                    · {tri(lang, "editada", "edited", "editada")}
                  </small>
                )}
              </RelativeTime>
            </div>
            <div className="review-page-verdict">
              {typeof review.rating === "number" && (
                <span className="review-page-rating">
                  {ratingMode === "recommend" ? (
                    review.recommended ? (
                      <Check size={15} />
                    ) : (
                      <X size={15} />
                    )
                  ) : (
                    <Star size={15} fill="currentColor" />
                  )}
                  {ratingMode === "recommend"
                    ? review.recommended
                      ? t.recommended
                      : t.notRecommended
                    : formatRating(review.rating, ratingMode, lang)}
                </span>
              )}
              {review.mastered && (
                <span>
                  <Trophy size={13} />{" "}
                  {tri(lang, "Platinado", "Mastered", "Platinado")}
                </span>
              )}
              {review.replay && (
                <span>
                  <RotateCcw size={13} /> {t.replay}
                </span>
              )}
              {review.platform && (
                <span>
                  <Gamepad2 size={13} /> {review.platform}
                </span>
              )}
              {journeyTitle && journeyPublicId && (
                <Link
                  className="review-page-journey"
                  href={`/${lang}/journal/${journeyPublicId}`}
                >
                  <Map size={13} /> {journeyTitle}
                </Link>
              )}
              {(review.started_on || review.finished_on) && (
                <span>
                  <CalendarDays size={13} />{" "}
                  {[
                    review.started_on
                      ? playedDate.format(
                          new Date(`${review.started_on}T00:00:00Z`),
                        )
                      : null,
                    review.finished_on
                      ? playedDate.format(
                          new Date(`${review.finished_on}T00:00:00Z`),
                        )
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" – ")}
                </span>
              )}
            </div>
          </div>
        </header>

        {review.content &&
          (review.contains_spoilers ? (
            <SpoilerCover
              kind="review"
              lang={lang}
              size="page"
              className="review-page-content"
            >
              <MarkdownContent
                content={review.content}
                lang={lang}
                variant="review"
              />
            </SpoilerCover>
          ) : (
            <div className="review-page-content">
              <MarkdownContent
                content={review.content}
                lang={lang}
                variant="review"
              />
            </div>
          ))}

        {aspects.length > 0 && (
          <section className="review-page-aspects">
            <h2>
              {tri(
                lang,
                "Aspectos avaliados",
                "Rated aspects",
                "Aspectos valorados",
              )}
            </h2>
            <div>
              {aspects.map((aspect) => (
                <article key={aspect.label}>
                  <header>
                    <strong>{aspect.label}</strong>
                    <output>{aspect.rating}</output>
                  </header>
                  <div
                    className="review-page-aspect-meter"
                    role="meter"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={aspect.rating}
                    aria-label={aspect.label}
                  >
                    <i style={{ width: `${aspect.rating}%` }} />
                  </div>
                  {/* A caption: bold, italic and mentions, in the plain
                      note's look (11px muted, 9px under the meter). */}
                  {aspect.note && (
                    <RichText
                      text={aspect.note}
                      dialect="caption"
                      lang={lang}
                      className="mt-2.25 text-11 leading-[1.55] text-muted"
                    />
                  )}
                </article>
              ))}
            </div>
          </section>
        )}

        <footer className="review-page-footer">
          <LikeButton
            contentType="review"
            contentId={review.id}
            count={Number(likeState?.like_count ?? 0)}
            liked={Boolean(likeState?.liked_by_viewer)}
            canLike={Boolean(user)}
            lang={lang}
          />
          <ShareButton
            className="content-share-action"
            title={review.title || (game?.name ?? "uloggd")}
            text={tri(
              lang,
              `Avaliação de ${gameName} por @${profile.username}`,
              `${gameName} review by @${profile.username}`,
              `Reseña de ${gameName} por @${profile.username}`,
            )}
            label={t.share}
            copiedLabel={t.linkCopied}
            lang={lang}
          />
          {/* A reader's action, beside the share: it draws itself only for
              somebody signed in who did not write it. */}
          {profile.username && (
            <ReportAction
              kind="REVIEW"
              id={review.id}
              username={profile.username}
              authorId={review.profile_id}
              lang={lang}
            />
          )}
          <span className="activity-entry-tools">
            {isOwner && (
              <ActivityEntryActions
                entry={entry}
                lang={lang}
                afterDelete={`/${lang}/game/${review.game_slug}`}
              />
            )}
            {/* Staff, reading somebody else's: the same removal the console
              runs, offered where the decision is made. It draws itself only
              for whoever may use it. */}
            <StaffRemove
              kind="REVIEW"
              id={review.id}
              lang={lang}
              authorId={review.profile_id}
              afterRemove={`/${lang}/game/${review.game_slug}`}
            />
          </span>
        </footer>
      </article>
      <ContentComments
        contentType="review"
        contentId={review.id}
        ownerId={review.profile_id}
        viewerId={user?.id ?? null}
        canComment={canComment}
        commentsScope={commentsScope}
        lang={lang}
      />
    </main>
  );
}
