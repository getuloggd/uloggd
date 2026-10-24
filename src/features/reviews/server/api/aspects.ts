import "server-only";
import { ApiFailure } from "@/server/api/route";

/**
 * What create_review and update_review take, refused here first with the
 * field's own words, where the database answers any of them as a bare
 * "invalid aspect". Counted as it counts them, in code points
 * (`char_length`), where an emoji is one.
 */
const MOST_ASPECTS = 8;
const LABEL_MAX = 32;
const NOTE_MAX = 240;

const codePoints = (text: string) => [...text].length;

/**
 * The scored parts of a review: story, combat, whatever the author named.
 *
 * Validated here and handed to the database as one jsonb value, because that
 * is how create_review takes them: the rows are written inside the same
 * transaction as the review, so a review can never exist with half its
 * aspects attached.
 */
export function aspects(body: Record<string, unknown>) {
  const value = body.aspects;
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MOST_ASPECTS)
    throw new ApiFailure(
      "invalid_request",
      `aspects must be a list of at most ${MOST_ASPECTS} scored parts.`,
    );

  return value.map((one) => {
    const row = one as Record<string, unknown>;
    const label = typeof row?.label === "string" ? row.label.trim() : "";
    const rating = row?.rating;
    if (!label || codePoints(label) > LABEL_MAX)
      throw new ApiFailure(
        "invalid_request",
        `every aspect needs a label of 1 to ${LABEL_MAX} characters.`,
      );
    if (typeof rating !== "number" || !Number.isInteger(rating))
      throw new ApiFailure(
        "invalid_request",
        "every aspect needs a whole rating.",
      );
    // Refused rather than cut: the cut this replaced kept 500 UTF-16 units,
    // which the database refused past 240 code points anyway, and a cut can
    // split an emoji in two. The note is the caption dialect's Markdown,
    // stored trimmed, and an empty one is no note.
    const note = typeof row?.note === "string" ? row.note.trim() : null;
    if (note && codePoints(note) > NOTE_MAX)
      throw new ApiFailure(
        "invalid_request",
        `every aspect's note must be text of at most ${NOTE_MAX} characters.`,
      );
    return { label, rating, note: note || null, custom: row?.custom === true };
  });
}
