/**
 * The shapes the console passes around.
 *
 * In one file because every console component shares them, and because the
 * console used to declare them inline next to fifteen hundred lines of
 * markup, where the only way to know what a `Report` was was to scroll.
 */

import type { CommentGif } from "@/features/comments/comment-types";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";

export type ModerationRole = "USER" | "MODERATOR" | "ADMIN";

export type ModerationProfile = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  role: ModerationRole;
  verified: boolean;
  created_at: string;
};

/**
 * Somebody on either side of a report, as `moderation_reports` draws them,
 * or null when the account is gone.
 */
export type ModerationParty = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  role: ModerationRole;
  suspended: boolean;
} | null;

/** Where a comment was posted: enough to name it and link to it. */
export type ModerationPostRef = {
  kind: "REVIEW" | "DIARY" | "LIST" | "SCREENSHOT" | "AWARD" | "PROFILE";
  id: string;
  exists: boolean;
  public_id?: string | null;
  title?: string | null;
  username?: string | null;
  igdb_id?: number | null;
  game_slug?: string | null;
  /** Filled in by the console's read from the catalogue. */
  game_name?: string | null;
  owner?: ModerationParty;
};

/**
 * The thing a report is about, whatever kind it is. Every kind has `kind`,
 * `id` and `exists`; the rest is there when the row still exists, and only
 * the fields that kind has.
 */
export type ModerationTarget = {
  kind: string;
  id: string | null;
  exists: boolean;
  public_id?: string | null;
  deleted?: boolean;
  deleted_at?: string | null;
  title?: string | null;
  excerpt?: string | null;
  /**
   * For a comment: its first line in words, as the thread reads it
   * (`commentFirstLine`), which titles its case. Filled in by the console's
   * read, so the Markdown reading stays out of the console's bundle.
   */
  excerpt_words?: string | null;
  username?: string | null;
  avatar_url?: string | null;
  banner_url?: string | null;
  rating?: number | null;
  rating_mode?: string | null;
  recommended?: boolean | null;
  contains_spoilers?: boolean;
  /**
   * For a comment: staff's own spoiler mark. Its `contains_spoilers` is
   * either its author's mark or this one, and only this one holds whatever
   * the author does.
   */
  staff_spoilers?: boolean;
  sensitive?: boolean;
  visibility?: string | null;
  igdb_id?: number | null;
  game_slug?: string | null;
  /** Filled in by the console's read from the catalogue. */
  game_name?: string | null;
  created_at?: string | null;
  played_on?: string | null;
  minutes?: number | null;
  list_kind?: string | null;
  ranked?: boolean | null;
  item_count?: number | null;
  /**
   * A full address by the time it reaches the client. A clip's (a
   * `SCREENSHOT` whose `media_kind` is 'video') is its poster.
   */
  image_url?: string | null;
  width?: number | null;
  height?: number | null;
  /**
   * A gallery item's kind as the table stores it: 'image' is a shot,
   * 'video' a clip. Absent from a replica on the build before clips, where
   * every one is a shot.
   */
  media_kind?: "image" | "video" | null;
  /** A clip's video, as its key or its address: `getMediaUrl` takes both. */
  video_url?: string | null;
  duration_ms?: number | null;
  parent_id?: string | null;
  /**
   * For a comment: its GIF (migration 0140), as the database stores it; read
   * through `commentGifOf`, which checks it as the routes do. None on a
   * removed comment, whose GIF is forgotten.
   */
  gif?: CommentGif | null;
  /** For a removed comment: taken down by staff rather than by its author. */
  removed_by_staff?: boolean;
  owner?: ModerationParty;
  posted_on?: ModerationPostRef | null;
  /**
   * An Arcade game (`ARCADE_APP`): its store address, its approved icon, the
   * live release's entry URL and the app's state (`listed`, `hidden`,
   * `suspended`...). The approved name is `title` and the developer `owner`.
   */
  slug?: string | null;
  icon_url?: string | null;
  entry_url?: string | null;
  status?: string | null;
  /** For a game: where the newest report was made from. */
  play?: ArcadePlayContext | null;
};

/**
 * Where an Arcade report was made from, as `report_arcade_app` stores it: the
 * play it came from (null from the store page), the release and origin that
 * play was framing, and the newest check of the game at that moment, so a
 * game that changed behind its URL can be told from one that did not.
 */
export type ArcadePlayContext = {
  instance_id: string | null;
  release_id: string | null;
  release_number?: number | null;
  origin: string | null;
  check: {
    id: string;
    passed: boolean;
    checked_at: string;
    changed_since_approval?: boolean | null;
  } | null;
};

export type ModerationReport = {
  id: string;
  reporter_id: string;
  target_profile_id: string | null;
  content_type: string | null;
  content_id: string | null;
  reason: string;
  details: string | null;
  status: string;
  created_at: string;
  updated_at: string | null;
  moderator_note: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  decided_by: string | null;
  critical: boolean;
  /** Other open reports about the same item (or account, for a profile). */
  same_target_open: number;
  /** Other open reports about the same account, whatever they name. */
  same_account_open: number;
  target: ModerationTarget;
  reporter: ModerationParty;
  /** Who took it. */
  reviewer: ModerationParty;
  /** Who resolved or dismissed it. */
  decider: ModerationParty;
};

export type ModerationBan = {
  profile_id: string;
  banned_at: string;
  banned_until: string | null;
  reason: string;
};

/** One entry of an account's history, newest first. */
export type ModerationHistoryEntry = {
  id: string;
  action: string;
  reason: string | null;
  created_at: string;
  report_id: string | null;
  metadata: Record<string, unknown> | null;
  moderator_id: string | null;
  moderator_username: string | null;
  moderator_deleted: boolean;
};

/** What a moderator needs to know about a person before deciding about them. */
export type ModerationAccountRecord = {
  profile_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  role: ModerationRole;
  verified: boolean;
  created_at: string;
  account_age_days: number;
  suspended: boolean;
  banned_at: string | null;
  banned_until: string | null;
  ban_reason: string | null;
  banned_by: string | null;
  warning_count: number;
  ban_count: number;
  removal_count: number;
  reports_received: number;
  open_reports_against: number;
  reports_filed: number;
  reports_filed_dismissed: number;
  warnings: ModerationHistoryEntry[];
  bans: ModerationHistoryEntry[];
  removals: ModerationHistoryEntry[];
};

/** A line of the audit log, as `moderation_audit_log` returns it. */
export type ModerationAction = {
  id: string;
  moderator_id: string | null;
  moderator_username: string | null;
  moderator_display_name: string | null;
  moderator_avatar_url: string | null;
  moderator_deleted: boolean;
  target_profile_id: string | null;
  target_username: string | null;
  target_display_name: string | null;
  target_avatar_url: string | null;
  report_id: string | null;
  action: string;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  /**
   * What the line acted on, in the shape of a report's target, so the same
   * links reach it. Null for a decision about an account, which the target
   * columns already name.
   */
  content: ModerationTarget | null;
};

/** Somebody who can appear in the audit log's moderator filter. */
export type ModerationStaffMember = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  role: ModerationRole;
};

/** What the profile dialog is about to do. */
export type ProfileAction = "WARN" | "BAN" | "UNBAN" | "VERIFY" | "UNVERIFY";

/** What can be marked as a spoiler by staff. */
export type SpoilerKind =
  "REVIEW" | "DIARY" | "SCREENSHOT" | "CONTENT_COMMENT" | "PROFILE_COMMENT";

/**
 * What the removal dialog is about to do.
 *
 * `reports` are the open reports of the case it started from, which the same
 * transaction resolves; empty when it started from the account, with no
 * report to resolve and only the content to take down. A spoiler mark is in
 * here too, because it is the same decision with a lighter outcome: the post
 * stays and gets the warning it should have had.
 */
export type Removal =
  | {
      kind: "COMMENT";
      table: "PROFILE_COMMENT" | "CONTENT_COMMENT";
      reports: string[];
      commentId: string;
    }
  | {
      kind: "SCREENSHOT";
      reports: string[];
      screenshotId: string;
      /**
       * Shot or clip, for the words; unknown where it started from a list
       * that does not say (an account's content), named as either then.
       */
      media?: ScreenshotKind;
    }
  /** A review, a session or a list, which are deleted rather than blanked. */
  | {
      kind: "POST";
      post: "REVIEW" | "DIARY" | "LIST";
      reports: string[];
      postId: string;
    }
  | {
      kind: "SPOILER";
      target: SpoilerKind;
      reports: string[];
      contentId: string;
    };

/**
 * What a removal or a spoiler mark did, as the console's route answers it.
 *
 * `changed` is the database function's own answer: false when the comment or
 * screenshot was already down, or the post already carried the mark, and
 * nothing was done to it. `report` is where the named reports stand
 * afterwards, read in the same transaction: RESOLVED when every one is, the
 * status of one still open otherwise, null when none was named. The console
 * used to call every removal "removed" and its report resolved, and a no-op
 * left the report open behind a card that said otherwise.
 */
export type RemovalOutcome = {
  changed: boolean;
  report: string | null;
  /** When it committed, by the server's clock, as the route answered it. */
  at?: string | null;
};

/** How one report of a bulk decision went. */
export type BulkOutcome = {
  report: string;
  ok: boolean;
  /** The status somebody else left it in, when that is why it was skipped. */
  current: string | null;
  /** The report no longer exists, as when its reporter deleted the account. */
  gone: boolean;
  /**
   * The caller may not decide it: it is about them, or about staff and they
   * are a moderator (`moderate_report`'s 22023 and 42501).
   */
  refused: boolean;
};

/**
 * How urgent a case is, as `moderation_cases` grades it: critical whenever any
 * of its reports names child safety, self-harm or violence; low when spoilers
 * are all it is about; high and normal in between, by volume and the author's
 * history. Only critical is drawn in the danger colour.
 */
export type CasePriority = "critical" | "high" | "normal" | "low";

/** One reason a case was reported for, and by how many of its reports. */
export type CaseReason = { reason: string; count: number };

/**
 * Every report about the same thing, as one piece of work.
 *
 * Content is keyed by its kind and id, an account by `PROFILE` and its id
 * (`case_key` is `<KIND>:<uuid>`; `REPORT:<id>` for a report about an
 * account since deleted). The case is open while any of its reports is OPEN
 * or REVIEWING, and deciding it decides all of those at once. `report_ids`
 * are the open ones while it is open, and every one once closed, with
 * `report_statuses` beside them in the same order.
 */
export type ModerationCase = {
  case_key: string;
  content_type: string | null;
  content_id: string | null;
  target_profile_id: string | null;
  /** OPEN while a report waits, REVIEWING once every open one is taken. */
  status: string;
  open_count: number;
  report_count: number;
  reporter_count: number;
  /** Worst first. */
  reasons: CaseReason[];
  critical: boolean;
  priority: number;
  priority_level: CasePriority;
  first_reported_at: string;
  last_reported_at: string;
  /** Who has it under review, when somebody has. */
  claimed_by: ModerationParty;
  claimed_by_me: boolean;
  report_ids: string[];
  /** Each report's status, in the order of `report_ids`. */
  report_statuses: string[];
  /** When the last decision closed it; null while it is open. */
  decided_at: string | null;
  target: CaseTarget;
  /** Who posted the content, or the account itself for a profile case. */
  author: ModerationParty;
  /** The author's other open cases, not counting this one. */
  author_open_cases: number;
  /** Upheld actions against the author in the last 90 days. */
  author_upheld_90d: number;
};

/**
 * What a case is about. In the list, the preview every report target has; in
 * the case itself, also `body` (the whole text, where the preview stops at
 * 500 characters), `parent` (the comment a reply answered) and `items` (a
 * list's first games).
 */
export type CaseTarget = ModerationTarget & {
  body?: string | null;
  parent?: {
    id: string;
    excerpt: string | null;
    /** Its GIF, when it has one (migration 0140). */
    gif?: CommentGif | null;
    deleted: boolean;
    owner: ModerationParty;
  } | null;
  items?: {
    igdb_id: number | null;
    game_slug: string | null;
    position: number | null;
    /** Filled in by the console's read from the catalogue. */
    game_name?: string | null;
  }[];
};

/** How often a reporter's reports were upheld: the weight their word carries. */
export type ReporterStats = {
  filed: number;
  resolved: number;
  dismissed: number;
  open?: number;
};

/** One report inside a case. */
export type CaseReport = {
  id: string;
  reason: string;
  details: string | null;
  status: string;
  created_at: string;
  updated_at: string | null;
  moderator_note: string | null;
  reviewed_at: string | null;
  reviewer: ModerationParty;
  decider: ModerationParty;
  decided_at: string | null;
  reporter: ModerationParty;
  reporter_stats: ReporterStats | null;
  /** An Arcade report's play context; absent for every other kind. */
  play?: ArcadePlayContext | null;
};

/**
 * The author's record as `moderation_case` sends it: the account record's
 * names without its history lists, each count one kind of action only
 * (`ban_count` suspensions, `unban_count` reinstatements), and the upheld
 * actions of the last 90 days.
 */
export type CaseAuthorRecord = {
  profile_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  role: ModerationRole;
  verified: boolean;
  created_at: string;
  account_age_days: number;
  suspended: boolean;
  banned_at: string | null;
  banned_until: string | null;
  ban_reason: string | null;
  warning_count: number;
  ban_count: number;
  unban_count?: number;
  removal_count: number;
  spoiler_count?: number;
  upheld_90d?: number;
  reports_received: number;
  open_reports_against: number;
};

/** Another open case about the same author, to go to from this one. */
export type CaseSibling = {
  case_key: string;
  content_type: string | null;
  priority_level: CasePriority;
  reasons: CaseReason[];
  open_count: number;
  last_reported_at: string;
};

/**
 * A line of a case's history: an audit line, or the REPORT_* lines one
 * decision wrote in one instant folded into one by the database (0124):
 * `count` of them, over `report_ids` (`report_id` is the first).
 */
export type CaseHistoryLine = ModerationAction & {
  /** How many audit lines this one stands for; 1 when none was folded. */
  count: number;
  /** The reports the folded lines were about; [] when none. */
  report_ids: string[];
};

/** Everything the case view draws, read when the case is opened. */
export type ModerationCaseDetail = {
  case: ModerationCase;
  /** Open first, newest first. */
  reports: CaseReport[];
  /**
   * Audit lines about this case's reports and content, newest first, the
   * same move over many reports folded into one (`CASE_HISTORY_LIMIT` of
   * them at most).
   */
  history: CaseHistoryLine[];
  /** Null when the account is gone. */
  author_record: CaseAuthorRecord | null;
  author_other_cases: CaseSibling[];
};

/** The numbers over the queue. */
export type ModerationOverview = {
  open_cases: number;
  open_reports: number;
  critical_open: number;
  oldest_open_at: string | null;
  mine_reviewing: number;
  resolved_today: number;
  dismissed_today: number;
  median_decision_seconds_7d: number | null;
  per_day?: { day: string; received: number; decided: number }[] | null;
  /** The zone "today" is counted in. */
  time_zone?: string | null;
};

/** What an account can post, and what the console lists back. */
export type ModerationWrittenKind =
  | "REVIEW"
  | "DIARY"
  | "LIST"
  | "PROFILE_COMMENT"
  | "CONTENT_COMMENT"
  | "SCREENSHOT"
  /** A game the account publishes on Arcade: suspended there, not removed. */
  | "ARCADE_APP";

/** A piece of an account's own content, as the console lists it. */
export type ModerationWritten = {
  kind: ModerationWrittenKind;
  id: string;
  body: string;
  /**
   * A comment's GIF, as `moderation_account_content` sends it; absent from
   * a database whose function does not, where the row has its words alone.
   */
  gif?: CommentGif | null;
  context: string;
  /** For a review, a session or a screenshot: its game, by the catalogue. */
  context_title?: string | null;
  created_at: string;
  removed: boolean;
};
