import Link from "next/link";
import { Check, Quote, Star, X } from "lucide-react";
import type { SocialEntry } from "@/features/activity/types";
import { getMediaUrl } from "@/features/media/media-url";
import { SafeImage } from "@/features/media/components/safe-image";
import { listPreviewFrameClass } from "@/features/lists/components/list-preview-card";
import { ReportAction } from "@/features/moderation/components/report-action";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { avatarInitial } from "@/features/profile/avatar";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import { formatRating } from "@/features/reviews/review-rating";
import { reviewExcerpt } from "@/features/reviews/review-excerpt";
import {
  CardFacts,
  cardFactTimeClass,
  cardNoteClass,
  cardTitleClass,
} from "@/components/shared/card-caption";
import { Reactions } from "@/components/shared/reactions";
import { RelativeTime } from "@/components/shared/relative-time";
import { SpoilerMark } from "@/components/shared/spoiler-mark";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { withEmoji } from "@/shared/text/emoji";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";

/**
 * A review as a card, beside the list cards (the home's featured reviews):
 * the list card's frame, link and caption (`card-caption.tsx`), so it is the
 * same size as one and sits in the same row.
 *
 * In the frame, what the review is of and what it said: the game's cover,
 * as tall as the frame, and the verdict in the review card's gold (a star
 * and the score in its author's scale, or "Recomendo" or "Não recomendo" of a
 * recommendation; a quote mark where there is neither). Under it the game's
 * name, who wrote it, when, the like and the comment (`Reactions`), and the
 * first words: the review's own title, bold, then its text without its
 * Markdown (`reviewExcerpt`), two lines at most. What the review's page
 * covers stays covered, words between `||` and inside a `<spoiler>` the
 * author typed (`SpoilerMark`, over the card's link layer so a press reveals
 * them rather than opening the review); a review marked as a spoiler is
 * not featured at all (`pickFeaturedReviews`).
 *
 * The card is a link to the review through its picture and its name,
 * called "Avaliação de <jogo> por <pessoa>" since the name it shows is the
 * game's; the byline and the buttons sit over that link's layer. After the
 * like and the comment, in the feed's review card's order, the report flag
 * and the staff's shield, as icons (`CardFacts`'s `tools`, 2026-10-22).
 */
export function ReviewPreviewCard({
  review,
  lang,
}: {
  review: SocialEntry;
  lang: UiLang;
}) {
  const game = review.game?.name ?? slugTitle(review.gameSlug);
  const href = `/${lang}/review/${review.publicId ?? review.id}`;
  const author = review.profile.display_name || review.profile.username;
  const t = uiText(lang);
  // The review card's words for it (`ActivityStream`): "Recomendo" in its
  // author's voice, or the score in the author's scale.
  const verdict =
    review.ratingMode === "recommend"
      ? typeof review.recommended === "boolean"
        ? review.recommended
          ? t.recommended
          : t.notRecommended
        : null
      : typeof review.rating === "number"
        ? formatRating(review.rating, review.ratingMode, lang)
        : null;
  const VerdictMark =
    review.ratingMode === "recommend" ? (review.recommended ? Check : X) : Star;
  const excerpt = reviewExcerpt(review.content);
  const title = review.title?.trim();
  return (
    <article
      className="list-preview"
      data-context-kind="review"
      data-context-title={game}
    >
      <Link
        prefetch={false}
        className="list-preview-link group/card"
        data-context-link
        href={href}
        aria-label={
          tri(
            lang,
            `Avaliação de ${game} por ${author}`,
            `Review of ${game} by ${author}`,
            `Reseña de ${game} por ${author}`,
          ) + (verdict ? `: ${verdict}` : "")
        }
      >
        {/* The frame is a size container, as the list card's fan is:
              100cqh is its inside, so the cover is as tall as the frame
              whatever the card's width, and the verdict's type is the room
              the cover leaves beside it (100cqw less the cover's 75cqh and
              the 12px around the verdict) shared by what it holds: a mark,
              "70/100" and the pill's ends are about 6.5 of its letters, the
              longest word of a recommendation about 8. In a
              card under 154px (a window just over 1100px) the cover is 80%
              of the frame's height and the mark goes, so the words stay
              whole. The picture is the link's, unnamed; what the verdict
              says is in the link's name. */}
        <span
          className={cn(
            listPreviewFrameClass,
            "flex items-center bg-inset [container-type:size]",
          )}
          aria-hidden
        >
          <span className="relative h-[100cqh] w-[75cqh] flex-none overflow-hidden rounded-6 bg-raised @max-[9rem]:h-[80cqh] @max-[9rem]:w-[60cqh]">
            {review.game?.coverUrl && (
              <SafeImage
                src={review.game.coverUrl}
                alt=""
                fill
                sizes="96px"
                className="object-cover"
              />
            )}
          </span>
          <span className="flex h-full min-w-0 flex-1 items-center justify-center px-1.5">
            {verdict && review.ratingMode === "recommend" ? (
              // The yes or the no in a gold round, its words under it,
              // wrapping between them ("Não / recomendo") and no wider
              // than the longest ("recommended"), which the room beside
              // the cover holds at every width.
              <span className="flex max-w-full min-w-0 flex-col items-center gap-[0.35em] text-center text-[length:clamp(0.6875rem,calc((100cqw_-_75cqh_-_12px)/8),0.875rem)] leading-tight font-[650] text-gold">
                <span className="grid size-[2.2em] place-items-center rounded-full bg-[color-mix(in_oklab,var(--color-gold)_10%,var(--color-panel))]">
                  <VerdictMark className="size-[1.2em]" strokeWidth={3} />
                </span>
                <span className="text-balance">{verdict}</span>
              </span>
            ) : verdict ? (
              // A score on one line, in the review card's gold pill. Its
              // tint is mixed over the panel, as the feed's pill sits:
              // over the frame's grey well the gold read at 4.42:1.
              <span className="inline-flex max-w-full min-w-0 items-center gap-[0.3em] rounded-8 bg-[color-mix(in_oklab,var(--color-gold)_10%,var(--color-panel))] px-[0.5em] py-[0.25em] text-[length:clamp(0.6875rem,calc((100cqw_-_75cqh_-_12px)/6.5),1.5rem)] leading-tight font-[650] tracking-[-0.02em] text-gold tabular-nums">
                <VerdictMark
                  className="size-[0.9em] flex-none @max-[9rem]:hidden"
                  fill="currentColor"
                />
                <span className="min-w-0 truncate">{verdict}</span>
              </span>
            ) : (
              <Quote size={22} className="text-muted" />
            )}
          </span>
        </span>
        <span
          className={cn(
            cardTitleClass(),
            "group-hover/card:text-brand-bright group-focus-visible/card:text-brand-bright",
          )}
        >
          {game}
        </span>
      </Link>
      {/* The byline every card about somebody's thing carries. */}
      <Link
        prefetch={false}
        className="list-preview-owner"
        data-context-link
        href={`/${lang}/u/${review.profile.username}`}
      >
        <span className="list-preview-owner-avatar" aria-hidden>
          {review.profile.avatar_url ? (
            <SafeImage
              src={getMediaUrl(review.profile.avatar_url)}
              alt=""
              fill
              sizes="18px"
              unoptimized
            />
          ) : (
            avatarInitial(review.profile)
          )}
        </span>
        <b>{withEmoji(author)}</b>
        {review.profile.verified && <VerifiedMark size={11} />}
        <small>@{review.profile.username}</small>
      </Link>
      <CardFacts
        line
        reactions={
          <Reactions
            like={{
              on: "review",
              id: review.id,
              count: review.likes ?? 0,
              liked: Boolean(review.likedByViewer),
            }}
            comments={{ href, count: review.comments ?? 0 }}
            subject={{ kind: "review", name: game }}
            lang={lang}
          />
        }
        tools={
          <>
            <ReportAction
              kind="REVIEW"
              id={review.id}
              username={review.profile.username}
              authorId={review.profileId}
              lang={lang}
              card
            />
            <StaffRemove
              kind="REVIEW"
              id={review.id}
              lang={lang}
              authorId={review.profileId}
              icon
            />
          </>
        }
      >
        <RelativeTime
          value={review.createdAt}
          lang={lang}
          className={cardFactTimeClass}
        />
      </CardFacts>
      {(title || excerpt.length > 0) && (
        <p className={cardNoteClass}>
          {title && (
            <b className="font-[620] text-fg">
              {withEmoji(title)}
              {excerpt.length > 0 && " "}
            </b>
          )}
          {excerpt.map((part, index) =>
            part.spoiler ? (
              <span className="relative z-2" key={index}>
                <SpoilerMark lang={lang}>{part.text}</SpoilerMark>
              </span>
            ) : (
              <span key={index}>{withEmoji(part.text)}</span>
            ),
          )}
        </p>
      )}
    </article>
  );
}
