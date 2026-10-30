import "server-only";
import { ApiFailure } from "@/server/api/route";

/**
 * The refusals of a pyramid's board and a bingo card, as the API answers
 * them: the class the generic mapping would give, plus a `reason` the
 * interface turns into its own words in three languages, since the
 * database's message is one English sentence.
 *
 * Only the sentences migration 0142 raises on purpose are known here, word
 * for word. Anything else falls through to `apiRoute`'s own reading, which
 * keeps a 22023's message and hides every unplanned one.
 */
const KNOWN = new Map<
  string,
  {
    code: "invalid_request" | "conflict";
    reason: string;
    said: string;
    field?: string;
  }
>([
  [
    "22023:a pyramid has five rows",
    {
      code: "invalid_request",
      reason: "pyramid_rows",
      said: "A pyramid has exactly five rows.",
      field: "tiers",
    },
  ],
  [
    "22023:a pyramid row is full",
    {
      code: "invalid_request",
      reason: "pyramid_row_full",
      said: "A pyramid's k-th row holds at most k games.",
      field: "items",
    },
  ],
  [
    "22023:bingo card is full",
    {
      code: "invalid_request",
      reason: "card_full",
      said: "The card already holds 24 games.",
    },
  ],
  [
    "22023:invalid cell",
    {
      code: "invalid_request",
      reason: "invalid_cell",
      said: "cell must be 0 to 24, and never 12, the FREE centre.",
      field: "cell",
    },
  ],
  [
    "23505:cell taken",
    {
      code: "conflict",
      reason: "cell_taken",
      said: "Another game is in that cell.",
      field: "cell",
    },
  ],
  [
    "22023:not a bingo card",
    {
      code: "invalid_request",
      reason: "not_a_card",
      said: "That list is not a bingo card.",
    },
  ],
  [
    "22023:not on this card",
    {
      code: "invalid_request",
      reason: "not_on_card",
      said: "Every id must be a game on this card.",
      field: "item_ids",
    },
  ],
]);

export function listRefusal(error: unknown): ApiFailure | null {
  const { code, message } = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
  };
  if (typeof code !== "string" || typeof message !== "string") return null;
  const known = KNOWN.get(`${code}:${message.replace(/^[a-z_]+: /, "")}`);
  if (!known) return null;
  return new ApiFailure(known.code, known.said, {
    reason: known.reason,
    ...(known.field ? { field: known.field } : {}),
  });
}
