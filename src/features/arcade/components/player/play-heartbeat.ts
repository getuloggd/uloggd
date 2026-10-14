import type { HeartbeatResponse } from "@/features/arcade/contracts";

/** Without a heartbeat answer for this long, the frame goes (`arcade.md` 4.5). */
export const HEARTBEAT_LOST_MS = 2 * 60_000;

/** What a heartbeat reads and changes on the play it carries. */
export type BeatingPlay = {
  ended: boolean;
  /** The grant's scopes; replaced, never edited, whenever they change. */
  scopes: string[];
  /** When the last heartbeat was answered (at launch, before the first). */
  lastOk: number;
  /** Beats sent and not settled yet, by an answer or a failure. */
  inFlight: number;
};

export type HeartbeatEnding = "lost" | "killed" | "revoked";

function sameScopes(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((scope) => b.includes(scope));
}

/**
 * One heartbeat of a play, kept apart from the player so its rules can be
 * tested on their own (`arcade.md` 4.5).
 *
 * The two-minute rule is checked when a beat fails, and before a beat while
 * an earlier one is still unsettled: a request that never settles (a stalled
 * connection) never fails either, and the game would otherwise outlive the
 * rule by however long the browser and the edge let a request hang. With
 * nothing in flight, an old last answer only means the timers were held (a
 * phone that put the tab away, a laptop that slept), so the beat is sent and
 * its answer or its failure decides. An answer's scopes are read against the
 * scopes the play had when the beat was sent: a consent given while it was
 * in flight replaced them, and the answer, read on the server before the
 * consent was written, would take the new grant away again. A closed play is
 * closed whenever it was asked.
 */
export async function heartbeat(
  current: BeatingPlay,
  io: {
    /** False once the page has moved on to another play. */
    live: () => boolean;
    send: () => Promise<HeartbeatResponse>;
    finish: (why: HeartbeatEnding, closeCode?: 4003 | 4010) => void;
    /** The grant changed elsewhere (Settings, another tab). */
    scopesChanged: (scopes: string[]) => void;
  },
) {
  const lapsed = () => Date.now() - current.lastOk >= HEARTBEAT_LOST_MS;
  if (!io.live() || current.ended) return;
  if (current.inFlight > 0 && lapsed()) return io.finish("lost");
  const asked = current.scopes;
  let answer: HeartbeatResponse;
  current.inFlight += 1;
  try {
    answer = await io.send();
  } catch {
    if (io.live() && !current.ended && lapsed()) io.finish("lost");
    return;
  } finally {
    current.inFlight -= 1;
  }
  if (!io.live() || current.ended) return;
  current.lastOk = Date.now();
  if (answer.state === "closed") {
    const code = answer.close_code === 4003 ? 4003 : 4010;
    return io.finish(code === 4003 ? "revoked" : "killed", code);
  }
  if (current.scopes !== asked) return;
  if (!sameScopes(answer.scopes, current.scopes)) {
    current.scopes = [...answer.scopes];
    io.scopesChanged(current.scopes);
  }
}
