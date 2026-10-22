import { MINERAL_ART, type MineralKind } from "@/features/wallet/minerals";

/**
 * Asking whether something just done paid a mineral.
 *
 * The database draws one when an activity is written (the `settle_minerals`
 * statement triggers, after an insert into any of the tables that score),
 * so the browser has nothing to claim: it only has to look. Every place that
 * creates something that scores (a game added, a session, a review, a list,
 * a journey, a gallery item, a comment, an import) raises this one event on
 * `window`, and the notice in the shell (`mineral-notices.tsx`) reads the
 * reader's own draws again and says which are new. Removing something never
 * pays and never takes a draw back, so nothing that only deletes asks.
 *
 * It replaced the XP card's refresh event when the levels left the site
 * (2026-10-21): the points still count behind the scenes, and a draw is the
 * only thing about them anybody is told.
 */
export const MINERAL_CHECK_EVENT = "uloggd:mineral-check";

/**
 * A draw, as `/minerals` answers with it. `level` is the ledger's own key
 * (one draw per threshold, `UNIQUE (profile_id, level)`), read here only to
 * tell one draw from another and never shown.
 */
export type PaidMineral = { level: number; mineral: MineralKind };

export type MineralCheckDetail = {
  /** Draws a claim has just paid and answered with, to be told as they are. */
  paid?: PaidMineral[];
};

function dispatch(detail: MineralCheckDetail) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<MineralCheckDetail>(MINERAL_CHECK_EVENT, { detail }),
  );
}

/** After writing something that scores: look for a new draw. */
export function requestMineralCheck() {
  dispatch({});
}

/**
 * What a claim (`POST /minerals`) just paid, handed to the notice. Without
 * it the next check would find those draws missing from what it had read
 * and tell them again, later, for something else.
 */
export function announceMinerals(paid: PaidMineral[]) {
  if (paid.length) dispatch({ paid });
}

/**
 * The draws in a read that are not in `known`, oldest first: what a check
 * has found since the last read. The ledger is only ever added to, so a
 * draw that was there before is there again.
 */
export function unseenDraws(
  known: ReadonlySet<number>,
  read: readonly PaidMineral[],
): PaidMineral[] {
  return read
    .filter((draw) => !known.has(draw.level))
    .sort((a, b) => a.level - b.level);
}

/** Commonest first, rarest last: the wallet's order (`MineralKind`). */
const ORDER = Object.keys(MINERAL_ART) as MineralKind[];

/**
 * Several draws as the notice lists them: one row per mineral with how many,
 * in the wallet's order, so an import that paid twelve reads as four kinds
 * rather than twelve pictures.
 */
export function drawSummary(draws: readonly PaidMineral[]) {
  const counts = new Map<MineralKind, number>();
  for (const draw of draws)
    counts.set(draw.mineral, (counts.get(draw.mineral) ?? 0) + 1);
  return ORDER.filter((mineral) => counts.has(mineral)).map((mineral) => ({
    mineral,
    count: counts.get(mineral)!,
  }));
}
