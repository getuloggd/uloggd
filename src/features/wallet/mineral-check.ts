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
 * What claims have paid that no notice has taken yet.
 *
 * A claim can answer before the shell's notice is listening: on a hard load
 * of your own profile its request leaves with the page, and the notice's
 * first read, made after the claim paid, would count those draws as already
 * seen and never tell them. So the batch waits here as well as travelling
 * on the event, and the notice takes it once its first read has landed
 * (`takeAnnouncedMinerals`).
 */
let announced: PaidMineral[] = [];

/**
 * What a claim (`POST /minerals`) just paid, handed to the notice. Without
 * it the next check would find those draws missing from what it had read
 * and tell them again, later, for something else.
 */
export function announceMinerals(paid: PaidMineral[]) {
  if (!paid.length) return;
  announced = [...announced, ...paid];
  dispatch({ paid });
}

/** What claims have paid since the notice last asked, handed over once. */
export function takeAnnouncedMinerals(): PaidMineral[] {
  const taken = announced;
  announced = [];
  return taken;
}

/** Oldest first: the ledger's key grows with every draw. */
const byLevel = (a: PaidMineral, b: PaidMineral) => a.level - b.level;

/**
 * The draws in a read that are not in `known`, oldest first: what a check
 * has found since the last read. The ledger is only ever added to, so a
 * draw that was there before is there again.
 */
export function unseenDraws(
  known: ReadonlySet<number>,
  read: readonly PaidMineral[],
): PaidMineral[] {
  return read.filter((draw) => !known.has(draw.level)).sort(byLevel);
}

/**
 * What the notice has seen and told, kept out of the component so its rules
 * are tested as behaviour rather than read in its source.
 *
 * - `baseline`, the first read: what is already in the wallet is not news,
 *   so it tells nothing. A failed read (`null`) leaves nothing to compare
 *   with, and the first read that lands after it takes its place, silent
 *   too.
 * - `found`, a read after something that scores: the draws that were not
 *   there before, oldest first, as one batch, which is one notice (or joins
 *   the one on screen).
 * - `paid`, a claim's answer: told as it is, whether or not a read already
 *   has those draws, since the read may have landed after the claim paid.
 *
 * Each returns what to tell, and nothing is told twice: a hand-over and a
 * read that both carry a draw tell it once, whichever comes first. What is
 * returned counts as told whether or not the reader wants notices, so
 * turning them on again does not bring back old news.
 */
export function createMineralTracker() {
  /** Every draw read or handed over. */
  const known = new Set<number>();
  /** The draws already told. */
  const told = new Set<number>();
  /** Whether a read has landed: until one has, nothing is new. */
  let compared = false;

  function tell(draws: readonly PaidMineral[]) {
    const fresh: PaidMineral[] = [];
    for (const draw of [...draws].sort(byLevel)) {
      if (told.has(draw.level)) continue;
      told.add(draw.level);
      fresh.push(draw);
    }
    return fresh;
  }

  return {
    baseline(read: readonly PaidMineral[] | null): PaidMineral[] {
      if (!read) return [];
      for (const draw of read) known.add(draw.level);
      compared = true;
      return [];
    },
    found(read: readonly PaidMineral[] | null): PaidMineral[] {
      if (!read) return [];
      const found = unseenDraws(known, read);
      for (const draw of found) known.add(draw.level);
      if (!compared) {
        compared = true;
        return [];
      }
      return tell(found);
    },
    paid(draws: readonly PaidMineral[]): PaidMineral[] {
      for (const draw of draws) known.add(draw.level);
      return tell(draws);
    },
  };
}

/**
 * One read at a time for the checks. A check asked for while a read is out
 * becomes one more read after it, however many arrive meanwhile, so a burst
 * of writes reads twice at most and what it drew is told together. The
 * second read is needed: the first may have left before the last write
 * landed.
 */
export function oneReadAtATime(read: () => Promise<void>) {
  let reading = false;
  let again = false;
  return async function check() {
    if (reading) {
      again = true;
      return;
    }
    reading = true;
    try {
      do {
        again = false;
        await read();
      } while (again);
    } finally {
      reading = false;
    }
  };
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
