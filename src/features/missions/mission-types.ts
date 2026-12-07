import type { MineralKind } from "@/features/wallet/minerals";

/**
 * What `GET /api/v1/missions` and `GET /api/v1/missions/history` answer.
 * Plain serializable shapes, shared by the route, the page and the header.
 */

export type DailyMission = {
  slug: string;
  /** Its place among the day's missions, from 1. */
  position: number;
  goal: number;
  /** Distinct targets recorded today, which may pass the goal. */
  progress: number;
  done: boolean;
  /** Swapped in today with a mission reroll (since 0163). */
  rerolled?: boolean;
};

export type MissionsAnswer = {
  /** Today in America/Sao_Paulo, YYYY-MM-DD. */
  day: string;
  time_zone: "America/Sao_Paulo";
  /** When the next day's missions begin (00:00 in São Paulo). */
  resets_at: string;
  daily: DailyMission[];
  /** How many of today's missions are done. */
  done: number;
  /** Whether all of them are. */
  complete: boolean;
  streak: {
    current: number;
    best: number;
    protections: number;
    protections_max: number;
    /** Whether today already counts toward it. */
    today: boolean;
    /**
     * Protections bought in the shop (since 0163): held now, at most, and
     * whether one would cover today if it ends with nothing done (one bought
     * cover a week).
     */
    bought?: { held: number; max: number; ready: boolean };
  };
  /** What the shop offers on this page (since 0163). */
  shop?: MissionShopOffers;
  // Since 0158. Optional, so an answer from the build before still reads.
  challenges?: MissionChallenge[];
  rewards?: MissionRewards;
};

/** A price in the shop. */
export type MissionShopPrice = { mineral: MineralKind; price: number };

/**
 * The reroll and the repair as the Missões page offers them. `reason` is
 * null when the reader may use one now (a held one) or buy it now,
 * otherwise the shop's reason (`ShopReason`): trust, balance, or the
 * item's own rule. With one held, only the item's own rule applies: it was
 * paid for.
 */
export type MissionShopOffers = {
  reroll: MissionShopPrice & {
    /** Whether today's swap was used. */
    used: boolean;
    /** Swaps held, bought ahead or given (since 0165); spent before buying. */
    held?: number;
    reason: string | null;
  };
  repair: MissionShopPrice & {
    /** Repairs held (since 0165); spent before buying. */
    held?: number;
    /** The missed day that broke the streak; null when nothing can be repaired. */
    day: string | null;
    /** How long the streak was. */
    restored: number | null;
    /** Until when it can be repaired. */
    until: string | null;
    reason: string | null;
    available_at: string | null;
  };
};

/** A weekly or monthly challenge running today, and the caller's place in it. */
export type MissionChallenge = {
  slug: string;
  period: "WEEK" | "MONTH";
  /** What it counts; a kind this build does not know is left out. */
  kind: string;
  /** A GENRE challenge's genre, as the catalogue names it; null otherwise. */
  genre?: string | null;
  goal: number;
  /** São Paulo days, both included. */
  starts_on: string;
  ends_on: string;
  /** Mineral draws paid when it is completed. */
  reward_draws: number;
  joined: boolean;
  /** Over the whole period, joined or not. */
  progress: number;
  completed: boolean;
  /** How many people joined it and completed it: numbers, never who. */
  people: { joined: number; completed: number };
};

/** Why rewards wait, as the mineral rules decide it for a send. */
export type MissionRewardWait =
  "email_unverified" | "account_too_new" | "account_suspended";

/** Something reached that pays draws not paid yet. */
export type MissionRewardOwed = {
  reward_key: string;
  source: "challenge" | "streak";
  /** The challenge's slug and period, for a challenge. */
  challenge: string | null;
  period: "WEEK" | "MONTH" | null;
  /** The streak's length, for a streak mark. */
  mark: number | null;
  draws: number;
  paid: number;
};

export type MissionRewards = {
  /** Draws reached and not paid yet. */
  ready: number;
  /** Null when they can be claimed now. */
  waiting: MissionRewardWait | null;
  /** For account_too_new: when they can. */
  available_at: string | null;
  owed: MissionRewardOwed[];
};

/** A draw `POST /api/v1/missions/rewards` paid. */
export type ClaimedReward = {
  reward_key: string;
  draw: number;
  mineral: MineralKind;
};

/** Somebody in `GET /api/v1/missions/following`, the reader included. */
export type MissionFollowingPerson = {
  /** From 1, by streak, then missions done this week, then username. */
  place: number;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  /** The shop frame they wear (0164); absent from a build before frames. */
  avatar_frame?: string | null;
  /** The current mission streak, in days. */
  streak: number;
  /** Daily missions done this week, Monday to today in São Paulo. */
  week_done: number;
  /** The reader's own row. */
  you: boolean;
};

/**
 * The reader and the people they follow, at most 20 rows and the reader's
 * own besides when it falls below them.
 */
export type MissionFollowingAnswer = {
  /** Today in America/Sao_Paulo. */
  day: string;
  /** The São Paulo week `week_done` counts, Monday to Sunday. */
  week: { starts_on: string; ends_on: string };
  people: MissionFollowingPerson[];
};

export type MissionHistoryDay = {
  day: string;
  done: number;
  complete: boolean;
  /** A missed day a protection covered. */
  covered: boolean;
  /** What covered it (since 0163): earned, bought, or a repair. */
  covered_by?: "earned" | "bought" | "repair";
};

export type MissionHistoryAnswer = {
  /** YYYY-MM. */
  month: string;
  /** Today in America/Sao_Paulo, so a calendar can mark it. */
  today: string;
  /** Only the days with something to show, in order. */
  days: MissionHistoryDay[];
};
