import "server-only";
import { getGamesByIds, type Game } from "@/integrations/igdb/igdb";
import { isBeforeRelease, releaseDay } from "@/features/journal/session-dates";
import { ApiFailure } from "@/server/api/route";

/**
 * The days a write would give a session, by the body field each one came in
 * as, so a refusal can name the field a client has to change. A field with
 * nothing to check (absent, or left as it was) is null.
 */
export type SessionDays = Record<string, string | readonly string[] | null>;

/** How the release is found: the catalogue's own lookup, or a test's. */
export type ReleaseLookup = (
  ids: number[],
) => Promise<Pick<Game, "id" | "releaseTimestamp">[]>;

const listed = (value: SessionDays[string]) =>
  value == null ? [] : typeof value === "string" ? [value] : value;

/**
 * Refuses a session dated before its game came out, once the release is
 * known (`session-dates.ts` has the rule and its day of grace).
 *
 * The first field in `days` with a day too early is the one named. A release
 * the catalogue does not give refuses nothing: the product database holds no
 * release date, so the catalogue being down or not knowing the game must not
 * stop anybody from logging.
 */
export function refuseBeforeRelease(
  releaseTimestamp: number | null | undefined,
  days: SessionDays,
) {
  for (const [field, value] of Object.entries(days)) {
    if (!listed(value).some((day) => isBeforeRelease(day, releaseTimestamp)))
      continue;
    const release_date = releaseDay(releaseTimestamp);
    throw new ApiFailure(
      "invalid_request",
      `A session cannot be dated before the game came out (${release_date}).`,
      { reason: "before_release", field, release_date },
    );
  }
}

/**
 * The same refusal, looking the game's release up first.
 *
 * Nothing is looked up when there is no day to check, which is what lets an
 * edit that leaves the dates alone (a note, the pictures, a flag) go through
 * on a session dated before the rule existed, without asking the catalogue.
 * `getGamesByIds` answers no game when the catalogue cannot be read, which
 * is a release nobody knows, so a catalogue outage refuses nothing.
 */
export async function refuseSessionBeforeRelease(
  gameId: number,
  days: SessionDays,
  lookup: ReleaseLookup = getGamesByIds,
) {
  if (!Object.values(days).some((value) => listed(value).length > 0)) return;
  const game = (await lookup([gameId])).find((one) => one.id === gameId);
  refuseBeforeRelease(game?.releaseTimestamp, days);
}
