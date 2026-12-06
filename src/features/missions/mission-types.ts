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
  };
};

export type MissionHistoryDay = {
  day: string;
  done: number;
  complete: boolean;
  /** A missed day a protection covered. */
  covered: boolean;
};

export type MissionHistoryAnswer = {
  /** YYYY-MM. */
  month: string;
  /** Today in America/Sao_Paulo, so a calendar can mark it. */
  today: string;
  /** Only the days with something to show, in order. */
  days: MissionHistoryDay[];
};
