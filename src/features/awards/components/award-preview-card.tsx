import Link from "next/link";
import {
  Globe2,
  Heart,
  Lock,
  MessageCircle,
  Trophy,
  Users,
} from "lucide-react";
import { getMediaUrl } from "@/features/media/media-url";
import { avatarInitial } from "@/features/profile/avatar";
import { withEmoji } from "@/shared/text/emoji";
import { SafeImage } from "@/features/media/components/safe-image";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import { visibilityLabel } from "@/features/privacy/visibility";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { AwardPreview } from "@/features/awards/awards";
import "@/features/awards/styles/award-preview.css";

/**
 * The colour down the left of each category row.
 *
 * Fixed rather than chosen: an edition has no colours of its own, and the
 * point of the swatches is to tell four rows apart at a glance, the way a
 * tierlist's do. Same order every time, so the first category of every card
 * wears the same colour.
 */
const ROW_COLORS = ["#f5c84b", "#5b8def", "#e46a8a", "#45c08a"];

/**
 * An award edition, previewed the way a tierlist is.
 *
 * The card used to be a box of text: the year, a badge, the name, "3
 * categories, 2 winners". Every other thing somebody makes on this site is
 * previewed by what is in it, and a tierlist's board is the shape closest to
 * an award's: rows of covers, each row a category, the winner first. It wears
 * the same classes as a list card, so it sits in the same grid and is the same
 * size as one, with the same byline and the same likes and comments under it.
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
  const VisibilityIcon =
    award.visibility === "PRIVATE"
      ? Lock
      : award.visibility === "FOLLOWERS"
        ? Users
        : Globe2;
  return (
    <article
      className="list-preview award-preview"
      data-mode="tierlist"
      data-draft={draft || undefined}
      data-context-kind="award"
      data-context-title={award.name}
    >
      <Link
        prefetch={false}
        className="list-preview-link"
        data-context-link
        href={`/${lang}/awards/${award.public_id}`}
      >
        <span className="list-preview-tiers" aria-hidden>
          {award.rows.length ? (
            award.rows.map((row, index) => (
              <span className="list-preview-tier" key={`${row.name}-${index}`}>
                <span
                  className="list-preview-tier-swatch"
                  style={{ background: ROW_COLORS[index % ROW_COLORS.length] }}
                />
                <span className="list-preview-tier-covers">
                  {row.covers.map((cover) => (
                    <span
                      key={cover.id}
                      data-winner={cover.id === row.winner || undefined}
                    >
                      <SafeImage src={cover.url} alt="" fill sizes="40px" />
                    </span>
                  ))}
                </span>
              </span>
            ))
          ) : (
            <span className="list-preview-blank">
              <Trophy size={22} />
            </span>
          )}
        </span>
        <span className="list-preview-name">{withEmoji(award.name)}</span>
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
      <span className="list-preview-facts">
        {draft ? (
          <span className="award-preview-draft">
            {tri(lang, "Rascunho", "Draft", "Borrador")}
          </span>
        ) : (
          <span>
            <VisibilityIcon size={11} />
            {visibilityLabel(award.visibility, lang)}
          </span>
        )}
        <span>{award.year}</span>
        <span>
          {award.category_count}{" "}
          {award.category_count === 1
            ? tri(lang, "categoria", "category", "categoría")
            : tri(lang, "categorias", "categories", "categorías")}
        </span>
        {!draft && (
          <>
            <span
              className="list-preview-likes"
              data-mine={award.liked_by_viewer || undefined}
            >
              <Heart
                size={11}
                fill={award.liked_by_viewer ? "currentColor" : "none"}
              />
              {award.like_count.toLocaleString(lang)}
            </span>
            <span className="list-preview-likes">
              <MessageCircle size={11} />
              {award.comment_count.toLocaleString(lang)}
            </span>
          </>
        )}
      </span>
      {award.rules && (
        <span className="list-preview-note">{withEmoji(award.rules)}</span>
      )}
    </article>
  );
}
