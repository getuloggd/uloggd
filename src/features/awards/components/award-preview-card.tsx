import Link from "next/link";
import { Trophy } from "lucide-react";
import { getMediaUrl } from "@/features/media/media-url";
import { avatarInitial } from "@/features/profile/avatar";
import { withEmoji } from "@/shared/text/emoji";
import { SafeImage } from "@/features/media/components/safe-image";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import { visibilityLabel } from "@/features/privacy/visibility";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { AwardPreview } from "@/features/awards/awards";
import { listPreviewFrameClass } from "@/features/lists/components/list-preview-card";
import {
  CardFacts,
  cardFactClass,
  cardNoteClass,
  cardTitleClass,
  VISIBILITY_MARKS,
} from "@/components/shared/card-caption";
import { Reactions } from "@/components/shared/reactions";
import { RichText } from "@/components/shared/rich-text/lazy-rich-text";
import { tabCountClass } from "@/components/ui/tabs";
import { cn } from "@/shared/utils/utils";
import "@/features/awards/styles/award-preview.css";

/**
 * An edition's picture: its first categories side by side, each drawn by
 * who won it, a cover as tall as the frame, as a list's fan draws its
 * covers (`listPreviewFrameClass`, so the card is a list card's size and
 * its placeholder is `ListCardsSkeleton`'s), with the category's number in
 * the site's count badge in its corner (`tabCountClass`), the badge the
 * edition's page numbers its categories with.
 *
 * The owner (2026-10-20), of the board it used to draw: too small, with
 * room to fill. Four rows of a category's five nominees at 26px, beside a
 * 4px stripe, left most of each row bare, and a category rarely has more
 * nominees than that to fill a row with. What an edition is about is who
 * won, so the winners are the picture, at the fan's size. The frame is
 * 5:2, so three whole covers fit in any card and two in a phone's narrow
 * one (its frame is held at 104px): the grid makes as many columns of a
 * cover's width as fit (`auto-fill`, 75cqh, the frame being the size
 * container) and spreads them across the frame (`justify-between`), so the
 * covers reach both edges, none is cut, and a card with fewer categories
 * keeps them where a full one has them. A cover that does not fit goes to
 * a second row, which the frame hides. The reader sends the first four
 * categories, winner first (`/api/v1/awards`), more than any card shows.
 *
 * A category nobody has won yet (a prediction not made, a draft) shows the
 * field still in it, its first four nominees two by two in the cover's
 * place; one with no nominees yet is a blank cover. Whether it was won is
 * the row's `winner`, not whether the winner's cover arrived: the reader
 * leaves out the covers the catalogue has no picture for, and a decided
 * category whose winner has none was drawn as its field, as if nobody had
 * won it. It is the blank cover instead, with its number, as a category
 * with no nominees is. With no categories to draw, the frame shows the
 * trophy.
 */
function AwardPreviewWinners({
  rows,
  draft,
}: {
  rows: AwardPreview["rows"];
  draft: boolean;
}) {
  return (
    <span
      className={cn(
        listPreviewFrameClass,
        "flex bg-inset [container-type:size]",
        draft && "opacity-72",
      )}
      aria-hidden
    >
      {rows.length ? (
        <span className="grid h-[100cqh] w-[100cqw] auto-rows-[100cqh] grid-cols-[repeat(auto-fill,75cqh)] justify-between gap-x-1 overflow-hidden">
          {rows.map((row, index) => {
            const decided = row.winner != null;
            const winner = decided
              ? row.covers.find((cover) => cover.id === row.winner)
              : undefined;
            const field = !decided && row.covers.length > 0;
            return (
              <span
                className={cn(
                  "relative min-w-0 overflow-hidden rounded-6 bg-raised",
                  field && "grid grid-cols-2 grid-rows-2 gap-px",
                  !winner && !field && "list-preview-blank border border-edge",
                )}
                key={`${row.name}-${index}`}
              >
                {winner ? (
                  <SafeImage
                    src={winner.url}
                    alt=""
                    fill
                    sizes="120px"
                    className="object-cover"
                  />
                ) : (
                  field &&
                  row.covers.slice(0, 4).map((cover) => (
                    <span className="relative min-h-0" key={cover.id}>
                      <SafeImage
                        src={cover.url}
                        alt=""
                        fill
                        sizes="60px"
                        className="object-cover"
                      />
                    </span>
                  ))
                )}
                <span
                  className={tabCountClass({
                    className: "absolute top-1 left-1",
                  })}
                >
                  {index + 1}
                </span>
              </span>
            );
          })}
        </span>
      ) : (
        <span className="list-preview-blank grid w-full place-items-center rounded-6 bg-raised text-muted">
          <Trophy size={22} />
        </span>
      )}
    </span>
  );
}

/**
 * An award edition, previewed by who won it (`AwardPreviewWinners`).
 *
 * The card used to be a box of text: the year, a badge, the name, "3
 * categories, 2 winners". Every other thing somebody makes on this site is
 * previewed by what is in it. It wears the same classes as a list card and
 * the same caption (`card-caption.tsx`), so it sits in the same grid and is
 * the same size as one, with the same byline and the same like and comment
 * buttons at the end of its facts.
 */
export function AwardPreviewCard({
  award,
  lang,
  showAuthor = true,
}: {
  award: AwardPreview;
  lang: UiLang;
  /** Off on somebody's own shelf, where every card would say the same name. */
  showAuthor?: boolean;
}) {
  const draft = award.status === "DRAFT";
  const href = `/${lang}/awards/${award.public_id}`;
  const VisibilityMark = VISIBILITY_MARKS[award.visibility];
  return (
    <article
      className="list-preview award-preview"
      data-draft={draft || undefined}
      data-context-kind="award"
      data-context-title={award.name}
    >
      <Link
        prefetch={false}
        className="list-preview-link group/card"
        data-context-link
        href={href}
      >
        <AwardPreviewWinners rows={award.rows} draft={draft} />
        <span
          className={cn(
            cardTitleClass(),
            "group-hover/card:text-brand-bright group-focus-visible/card:text-brand-bright",
          )}
        >
          {withEmoji(award.name)}
        </span>
      </Link>
      {showAuthor && (
        <Link
          prefetch={false}
          className="list-preview-owner"
          data-context-link
          href={`/${lang}/u/${award.author.username}`}
        >
          <span className="list-preview-owner-avatar" aria-hidden>
            {award.author.avatar_url ? (
              <SafeImage
                src={getMediaUrl(award.author.avatar_url)}
                alt=""
                fill
                sizes="20px"
              />
            ) : (
              avatarInitial(award.author)
            )}
          </span>
          <b>{withEmoji(award.author.display_name) || award.author.username}</b>
          {award.author.verified && <VerifiedMark size={11} />}
          <small>@{award.author.username}</small>
        </Link>
      )}
      {/* The like and the comment, as on a list card. A draft is its
          owner's alone, so there is nobody to like it yet, and its row
          keeps the buttons' 24px anyway, as its placeholder draws it.
          The facts keep one line, as a list card's do: three of them
          wrapped to three lines on a phone ("Público", "2026", "4
          categorias"), which the shelf's placeholder could not know. By
          the card's width, so nothing is cut mid-word: the mark and its
          word from 280px, the mark from 232px, the year from 200px, the
          categories always. What is hidden stays for a screen reader. */}
      <CardFacts
        reactions={
          !draft && (
            <Reactions
              like={{
                on: "award",
                id: award.id,
                count: award.like_count,
                liked: award.liked_by_viewer,
              }}
              comments={{ href, count: award.comment_count }}
              subject={{ kind: "award", name: award.name }}
              lang={lang}
            />
          )
        }
        line
        className="@container/facts min-h-6"
      >
        {draft ? (
          <span className={cn("award-preview-draft flex-none", cardFactClass)}>
            {tri(lang, "Rascunho", "Draft", "Borrador")}
          </span>
        ) : (
          <span
            className={cn(
              cardFactClass,
              "flex-none @max-[14.5rem]/facts:sr-only",
            )}
          >
            <VisibilityMark size={11} aria-hidden />
            <span className="@max-[17.5rem]/facts:sr-only">
              {visibilityLabel(award.visibility, lang)}
            </span>
          </span>
        )}
        <span
          className={cn(
            cardFactClass,
            "flex-none @max-[12.5rem]/facts:sr-only",
          )}
        >
          {award.year}
        </span>
        <span className="min-w-0 truncate">
          {award.category_count}{" "}
          {award.category_count === 1
            ? tri(lang, "categoria", "category", "categoría")
            : tri(lang, "categorias", "categories", "categorías")}
        </span>
      </CardFacts>
      {/* The rules as the edition draws them (the caption dialect), cut at
          the note's two lines. Outside the card's link, so a mention is a
          link of its own. Lazy: the shelf and the search draw cards on the
          client too. */}
      {award.rules && (
        <RichText
          text={award.rules}
          dialect="caption"
          lang={lang}
          className={cardNoteClass}
        />
      )}
    </article>
  );
}
