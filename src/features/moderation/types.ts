/**
 * The shapes the console passes around.
 *
 * In one file because every console component shares them, and because the
 * console used to declare them inline next to fifteen hundred lines of
 * markup, where the only way to know what a `Report` was was to scroll.
 */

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
  username?: string | null;
  avatar_url?: string | null;
  banner_url?: string | null;
  rating?: number | null;
  rating_mode?: string | null;
  recommended?: boolean | null;
  contains_spoilers?: boolean;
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
  /** A full address by the time it reaches the client. */
  image_url?: string | null;
  width?: number | null;
  height?: number | null;
  parent_id?: string | null;
  /** For a removed comment: taken down by staff rather than by its author. */
  removed_by_staff?: boolean;
  owner?: ModerationParty;
  posted_on?: ModerationPostRef | null;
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
 * `reportId` is null when the removal started from the account rather than
 * from a report: there is then no report to resolve, only the content to take
 * down. A spoiler mark is in here too, because it is the same decision with a
 * lighter outcome: the post stays and gets the warning it should have had.
 */
export type Removal =
  | {
      kind: "COMMENT";
      table: "PROFILE_COMMENT" | "CONTENT_COMMENT";
      reportId: string | null;
      commentId: string;
    }
  | { kind: "SCREENSHOT"; reportId: string | null; screenshotId: string }
  /** A review, a session or a list, which are deleted rather than blanked. */
  | {
      kind: "POST";
      post: "REVIEW" | "DIARY" | "LIST";
      reportId: string | null;
      postId: string;
    }
  | {
      kind: "SPOILER";
      target: SpoilerKind;
      reportId: string | null;
      contentId: string;
    };

/**
 * What a removal or a spoiler mark did, as the console's route answers it.
 *
 * `changed` is the database function's own answer: false when the comment or
 * screenshot was already down, or the post already carried the mark, and
 * nothing was done to it. `report` is the status the named report is in
 * afterwards, read in the same transaction (null when none was named). The
 * console used to call every removal "removed" and its report resolved, and
 * a no-op left the report open behind a card that said otherwise.
 */
export type RemovalOutcome = { changed: boolean; report: string | null };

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

/** What an account can post, and what the console lists back. */
export type ModerationWrittenKind =
  | "REVIEW"
  | "DIARY"
  | "LIST"
  | "PROFILE_COMMENT"
  | "CONTENT_COMMENT"
  | "SCREENSHOT";

/** A piece of an account's own content, as the console lists it. */
export type ModerationWritten = {
  kind: ModerationWrittenKind;
  id: string;
  body: string;
  context: string;
  created_at: string;
  removed: boolean;
};
