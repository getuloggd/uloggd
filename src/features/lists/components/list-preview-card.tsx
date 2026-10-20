import { getMediaUrl } from "@/features/media/media-url";
import Link from "next/link";
import type { Visibility } from "@/features/privacy/visibility";
import { StaffOverlay } from "@/features/moderation/components/staff-remove";
import { Heart, MessageCircle, LayoutGrid } from "lucide-react";
import type { ReactNode } from "react";
import { withEmoji } from "@/shared/text/emoji";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { SafeImage } from "@/features/media/components/safe-image";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import { cn } from "@/shared/utils/utils";
import {
  CardVisibilityFact,
  cardCountClass,
  cardFactClass,
  cardFactsClass,
  cardNoteClass,
  cardTitleClass,
} from "@/components/shared/card-caption";

/**
 * The single way a list is previewed anywhere on the platform: a fanned stack
 * of covers on a panel, with the name and meta underneath. The picture is
 * sized by the card's width, so the same markup works in the lists index,
 * the profile, search and home without per-page overrides.
 *
 * `ranked` numbers the covers and `kind` draws a board instead of a stack, so
 * the card says what kind of list it is by looking like one rather than by
 * wearing a word.
 *
 * Its caption is the site's one caption (`card-caption.tsx`), which the
 * gallery's shots and clips wear too.
 */
export type ListPreviewCover = {
  url: string;
  fallbackUrl?: string;
  name?: string;
};

/** How many cards the fan is drawn out of. */
export const LIST_PREVIEW_SLOTS = 5;

/**
 * The stack's contents: always five entries, covers first, blanks after.
 *
 * Fixed because the fan is built out of five children and every rule that
 * shapes it is per-position: the widths, the negative overlap, the stacking
 * order, the hover offsets. Render fewer and the card does not shrink
 * gracefully, it draws a stub against empty space, which is what an empty
 * collection looked like. The shape of the card says "a list"; the count
 * underneath says how many are in it.
 */
export function listPreviewSlots(
  covers: ListPreviewCover[],
): (ListPreviewCover | null)[] {
  return Array.from(
    { length: LIST_PREVIEW_SLOTS },
    (_, index) => covers[index] ?? null,
  );
}

/**
 * The picture's frame, the same on every card whatever it previews: a
 * bordered panel the card's width at 5:2, and never under 104px, with 7px
 * under it. Cards side by side in a grid are one width, so their frames are
 * one size and their names sit on one line. The 104px is for a phone, where
 * a card two to a row is about 168px wide: at 5:2 its frame was 67px and a
 * board's three rows held covers of 12 by 16px; at 104px they are 21 by
 * 28px, about what a 266px card shows on a desktop. A collection's fan and
 * a board both fill the panel, so the kinds agree in width and framing (the
 * fan used to be 86% of the card and bare, beside a board that filled it on
 * a panel). A tierlist's board used to be as tall as its rows, 34px each:
 * in a 266px card its name sat 14px under a fan's with three tiers and 52px
 * with four.
 */
export const listPreviewFrameClass =
  "mb-1.75 aspect-5/2 min-h-[104px] w-full min-w-0 overflow-hidden rounded-9 border border-edge p-1.25";

/**
 * Where each of the fan's five covers sits in the stack: the first on top,
 * each next one tucked under it.
 */
const FAN_LAYERS = ["z-5", "z-4", "z-3", "z-2", "z-1"];

/** A row of a board, as a card draws it: its colour and its first covers. */
export type ListPreviewBoardRow = {
  key: string;
  color: string;
  covers: {
    key: string;
    url: string;
    fallbackUrl?: string;
    /** An edition's winner, ringed in the accent. */
    winner?: boolean;
  }[];
};

/**
 * A board in miniature, in the card's frame: a tierlist's tiers, or an
 * edition of awards, whose categories are drawn the same way. The rows
 * share the frame's height, three of them, or four when the board has four
 * (the most a preview reads, `getTierlistPreviews`), so a short board keeps
 * the rows a full one has and leaves the room under them, as a short
 * collection keeps its fan's blank slots. With no rows it shows `empty`, the
 * kind's mark, across the frame.
 *
 * An edition's winner is ringed inside its cover, over the picture: a ring
 * outside it was cut by the row, which clips the covers that do not fit,
 * and showed as a 2px line beside the winner. It is `inset-ring`, not
 * `ring-inset`: with an `inset` colour token, `ring-inset` also sets the
 * ring's colour to it and hid the accent.
 */
export function ListPreviewBoard({
  rows,
  empty,
  draft = false,
}: {
  rows: ListPreviewBoardRow[];
  empty: ReactNode;
  /** Being made: dimmed, as a draft collection's fan is. */
  draft?: boolean;
}) {
  return (
    <span
      className={cn(
        listPreviewFrameClass,
        "grid auto-rows-fr grid-rows-3 gap-1 bg-inset",
        draft && "opacity-72",
      )}
      aria-hidden
    >
      {rows.length ? (
        rows.map((row) => (
          <span
            className="grid min-h-0 grid-cols-[4px_minmax(0,1fr)] gap-1.25"
            key={row.key}
          >
            <span className="rounded-2" style={{ background: row.color }} />
            <span className="flex min-w-0 gap-0.75 overflow-hidden">
              {row.covers.map((cover) => (
                <span
                  className="relative aspect-3/4 h-full flex-none overflow-hidden rounded-2 bg-raised"
                  key={cover.key}
                >
                  <SafeImage
                    src={cover.url}
                    fallbackSrc={cover.fallbackUrl}
                    alt=""
                    fill
                    sizes="40px"
                  />
                  {cover.winner && (
                    <span className="absolute inset-0 rounded-2 inset-ring-2 inset-ring-brand" />
                  )}
                </span>
              ))}
            </span>
          </span>
        ))
      ) : (
        <span className="list-preview-blank row-span-full grid place-items-center rounded-6 bg-raised text-muted">
          {empty}
        </span>
      )}
    </span>
  );
}

export function ListPreviewCard({
  list,
  covers,
  tierRows,
  lang,
  likes = 0,
  likedByViewer: mine = false,
  comments = 0,
  nameLines = 1,
}: {
  list: {
    id: string;
    publicId?: string;
    /** Whose list it is, so staff never sees a removal on their own. */
    ownerId?: string | null;
    /**
     * The author, shown under the name on listings that span more than one
     * account. Search answered with a wall of list names and no way to tell
     * whose any of them were.
     */
    owner?: {
      id: string;
      username: string;
      display_name: string | null;
      avatar_url: string | null;
      verified: boolean;
    } | null;
    name: string;
    description: string | null;
    visibility: Visibility;
    ranked?: boolean;
    kind?: "COLLECTION" | "TIERLIST";
    /** Being made, and private until published; its owner alone sees it. */
    draft?: boolean;
    count: number;
  };
  covers: { url: string; fallbackUrl?: string; name: string }[];
  /** Miniature tier rows; when present the card previews the board itself. */
  tierRows?: {
    label: string;
    color: string;
    covers: { url: string; fallbackUrl?: string }[];
  }[];
  lang: UiLang;
  likes?: number;
  /** Whether the reader is one of them, which is what fills the heart. */
  likedByViewer?: boolean;
  comments?: number;
  /**
   * Two on the home's popular lists, as few as the name needs: the cards
   * are narrow there and the names are the point. One everywhere else.
   */
  nameLines?: 1 | 2;
}) {
  const t = uiText(lang);
  const visibility =
    list.visibility === "PRIVATE"
      ? tri(lang, "Privada", "Private", "Privada")
      : list.visibility === "FOLLOWERS"
        ? t.followers
        : tri(lang, "Pública", "Public", "Pública");
  const ranked = Boolean(list.ranked);
  const tierlist = list.kind === "TIERLIST";
  const mode = tierlist ? "tierlist" : ranked ? "ranked" : "collection";
  const slots = listPreviewSlots(covers);
  return (
    <StaffOverlay kind="LIST" id={list.id} lang={lang} authorId={list.ownerId}>
      <article
        className="list-preview"
        data-mode={mode}
        data-draft={list.draft || undefined}
        data-context-kind="list"
        data-context-title={list.name}
      >
        <Link
          prefetch={false}
          className="list-preview-link group/card"
          data-context-link
          href={`/${lang}/lists/${list.publicId ?? list.id}`}
        >
          {tierlist ? (
            <ListPreviewBoard
              rows={(tierRows ?? []).map((row, rowIndex) => ({
                key: String(rowIndex),
                color: row.color,
                covers: row.covers.map((cover, index) => ({
                  key: `${cover.url}-${index}`,
                  url: cover.url,
                  fallbackUrl: cover.fallbackUrl,
                })),
              }))}
              empty={<LayoutGrid size={22} />}
              draft={list.draft}
            />
          ) : (
            // The fan in the frame's panel: five covers as tall as the
            // panel, 3:4, the four steps between them sharing what the
            // first leaves of its width, so the last ends at the panel's
            // edge whatever the card's width. The frame is a size
            // container: 100cqh and 100cqw are the panel's inside.
            <span
              className={cn(
                listPreviewFrameClass,
                "list-preview-stack flex bg-inset [container-type:size]",
                list.draft && "opacity-72",
              )}
              aria-hidden
            >
              {slots.map((cover, index) => (
                <span
                  className={cn(
                    "relative h-[100cqh] w-[75cqh] flex-none overflow-hidden rounded-6 bg-raised",
                    index > 0 && "ml-[calc(25cqw_-_93.75cqh)]",
                    FAN_LAYERS[index],
                    !cover && "list-preview-blank border border-edge",
                  )}
                  key={cover ? `${cover.url}-${index}` : `blank-${index}`}
                >
                  {cover && (
                    <SafeImage
                      src={cover.url}
                      fallbackSrc={cover.fallbackUrl}
                      alt=""
                      fill
                      sizes="120px"
                      className="object-cover"
                    />
                  )}
                </span>
              ))}
            </span>
          )}
          {/* No chip saying what kind of list this is. "Collection" over a
            shelf of covers is a word about the software, not about the list,
            and where the kind matters the card already shows it: a ranking
            numbers its covers and a tierlist draws its rows. The card keeps
            `data-mode`, which is what those two styles hang from. */}
          <span
            className={cn(
              cardTitleClass({ lines: nameLines }),
              "group-hover/card:text-brand-bright group-focus-visible/card:text-brand-bright",
            )}
          >
            {withEmoji(list.name)}
          </span>
        </Link>
        {list.owner && (
          <Link
            prefetch={false}
            className="list-preview-owner"
            data-context-link
            href={`/${lang}/u/${list.owner.username}`}
          >
            <span className="list-preview-owner-avatar" aria-hidden>
              {list.owner.avatar_url ? (
                <SafeImage
                  src={getMediaUrl(list.owner.avatar_url)}
                  alt=""
                  fill
                  sizes="20px"
                />
              ) : (
                (list.owner.display_name || list.owner.username)
                  .slice(0, 1)
                  .toUpperCase()
              )}
            </span>
            <b>{withEmoji(list.owner.display_name) || list.owner.username}</b>
            {list.owner.verified && <VerifiedMark size={11} />}
            <small>@{list.owner.username}</small>
          </Link>
        )}
        <span className={cardFactsClass}>
          {list.draft ? (
            <span className={cn("award-preview-draft", cardFactClass)}>
              {tri(lang, "Rascunho", "Draft", "Borrador")}
            </span>
          ) : (
            <CardVisibilityFact
              visibility={list.visibility}
              label={visibility}
            />
          )}
          <span className={cardFactClass}>
            {list.count} {t.gamesLower}
          </span>
          {/* Always shown, even at zero: hiding it made the count look like
            it did not exist rather than like nobody had liked the list yet.
            The heart is filled only when the reader is one of them, which is
            the middle ground between the two ways this has been wrong: filled
            for anything with a like at all, so every popular list looked like
            one you had liked, and then outlined come what may, so your own
            like left no mark. */}
          {/* `list-preview-likes` stays as the specs' hook. */}
          <span
            className={cn("list-preview-likes", cardCountClass)}
            data-mine={mine || undefined}
          >
            <Heart size={11} fill={mine ? "currentColor" : "none"} />
            {likes.toLocaleString(lang)}
          </span>
          <span className={cn("list-preview-likes", cardCountClass)}>
            <MessageCircle size={11} />
            {comments.toLocaleString(lang)}
          </span>
        </span>
        {list.description && (
          <span className={cardNoteClass}>{withEmoji(list.description)}</span>
        )}
      </article>
    </StaffOverlay>
  );
}
