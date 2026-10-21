import type { SocialEntry } from "@/features/activity/types";

/**
 * Which of the feed's two columns each post goes in.
 *
 * The posts were laid in a grid, two to a row, and a row is as tall as its
 * taller post: a session of one line beside a clip was stretched to the
 * clip's 400px, an empty card with its buttons at the bottom (the owner,
 * 2026-10-21: "fica esse vazio gigante dentro dos cards"). Now each column
 * stacks its own posts at their own height, and each post goes under the
 * column that is shorter so far, newest first: the newest at the top left,
 * the next at the top right, then wherever there is less above it.
 *
 * Shorter by an estimate, from what the post holds, never by measuring. The
 * server draws the columns this way and the browser draws the same ones
 * from the same posts, so the feed arrives in its final places and nothing
 * moves when the page wakes up; a measured layout would be one column, or
 * a guess, until the script ran, and then jump. The estimate only has to
 * tell a clip from a one-line session, which is where the space went.
 *
 * A post's place depends only on the posts before it, so posts appended by
 * "Carregar mais" go under the shorter column and the ones already on the
 * page stay where they are.
 *
 * The numbers are the cards' heights in a column of about 550px (measured
 * 2026-10-21). Between 430 and 800px the words move by a line or two and a
 * session's pictures by more, which is what the gap at a column's end is.
 */

/** The frame, the byline, the verb and its chips, and the footer's row. */
const CARD = 190;
/** A shot's or a clip's picture: 16:9 at most 480px wide, at most 280px tall. */
const PICTURE = 210;
/** The panel a sensitive picture waits behind, in the picture's place. */
const SENSITIVE = 90;
/** The cover over a spoiler's text (a review's, or a session's note and pictures). */
const SPOILER = 70;
/**
 * A session's pictures: one alone is as wide as the text, more are two to a
 * row (the gallery's columns depend on the card's width: three to a row in
 * an 800px card, one in a 430px one; two is the middle of that).
 */
const ONE_PICTURE = 250;
const PICTURE_ROW = 127;
/** A review's title, and its line of facts (platinum, platform, journey). */
const TITLE = 30;
const FACTS = 26;
/** The aspects a review scored, one row. */
const ASPECTS = 40;
/** Words: the space above them, then a line per this many characters. */
const TEXT = 18;
const LINE = 21;
const CHARACTERS_PER_LINE = 75;
/** The preview stops at five lines, with a fade, whatever the length. */
const LINES = 5;

function gallery(pictures: number) {
  if (!pictures) return 0;
  return pictures === 1
    ? ONE_PICTURE
    : TEXT + PICTURE_ROW * Math.ceil(pictures / 2);
}

function text(content: string | null | undefined) {
  const length = content?.trim().length ?? 0;
  if (!length) return 0;
  return TEXT + LINE * Math.min(LINES, Math.ceil(length / CHARACTERS_PER_LINE));
}

/** About how tall a post's card is, in pixels. */
export function estimateEntryHeight(entry: SocialEntry) {
  let height = CARD;
  if (entry.kind === "screenshot") {
    if (entry.imageUrl) height += entry.sensitive ? SENSITIVE : PICTURE;
    return height;
  }
  if (entry.kind === "review") {
    if (entry.title) height += TITLE;
    if (entry.mastered || entry.replay || entry.platform || entry.journeyTitle)
      height += FACTS;
    if (entry.aspects?.length) height += ASPECTS;
    if (entry.content?.trim())
      height += entry.spoilers ? SPOILER : text(entry.content);
    return height;
  }
  // A session: its note and pictures, or the one cover over both.
  const pictures = entry.images?.length ?? 0;
  if (entry.spoilers)
    return entry.content?.trim() || pictures ? height + SPOILER : height;
  return (
    height +
    text(entry.content) +
    (entry.sensitive && pictures ? SENSITIVE : gallery(pictures))
  );
}

/** The space under each card in a column. */
const GAP = 16;

/**
 * The feed's posts in two columns: the indices of the posts in each, in the
 * feed's order.
 */
export function streamColumns(entries: readonly SocialEntry[]) {
  const columns: [number[], number[]] = [[], []];
  const heights = [0, 0];
  entries.forEach((entry, index) => {
    // Level columns take the left one, so the newest post opens it.
    const column = heights[1] < heights[0] ? 1 : 0;
    columns[column].push(index);
    heights[column] += estimateEntryHeight(entry) + GAP;
  });
  return columns;
}
