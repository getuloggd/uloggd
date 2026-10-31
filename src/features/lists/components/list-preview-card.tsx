import { getMediaUrl } from "@/features/media/media-url";
import Link from "next/link";
import type { Visibility } from "@/features/privacy/visibility";
import { ReportAction } from "@/features/moderation/components/report-action";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { FilePen, LayoutGrid, Pyramid } from "lucide-react";
import type { ReactNode } from "react";
import { withEmoji } from "@/shared/text/emoji";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { SafeImage } from "@/features/media/components/safe-image";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import { cn } from "@/shared/utils/utils";
import {
  tierColorStyle,
  tierLabelStep,
  tierNameClass,
} from "@/features/tierlists/tier-board-classes";
import {
  CardFacts,
  cardFactClass,
  cardNoteClass,
  cardTitleClass,
  VISIBILITY_MARKS,
} from "@/components/shared/card-caption";
import { Reactions } from "@/components/shared/reactions";
import { RichText } from "@/components/shared/rich-text/lazy-rich-text";
import type {
  ListKind,
  ListPreview,
  TierShape,
} from "@/features/lists/lists-types";
import { ListPreviewPyramid } from "./list-preview-pyramid";
import { ListPreviewBingo } from "./list-preview-bingo";

/**
 * The single way a list is previewed anywhere on the platform: a fanned stack
 * of covers on a panel, with the name and meta underneath. The picture is
 * sized by the card's width, so the same markup works in the lists index,
 * the profile, search and home without per-page overrides.
 *
 * `ranked` numbers the covers and `kind` draws a board instead of a stack (a
 * tier list's rows, a pyramid's five rows narrowing to the top, a bingo
 * card's 5x5 grid), so the card says what kind of list it is by looking like
 * one rather than by wearing a word.
 *
 * Its caption is the site's one caption (`card-caption.tsx`), which the
 * gallery's shots and clips wear too, with the site's like and comment
 * buttons at the end of its facts. The card is a link through its picture
 * and its name (`.list-preview-link`, whose layer covers the card); the
 * byline and the buttons sit over that layer, beside the link rather than
 * inside it, so nothing interactive is nested in a link.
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
  /**
   * The tier's name, set in its colour block as the board sets it; an
   * edition's categories have none, and keep a stripe of the colour.
   */
  label?: string;
  covers: {
    key: string;
    url: string;
    fallbackUrl?: string;
    /** An edition's winner, ringed in the accent. */
    winner?: boolean;
  }[];
};

/** Rows a card's board draws, at most. */
export const LIST_PREVIEW_BOARD_ROWS = 3;

/** The frame's rows for one, two or three of them, literal for Tailwind. */
const BOARD_ROW_TRACKS = ["grid-rows-1", "grid-rows-2", "grid-rows-3"];

/**
 * A board in miniature, in the card's frame: a tierlist's tiers, or an
 * edition of awards, whose categories are drawn the same way. Each row is
 * the board's row at the card's scale (`tier-board-classes.ts`): a panel
 * tinted with its colour, opening on the colour's block with the tier's
 * name bold in it, then its first covers as tall as the row.
 *
 * The owner (2026-10-20): "ajeitar a preview das tierlists, ta muito
 * pequeno isso e claramente tem espaço para preencher mais". Four rows of
 * 21px covers, beside a 4px stripe, filled half the frame's width and left
 * the rest bare, so the rows now share the frame between the tiers it
 * draws, three at most: covers of about 20 by 26px in a 266px card, 32 by
 * 43px when the board has two tiers. The reader sends up to twelve covers
 * a tier (`getTierlistPreviews`), more than the widest card's row holds,
 * so a row is one line of whole-size covers that runs off the frame's edge
 * and is cut there, never wrapped or squeezed; a tier with fewer games
 * leaves its tinted row showing after them. The block is 15% of the row
 * (24 to 40px) for names of a letter or two, and 28% (44 to 72px) when one
 * of the names is longer, so a card's blocks keep one width. With no rows
 * it shows `empty`, the kind's mark, across the frame.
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
  const shown = rows.slice(0, LIST_PREVIEW_BOARD_ROWS);
  const named = shown.some((row) => row.label);
  const wide = shown.some((row) => row.label && tierLabelStep(row.label) > 0);
  return (
    <span
      className={cn(
        listPreviewFrameClass,
        "grid gap-0.75 bg-inset p-1",
        BOARD_ROW_TRACKS[Math.max(1, shown.length) - 1],
        !named
          ? "[--card-label:0.25rem]"
          : wide
            ? "[--card-label:clamp(2.75rem,28%,4.5rem)]"
            : "[--card-label:clamp(1.5rem,15%,2.5rem)]",
        draft && "opacity-72",
      )}
      aria-hidden
    >
      {shown.length ? (
        shown.map((row) => (
          <span
            className="grid min-h-0 min-w-0 grid-cols-[var(--card-label)_minmax(0,1fr)] overflow-hidden rounded-5 bg-[color-mix(in_srgb,var(--tier)_10%,var(--color-panel))] [container-type:size]"
            style={tierColorStyle(row.color)}
            key={row.key}
          >
            <span className="flex min-w-0 items-center justify-center overflow-hidden bg-(--tier) px-0.5 text-center text-(--tier-ink)">
              {row.label && (
                <span className={tierNameClass(row.label, "card")}>
                  {row.label}
                </span>
              )}
            </span>
            <span className="flex min-w-0 gap-0.5 overflow-hidden p-0.5">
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
                    sizes="64px"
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
  canLike,
  nameLines = 1,
  reportable = true,
}: {
  /**
   * Whether the reader may report the list. False where they help build it
   * (their shared tab): a collaborator is offered no report on the list's
   * own page either.
   */
  reportable?: boolean;
  list: {
    id: string;
    publicId?: string;
    /**
     * Whose list it is, so nobody is offered a report or a removal of their
     * own; the byline's `owner` says it where there is one.
     */
    ownerId?: string | null;
    /**
     * Their username, which a report names, where the card has no byline
     * (a listing of one person's lists). Without it and the id, or the
     * byline's, the card offers no report.
     */
    ownerUsername?: string | null;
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
    kind?: ListKind;
    /** PYRAMID on a tier list laid out as one; absent or ROWS otherwise. */
    tierShape?: TierShape;
    /**
     * A bingo card's 25 cells, each its game's cover or null (the FREE
     * centre always), as the preview read sends them; absent on other kinds.
     */
    bingoCells?: ListPreview["bingoCells"];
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
   * Whether the reader may like it, where the page knows (a profile's
   * block, from its bundle); the site's frame says otherwise.
   */
  canLike?: boolean;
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
  const pyramid = tierlist && list.tierShape === "PYRAMID";
  const bingo = list.kind === "BINGO";
  const mode = bingo
    ? "bingo"
    : pyramid
      ? "pyramid"
      : tierlist
        ? "tierlist"
        : ranked
          ? "ranked"
          : "collection";
  const slots = listPreviewSlots(covers);
  const VisibilityMark = VISIBILITY_MARKS[list.visibility];
  const href = `/${lang}/lists/${list.publicId ?? list.id}`;
  const authorId = list.ownerId ?? list.owner?.id;
  const authorName = list.ownerUsername ?? list.owner?.username;
  return (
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
        href={href}
      >
        {/* The boards get the frame from here, so every card's picture keeps
            the one frame (the miniatures' files cannot import it back). */}
        {bingo ? (
          <ListPreviewBingo
            cells={list.bingoCells ?? []}
            className={listPreviewFrameClass}
            draft={list.draft}
          />
        ) : pyramid ? (
          <ListPreviewPyramid
            rows={tierRows ?? []}
            className={listPreviewFrameClass}
            empty={<Pyramid size={22} />}
            draft={list.draft}
          />
        ) : tierlist ? (
          <ListPreviewBoard
            rows={(tierRows ?? []).map((row, rowIndex) => ({
              key: String(rowIndex),
              color: row.color,
              label: row.label,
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
            numbers its covers, a tierlist draws its rows, a pyramid its
            narrowing rows and a bingo card its grid. The card keeps
            `data-mode`, which says which for a style or a spec. */}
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
      {/* The likes and the replies are the review card's buttons at the
            card's size, at the end of the facts (`Reactions`): liked and
            reached from here, without opening the list first. Always shown,
            even at zero: hiding it made the count look like it did not exist
            rather than like nobody had liked the list yet. The heart is
            filled only when the reader is one of them, which is the middle
            ground between the two ways this has been wrong: filled for
            anything with a like at all, so every popular list looked like
            one you had liked, and then outlined come what may, so your own
            like left no mark.
            The facts keep one line, as a shot's do (`line`): two cards to a
            row on a phone up to 433px, and the home's narrow cards from
            1101px to 1330px, wrapped them to two lines (three on the
            narrowest), a line their placeholders could not know about, so
            the page moved 10.5px when the cards arrived. The word of who
            sees it gives way first, down to its mark, then the count; a
            draft's count is never cut.
            After the pair, the review card's order: the report flag for a
            signed-in reader who is not the owner, then the staff's shield,
            icons at the card's size, each deciding for itself whether to
            appear. The shield used to hang over the picture's corner on
            hover (`StaffOverlay`, until 2026-10-22). */}
      <CardFacts
        reactions={
          <Reactions
            like={{
              on: "list",
              id: list.id,
              count: likes,
              liked: mine,
              canLike,
            }}
            comments={{ href, count: comments }}
            subject={{
              // A pyramid is liked as the tier list it is, a bingo card as
              // a list.
              kind: tierlist ? "tierlist" : "list",
              name: list.name,
            }}
            lang={lang}
          />
        }
        tools={
          <>
            {reportable && authorId && authorName && (
              <ReportAction
                kind="LIST"
                id={list.id}
                username={authorName}
                authorId={authorId}
                lang={lang}
                card
              />
            )}
            <StaffRemove
              kind="LIST"
              id={list.id}
              lang={lang}
              authorId={authorId}
              icon
            />
          </>
        }
        line
        className="@container/facts"
      >
        {list.draft ? (
          // A draft's pill, an award's, gives way as the word of who sees
          // a list does, by the card's width: whole from 224px (the pill,
          // a count of four figures and the pair, which is all a draft's
          // owner gets on its line); under that its word is left to screen
          // readers and the drafts' mark stands in for it (`FilePen` at
          // the facts' 11px, the account menu's "Rascunhos" and an award
          // page's draft pill), and under 168px the count stands alone, as
          // it does on a published list. The pill used to stay whole and
          // cut the count: "5." beside "Rascunho" in a 175px card, two to
          // a row on a 390px phone.
          <>
            <span
              className={cn(
                "award-preview-draft flex-none @max-[14rem]/facts:sr-only",
                cardFactClass,
              )}
            >
              {tri(lang, "Rascunho", "Draft", "Borrador")}
            </span>
            <FilePen
              size={11}
              aria-hidden
              className="hidden flex-none self-center @min-[10.5rem]/facts:@max-[14rem]/facts:block"
            />
          </>
        ) : (
          // By the card's width rather than by what fits, so the line
          // never cuts a word: the mark and its word from 240px (the
          // longest word, the count and a like in the hundreds), the mark
          // alone from 168px, under that the count alone. The report flag
          // takes 28px of that line, so with it in the row each step comes
          // 28px sooner (268px and 196px), and the staff's shield 28px more
          // again (296px and 224px). The word stays for a screen reader.
          <span
            className={cn(
              cardFactClass,
              "flex-none @max-[10.5rem]/facts:sr-only @max-[12.25rem]/facts:group-has-[[data-context-action=report]]/facts:sr-only @max-[14rem]/facts:group-has-[[data-context-action=moderate]]/facts:sr-only",
            )}
          >
            <VisibilityMark size={11} aria-hidden />
            <span className="@max-[15rem]/facts:sr-only @max-[16.75rem]/facts:group-has-[[data-context-action=report]]/facts:sr-only @max-[18.5rem]/facts:group-has-[[data-context-action=moderate]]/facts:sr-only">
              {visibility}
            </span>
          </span>
        )}
        {/* A draft's count is whole, never cut, and its pill gives way
            instead: only its owner sees a draft, so its line never has the
            report flag or the staff's shield. A published list's count may
            share its line with both (56px), and whole it ran under the
            heart on the home's narrow cards, so there it is cut as before. */}
        <span
          className={
            list.draft ? "flex-none whitespace-nowrap" : "min-w-0 truncate"
          }
        >
          {list.count} {list.count === 1 ? t.gameLower : t.gamesLower}
        </span>
      </CardFacts>
      {/* Two lines at most, as the card's placeholder draws them: the
          blocks follow one another as lines, with no blank line or spacer
          between paragraphs, which the clamp does not count, and lists as
          blocks, since a grid's lines are not counted either. A mention
          sits over the card's link layer, as the byline does, so it opens
          its profile rather than the list. */}
      {list.description && (
        <RichText
          text={list.description}
          dialect="caption"
          lang={lang}
          className={cn(
            cardNoteClass,
            "[&>:not(br):not(:first-child)]:mt-0 [&>br]:hidden [&_ol]:block [&_ul]:block [&_.user-mention]:relative [&_.user-mention]:z-2",
          )}
        />
      )}
    </article>
  );
}
