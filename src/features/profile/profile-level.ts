/** Activities that earn XP, as named by `public.profile_xp_rates()`. */
export type XpActivity =
  "REVIEW" | "JOURNEY" | "LIST" | "SESSION" | "SCREENSHOT" | "COMMENT" | "GAME";

/**
 * One line of the breakdown, exactly as the database scored it.
 *
 * `count` is what someone has and `scored` is what counted, which differ only
 * for a library past its cap. `tenths` is the rate and `earned_tenths` what
 * the line contributed, both in tenths of a point so nothing is rounded before
 * the total is.
 *
 * This replaces a copy of the rates that lived here. That copy went stale
 * twice while the numbers were being tuned, and the dialog explained a scheme
 * the database had stopped using; a test caught it both times, which is the
 * point at which duplication should stop rather than be watched.
 */
export type XpSource = {
  activity: XpActivity;
  count: number;
  scored: number;
  tenths: number;
  earned_tenths: number;
};

/** One profile's standing, as returned by the `profile_level` function. */
export type ProfileLevel = {
  level: number;
  xp: number;
  level_floor: number;
  next_level_at: number;
  sources: XpSource[];
};

/** How many tenths make one XP, mirroring `profile_xp_tenths()`. */
export const XP_TENTHS = 10;

/** Exact XP before the database floors the public whole-point total. */
export function profileXpTenths(standing: Pick<ProfileLevel, "sources">) {
  return standing.sources.reduce(
    (total, source) => total + source.earned_tenths,
    0,
  );
}

/** Tenths as a readable number of points, for printing a rate or a subtotal. */
export function points(tenths: number) {
  return tenths / XP_TENTHS;
}

/**
 * The total as the breakdown adds up, tenths included.
 *
 * The database floors the public total once, after summing the lines in
 * tenths, so a dialog that printed the floored total over its lines showed a
 * sum the lines did not reach and needed a note to explain it. Printed with
 * its tenths, the total is the lines' sum. It reaches the same level either
 * way: the thresholds are whole points.
 *
 * Falls back to the floored total when the lines do not floor to it (a
 * standing that arrived without its lines), rather than printing nothing.
 */
export function exactXp(standing: Pick<ProfileLevel, "xp" | "sources">) {
  const exact = points(profileXpTenths(standing));
  return Math.floor(exact) === standing.xp ? exact : standing.xp;
}

/**
 * Where a standing is between two thresholds, which is how near the next
 * mineral is: the wallet's next draw reads it, the only surface left since
 * the site stopped showing levels and points (2026-10-21). The ring, the
 * breakdown, the dialogs and the XP card read it too while they lasted, and
 * used to read it three ways (the floored total, the exact one, and the
 * floored total minus the floor), so one standing showed "0 / 8" in the
 * wallet, "0,1 / 8" on reaching the level and a ring at zero. It reads the
 * exact total. The level itself is still the database's.
 */
export function levelPosition(standing: ProfileLevel) {
  const xp = exactXp(standing);
  // Worked out in whole tenths, as the database sums them: in points,
  // 12 - 4.1 is 7.8999... and 0.1 of 8 is 1.2499...%.
  const inTenths = {
    xp: Math.round(xp * XP_TENTHS),
    level_floor: standing.level_floor * XP_TENTHS,
    next_level_at: standing.next_level_at * XP_TENTHS,
  };
  return {
    level: standing.level,
    next: standing.level + 1,
    xp,
    floor: standing.level_floor,
    ceiling: standing.next_level_at,
    progress: levelProgress(inTenths),
    remaining: points(xpToNextLevel(inTenths)),
  };
}

export type LevelPosition = ReturnType<typeof levelPosition>;

/**
 * How far through the current level, from 0 to 1.
 *
 * Guards the denominator: the width is a difference between two values the
 * database hands over together, and a zero one would divide an empty ring by
 * nothing rather than drawing it empty.
 */
export function levelProgress(standing: {
  xp: number;
  level_floor: number;
  next_level_at: number;
}) {
  const width = standing.next_level_at - standing.level_floor;
  if (width <= 0) return 0;
  const into = standing.xp - standing.level_floor;
  return Math.min(1, Math.max(0, into / width));
}

/** XP still to earn before the next level. */
export function xpToNextLevel(standing: { xp: number; next_level_at: number }) {
  return Math.max(0, standing.next_level_at - standing.xp);
}
