import "server-only";
import {
  forgetPlay,
  readPlay,
  rememberPlay,
  type ArcadePlay,
} from "./arcade-cache";

/**
 * A running play as Redis remembers it, for the heartbeat.
 *
 * The heartbeat comes every 30 seconds from every open game, and the play
 * row is written at most every 2 minutes, so most beats should not touch the
 * database. What a beat needs without it: whose play it is and which frame,
 * when it was last written, the scopes the game holds (so a revoked grant is
 * noticed), the active seconds of the beats not yet written, so a reviewer's
 * minutes of play are all counted, and the play's role and the game's slug,
 * so a player's beat can ask whether the game is still on the air without
 * asking about this one play.
 *
 * All of these but the first four are optional in the cache: an entry
 * without them (written by an older build during a deploy, or unreadable)
 * makes `carries` false, and that beat writes to the database instead:
 * costlier, never wrong.
 */
export type RememberedPlay = ArcadePlay;

/** The caller's own play of that frame, or null (not cached, someone else's, Redis down). */
export async function recallPlay(
  instanceId: string,
  profileId: string,
  frameId: string | null,
): Promise<RememberedPlay | null> {
  try {
    const play = await readPlay(instanceId);
    if (!play || play.profileId !== profileId) return null;
    if (frameId !== null && play.frameId !== frameId) return null;
    return play;
  } catch {
    return null;
  }
}

/** Whether this cache keeps the heartbeat's own fields. */
export function carries(play: RememberedPlay) {
  return typeof play.pendingSeconds === "number" && Array.isArray(play.scopes);
}

/**
 * The slug of a live play's game, when this play may be answered from the
 * game's shared state: only a player's. A reviewer's or an owner's play is
 * judged by rules of its own (review admits a suspended game, a test a
 * hidden one), and an entry without a role is from an older build; both go
 * to the database on every beat.
 */
export function sharedStateSlug(play: RememberedPlay) {
  return play.role === "player" && typeof play.slug === "string"
    ? play.slug
    : null;
}

export async function keepPlay(instanceId: string, play: RememberedPlay) {
  try {
    await rememberPlay(instanceId, play);
  } catch {
    // A cache that is down only means the next beat asks the database.
  }
}

/**
 * Forgets plays, so their next beat asks the database: after the play ended,
 * or after the grant it remembers the scopes of changed.
 */
export async function forgetPlays(instanceIds: readonly string[]) {
  await Promise.all(
    instanceIds.map(async (instanceId) => {
      try {
        await forgetPlay(instanceId);
      } catch {
        // The entry lives 10 minutes at most, and a play that ended or lost
        // its grant is refused by the database whatever the cache says.
      }
    }),
  );
}
