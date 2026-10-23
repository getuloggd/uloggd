import { Globe2, Lock, Users } from "lucide-react";
import type { ReactNode } from "react";
import type { Visibility } from "@/features/privacy/visibility";
import { cn } from "@/shared/utils/utils";
import { reactionCardSkeletonClass, reactionsClass } from "./reaction-classes";

/**
 * The caption under a card's picture, one standard for everything the site
 * previews by a picture: a list, a tierlist and an edition of awards
 * (`ListPreviewCard`, `AwardPreviewCard`), and a shot or a clip wherever
 * one is a card (the Galeria's grid, the home's community gallery, a
 * profile's gallery block).
 *
 * The list card's lines, close together: the title, bold, on one line; the
 * byline where the card shows somebody else's (`.list-preview-owner`); one
 * row of facts at 10.5px, each with its icon where it has one, and at its
 * end the like and the comment buttons (`cardFactsRowClass`, `Reactions`);
 * then the words, two lines at most. 4px between the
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
 * The line of a card that can be liked: its facts (`cardFactsClass` or
 * `cardFactsLineClass`, the rest of the line, `flex-1`), then the like and
 * the comment buttons at its end (`Reactions` at the card size, 24px),
 * centred on the facts. The facts never push the buttons out: the buttons
 * do not shrink, and the facts give way or wrap beside them. The line is
 * the buttons' 24px (`REACTION_CARD_REM`) where the facts take one line,
 * 8px more than the facts alone, rather than a row of their own under the
 * facts (decided 2026-10-20: the cards keep their rhythm, and the counts
 * that were there became the buttons).
 */
export const cardFactsRowClass = "flex min-w-0 items-center gap-x-[10px]";

/**
 * The facts: who sees it, how many, when, wrapping when they outgrow the
 * room the buttons leave them. No card wraps them now: a list's and an
 * award's keep one line too (`line`, choosing what to show by the card's
 * width), since a second line under some cards and not others was room
 * their placeholders could not know about.
 */
export const cardFactsClass = cn(
  "flex flex-wrap gap-x-[10px] gap-y-[3px] font-[550] text-muted",
  FACTS_TYPE,
);

/**
 * The facts on one line, every card's (a list's and an award's since
 * 2026-10-20), first a shot's or a clip's wherever one is a card: their
 * grids and their placeholders count one line of facts, and a narrow tile
 * (two to a row on a phone, or in the home's gallery column beside the
 * sidebar) put its replies on a second one, under some tiles and not
 * others. The time gives way first, cut with an ellipsis
 * (`cardFactTimeClass`), then the word of who sees it (`CardVisibilityFact`
 * with `line`); the buttons beside them are never cut.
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
 * A card's facts and, at their end, its like and comment buttons
 * (`cardFactsRowClass`): `line` keeps the facts on one line (a shot's or a
 * clip's), and `reactions` is the `Reactions` pair, left out where the
 * thing cannot be liked (an edition still a draft). The buttons used to be
 * counts that could not be pressed: they turned red as soon as anybody had
 * liked the thing, the colour of a like of your own, so everything popular
 * looked liked, and then came in the facts' colour with the reader's own in
 * the liked one; the buttons keep that, their heart filled and the liked
 * colour only for the reader's own.
 *
 * `tools` follow the pair, 4px apart as the pair is: the report flag and
 * the staff's shield (`ReportAction` and `StaffRemove` at the card size,
 * decided 2026-10-22), each deciding for itself whether to appear. Four
 * buttons are about 138px; with the facts' 10px beside them they overflowed
 * the narrowest cards (two shots to a row at 320px, 143px; the home's lists
 * just over 1100px, 145px), so on a row under 11rem that holds the shield
 * the facts step aside entirely, gap and all. Only staff are shown the
 * shield, so nobody else's cards lose their facts.
 */
export function CardFacts({
  line = false,
  reactions,
  tools,
  className,
  children,
}: {
  line?: boolean;
  reactions?: ReactNode;
  /** The card's report and moderation, after the like and the comment. */
  tools?: ReactNode;
  /** The specs' hook for the row. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        cardFactsRowClass,
        tools && "group/facts @container/facts",
        className,
      )}
    >
      <span
        className={cn(
          line ? cardFactsLineClass : cardFactsClass,
          "min-w-0 flex-1",
          tools &&
            "@max-[11rem]/facts:group-has-[[data-context-action=moderate]]/facts:sr-only",
        )}
      >
        {children}
      </span>
      {tools ? (
        <span className={reactionsClass("card")}>
          {reactions}
          {tools}
        </span>
      ) : (
        reactions
      )}
    </div>
  );
}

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
 * does. `facts` and `note` are the bars' widths, one per fact and per line;
 * `reactions` draws the like and the comment at the facts' end, and the
 * line at their 24px. The facts are one line on every card (a list's and
 * an award's choose what to show by the card's width rather than wrap), so
 * the line is one height at every width.
 */
export function CardCaptionSkeleton({
  title = "w-[68%]",
  titleLines = 1,
  byline = false,
  facts,
  reactions = false,
  note,
}: {
  title?: string;
  titleLines?: 1 | 2;
  byline?: boolean;
  facts: string[];
  reactions?: boolean;
  note: string[];
}) {
  const bars = facts.map((width, index) => (
    <span className={cn("skeleton-block h-2.5 rounded-4", width)} key={index} />
  ));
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
      <span
        className={cn(
          "flex items-center gap-2.5",
          reactions ? "h-6" : "h-[1.5em]",
          FACTS_TYPE,
        )}
      >
        {bars}
        {reactions && (
          <span className={cn(reactionsClass("card"), "ml-auto")}>
            <span className={reactionCardSkeletonClass} />
            <span className={reactionCardSkeletonClass} />
          </span>
        )}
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
