import { Globe2, Lock, Users } from "lucide-react";
import type { Visibility } from "@/features/privacy/visibility";
import { cn } from "@/shared/utils/utils";

/**
 * The caption under a card's picture, one standard for everything the site
 * previews by a picture: a list, a tierlist and an edition of awards
 * (`ListPreviewCard`, `AwardPreviewCard`), and a shot or a clip wherever
 * one is a card (the Galeria's grid, the home's community gallery, a
 * profile's gallery block).
 *
 * The list card's lines, close together: the title, bold, on one line; the
 * byline where the card shows somebody else's (`.list-preview-owner`); one
 * row of facts at 10.5px, each with its icon where it has one, the likes
 * and the replies last; then the words, two lines at most. 4px between the
 * lines (`cardLineGapClass`, the list card's own `.list-preview` gap) and
 * 11px between the picture and the title (`cardPictureSpaceClass` and that
 * gap). The media tiles used to set their name, their words and a row of
 * when and how many apart, each with a size and a gap of its own (decided
 * 2026-10-20: every card about media reads as a list card does).
 *
 * The type is in rem and follows the reading size; the gaps between the
 * lines and the facts are in px, as the list card always had them, so a
 * larger reading size grows the words and not the room between them (a
 * list card's facts that fit one line still fit it).
 *
 * Plain class strings and components without state, so a server page and
 * the browser draw the same ones. The byline stays in its stylesheet
 * (`components/shared/styles/navigation-and-conversations.css`), with the
 * underline rules that name it in `controls.css` and `global-search.css`.
 */

/** The type of the caption's three kinds of line, for the cards and their placeholders. */
const TITLE_TYPE = "text-[0.84375rem]";
const FACTS_TYPE = "text-[0.65625rem]";
const NOTE_TYPE = "text-[0.71875rem]";

/** The 4px between a card's lines, in px (the list card's `.list-preview`). */
export const cardLineGapClass = "gap-[4px]";

/** 7px under the picture: with the card's 4px gap, 11px over the title. */
export const cardPictureSpaceClass = "mb-1.75";

/** The ring every link in a caption draws for the keyboard. */
export const cardLinkRingClass =
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

/**
 * The title: 13.5px at 620 on the page's line, cut with an ellipsis. Two
 * lines on the home's popular lists, whose cards are narrow and whose names
 * are the point, on lines of 1.25 so the two read as one name.
 */
export function cardTitleClass({ lines = 1 }: { lines?: 1 | 2 } = {}) {
  return cn(
    "font-[620] tracking-[-0.01em] text-fg",
    TITLE_TYPE,
    lines === 2 ? "line-clamp-2 text-ellipsis leading-[1.25]" : "truncate",
  );
}

/**
 * The title as a link of its own: a shot's or a clip's game, where the
 * picture is the item's own control. The accent under the pointer, as a list
 * card's name takes it when its card is pointed at.
 */
export const cardTitleLinkClass = cn(
  cardTitleClass(),
  "rounded-4 transition-colors duration-(--motion-quick) hover:text-brand-bright",
  cardLinkRingClass,
);

/**
 * The row of facts: who sees it, how many, when, the likes and the replies.
 * A list's or an award's wraps when its facts outgrow the card.
 */
export const cardFactsClass = cn(
  "flex flex-wrap gap-x-[10px] gap-y-[3px] font-[550] text-muted",
  FACTS_TYPE,
);

/**
 * The row of facts on one line, a shot's or a clip's wherever one is a card:
 * their grids and their placeholders count one line of facts, and a narrow
 * tile (two to a row on a phone, or in the home's gallery column beside the
 * sidebar) put its replies on a second one, under some tiles and not
 * others. The time gives way first, cut with an ellipsis
 * (`cardFactTimeClass`), then the word of who sees it (`CardVisibilityFact`
 * with `line`); the counts and the icons are never cut
 * (`cardCountLinkClass`).
 */
export const cardFactsLineClass = cn(
  "flex min-w-0 gap-x-[10px] font-[550] text-muted",
  FACTS_TYPE,
);

/**
 * The time in a row on one line. It starts at 2em and grows up to its own
 * width: it takes the room the other facts leave, so it is cut first, down
 * to its first letter and the ellipsis ("h…", which 2em holds in every
 * font the site offers and their fallbacks; in less, the browser keeps the
 * letter and cuts the ellipsis in half). Then the word of who sees it gives
 * way, down to its mark, which still says it (`CardVisibilityFact` with
 * `line`, which gives way a hundred times faster, so the time stays at its
 * 2em meanwhile). Only then, in a tile too narrow for anything else, is the
 * time cut further, so the counts are never pushed out of the tile. The
 * time keeps a shrink of 1: under 1, a flex item left alone to give way
 * takes only that share of what is missing, and the rest overflows.
 */
export const cardFactTimeClass = "min-w-0 max-w-max grow basis-[2em] truncate";

/** One fact, its icon (11px) beside its words. */
export const cardFactClass = "inline-flex items-center gap-[4px]";

/**
 * The mark that says who sees a thing, wherever one is drawn: a globe, the
 * people who follow you, a lock. The visibility control
 * (`visibility-select.tsx`) offers its answers by them. It lives here, in a
 * module without `"use client"`, so that a server page drawing a card can
 * read it as the browser's control does.
 */
export const VISIBILITY_MARKS = {
  PUBLIC: Globe2,
  FOLLOWERS: Users,
  PRIVATE: Lock,
} as const;

/**
 * Who sees it, the first fact wherever a card says so: its mark and its
 * word, which the card gives, since a list is "Pública" where a shot is
 * "Público". In a row on one line (`line`) the word is cut with an
 * ellipsis once the time is down to its own (`cardFactTimeClass`), as far as
 * the mark and its 4px, which are never cut (15px).
 */
export function CardVisibilityFact({
  visibility,
  label,
  line = false,
}: {
  visibility: Visibility;
  label: string;
  line?: boolean;
}) {
  const Icon = VISIBILITY_MARKS[visibility];
  if (!line)
    return (
      <span className={cardFactClass}>
        <Icon size={11} />
        {label}
      </span>
    );
  return (
    <span className={cn(cardFactClass, "min-w-[15px] shrink-[100]")}>
      <Icon size={11} className="flex-none" />
      <span className="truncate">{label}</span>
    </span>
  );
}

/**
 * A count of likes or of replies, in the colour of the facts beside it. It
 * used to turn red as soon as anybody liked the thing, which is the colour
 * this site uses for a like of your own, so everything popular looked liked;
 * `data-mine` on the likes is the reader's own like, in the colour every
 * other liked thing on the site uses (and the heart filled).
 */
export const cardCountClass = cn(
  cardFactClass,
  "text-muted data-mine:text-liked",
);

/**
 * A count that leads to the item's page (a shot's or a clip's), whole in a
 * row on one line, where the time gives way instead.
 */
export const cardCountLinkClass = cn(
  cardCountClass,
  "flex-none rounded-4 transition-colors duration-(--motion-quick) hover:text-brand-bright",
  cardLinkRingClass,
);

/**
 * The words: 11.5px on 1.5, two lines at most, 2px under the facts. The
 * size before the line height: `cn` drops a line height that comes before
 * a size, as it would after `text-sm`, which sets one.
 */
export const cardNoteClass = cn(
  "mt-[2px] line-clamp-2",
  NOTE_TYPE,
  "leading-normal text-dim",
);

/**
 * A caption, waiting: each line a bar in a box of the line's own height
 * (the title's, the byline's 18px face pulled 2px up as the byline is, the
 * facts', each line of the words), so a placeholder lands where its card
 * does. `facts` and `note` are the bars' widths, one per fact and per line.
 */
export function CardCaptionSkeleton({
  title = "w-[68%]",
  titleLines = 1,
  byline = false,
  facts,
  note,
}: {
  title?: string;
  titleLines?: 1 | 2;
  byline?: boolean;
  facts: string[];
  note: string[];
}) {
  return (
    <>
      <span
        className={cn(
          "flex",
          titleLines === 2 ? "h-[1.25em]" : "h-[1.5em]",
          "items-center",
          TITLE_TYPE,
        )}
      >
        <span className={cn("skeleton-block h-3 rounded-4", title)} />
      </span>
      {byline && (
        <span className="-mt-0.5 flex h-4.5 min-w-0 items-center gap-1.25">
          <span className="skeleton-block size-4.5 flex-none rounded-full" />
          <span className="skeleton-block h-2.75 w-20 max-w-full rounded-4" />
        </span>
      )}
      <span className={cn("flex h-[1.5em] items-center gap-2.5", FACTS_TYPE)}>
        {facts.map((width, index) => (
          <span
            className={cn("skeleton-block h-2.5 rounded-4", width)}
            key={index}
          />
        ))}
      </span>
      {note.length > 0 && (
        <span className={cn("mt-0.5 block", NOTE_TYPE)}>
          {note.map((width, index) => (
            <span className="flex h-[1.5em] items-center" key={index}>
              <span className={cn("skeleton-block h-2.5 rounded-4", width)} />
            </span>
          ))}
        </span>
      )}
    </>
  );
}
