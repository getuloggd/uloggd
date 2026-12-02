import "server-only";
import { inArray, sql } from "drizzle-orm";
import { ownedDatabase } from "@/server/db/owned-database";
import type { DomainDatabase } from "@/server/db/domain-database";
import { settleDatabase } from "@/server/db/settle-database";
import { profileModerationState } from "@/server/db/schema/domain";
import type { AuthUser } from "@/server/auth/session";
import type {
  CaseHistoryLine,
  CaseReport,
  CaseTarget,
  ModerationAction,
  ModerationBan,
  ModerationCase,
  ModerationCaseDetail,
  ModerationOverview,
  ModerationPostRef,
  ModerationProfile,
  ModerationStaffMember,
} from "@/features/moderation/types";
import {
  MODERATION_REPORT_STATE_VALUES,
  MODERATION_AUDIT_PAGE_SIZE,
  MODERATION_CASE_PAGE_SIZE,
  clampPage,
  moderationTimeZone,
  type ModerationStatus,
} from "@/features/moderation/moderation";
import { commentFirstLine } from "@/features/comments/comment-text";
import { bioExcerpt } from "@/features/moderation/server/target-excerpt";
import { caseKeyFor, parseCaseKey } from "@/features/moderation/case-key";
import { priorityLevel } from "@/features/moderation/cases";
import {
  caseSearch,
  caseStatusParam,
  effectiveSort,
  type ModerationView,
  type QueueState,
} from "@/features/moderation/queue-filters";
import { resolveMediaValues } from "@/features/media/media-url";
import { getGamesForRows } from "@/integrations/igdb/igdb";

/**
 * What the console reads, one view at a time.
 *
 * It used to read everything on every request: the queue, every record the
 * queue named, the audit page, the staff list and the account search, for a
 * moderator who was looking at one of the three. Each view now reads what it
 * draws, and the case beside the queue is read when it is opened (on the
 * server for an address that names one, through the route afterwards).
 */

export const moderationStateFields = {
  profile_id: profileModerationState.profileId,
  banned_at: profileModerationState.bannedAt,
  banned_until: profileModerationState.bannedUntil,
  reason: profileModerationState.reason,
};

type Database = DomainDatabase;

export function readModerationStates(owner: AuthUser, ids: string[]) {
  return ownedDatabase(owner, (db) =>
    db
      .select(moderationStateFields)
      .from(profileModerationState)
      .where(inArray(profileModerationState.profileId, ids)),
  );
}

/**
 * The open reports, for whoever polls them, and whether the reader is staff
 * at all: the reader answers anybody else with no rows.
 */
async function openReports(db: Database) {
  const rows = (
    await db.execute<{ status: string; report_count: string | number }>(
      sql`select status, report_count from public.moderation_report_counts(report_reason=>${null}::text,target_kind=>${null}::text)`,
    )
  ).rows;
  const counts = Object.fromEntries(
    MODERATION_REPORT_STATE_VALUES.map((status) => [
      status,
      Number(rows.find((row) => row.status === status)?.report_count ?? 0),
    ]),
  ) as Record<Exclude<ModerationStatus, "ALL">, number>;
  return { open: counts.OPEN, staff: rows.length > 0 };
}

/**
 * How many reports are waiting, for whoever polls it. Null for anybody who
 * is not staff: the reader answers them with no rows at all.
 */
export function readOpenReportCount(owner: AuthUser) {
  return ownedDatabase(owner, async (db) => {
    const { open, staff } = await openReports(db);
    return staff ? open : null;
  });
}

type GameRef = {
  igdb_id?: number | null;
  game_slug?: string | null;
  game_name?: string | null;
};

/**
 * The game each preview points at, by name. The previews carry only the id
 * and slug, and a case that says a review is about "super-mario-bros" makes a
 * moderator translate it back into a game.
 */
async function nameGames(targets: (CaseTarget | null | undefined)[]) {
  const refs = targets.flatMap((target) => {
    if (!target) return [];
    const all: GameRef[] = [target];
    if (target.posted_on) all.push(target.posted_on as ModerationPostRef);
    // A list's first games, named like the rest.
    if (Array.isArray(target.items)) all.push(...target.items);
    return all.filter((ref) => Boolean(ref.igdb_id));
  });
  if (!refs.length) return;
  const games = await getGamesForRows(
    refs.map((ref) => ({
      igdb_id: ref.igdb_id ?? null,
      game_slug: ref.game_slug ?? null,
    })),
  ).catch(() => []);
  const byId = new Map(games.map((game) => [game.id, game.name]));
  for (const ref of refs) ref.game_name = byId.get(Number(ref.igdb_id)) ?? null;
}

/** The SQLSTATE an error carries, on it or on the driver's error inside. */
function databaseCode(error: unknown) {
  const outer = (error ?? {}) as { code?: unknown; cause?: { code?: unknown } };
  const code = outer.code ?? outer.cause?.code;
  return typeof code === "string" ? code : null;
}

const count = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * The retired Arcade's games (0128). Their cases and reports stay in the
 * database, but no view decides them any more, so the readers leave them out.
 */
const RETIRED_CONTENT_TYPE = "ARCADE_APP";

/** A case as the database wrote it, with numbers as numbers and media as addresses. */
function caseOf(raw: Record<string, unknown>): ModerationCase {
  const value = resolveMediaValues(raw) as ModerationCase & {
    total_count?: unknown;
  };
  delete value.total_count;
  const target = value.target ?? {
    kind: value.content_type ?? "PROFILE",
    id: null,
    exists: false,
  };
  // A comment's case is titled by its first line in words (`caseTitle`),
  // read here so the console's bundle does not hold the Markdown reading. A
  // bio's quote is drawn as Markdown, so the database's cut of it ends
  // where it leaves nothing open (`bioExcerpt`).
  const comment =
    value.content_type === "PROFILE_COMMENT" ||
    value.content_type === "CONTENT_COMMENT";
  return {
    ...value,
    open_count: count(value.open_count),
    report_count: count(value.report_count),
    reporter_count: count(value.reporter_count),
    priority: count(value.priority),
    priority_level: priorityLevel(value.priority_level),
    reasons: Array.isArray(value.reasons)
      ? value.reasons.map((one) => ({
          reason: String(one.reason),
          count: count(one.count),
        }))
      : [],
    report_ids: Array.isArray(value.report_ids) ? value.report_ids : [],
    report_statuses: Array.isArray(value.report_statuses)
      ? value.report_statuses
      : [],
    decided_at: typeof value.decided_at === "string" ? value.decided_at : null,
    claimed_by: value.claimed_by ?? null,
    claimed_by_me: Boolean(value.claimed_by_me),
    author: value.author ?? null,
    author_open_cases: count(value.author_open_cases),
    author_upheld_90d: count(value.author_upheld_90d),
    target: comment
      ? { ...target, excerpt_words: commentFirstLine(target.excerpt) }
      : target.kind === "PROFILE"
        ? { ...target, excerpt: bioExcerpt(target.excerpt) }
        : target,
  };
}

function overviewOf(raw: unknown): ModerationOverview | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const median = value.median_decision_seconds_7d;
  return {
    open_cases: count(value.open_cases),
    open_reports: count(value.open_reports),
    critical_open: count(value.critical_open),
    oldest_open_at:
      typeof value.oldest_open_at === "string" ? value.oldest_open_at : null,
    mine_reviewing: count(value.mine_reviewing),
    resolved_today: count(value.resolved_today),
    dismissed_today: count(value.dismissed_today),
    median_decision_seconds_7d:
      median === null || median === undefined ? null : count(median),
    per_day: Array.isArray(value.per_day)
      ? (value.per_day as Record<string, unknown>[]).map((day) => ({
          day: String(day.day),
          received: count(day.received),
          decided: count(day.decided),
        }))
      : null,
    time_zone: typeof value.time_zone === "string" ? value.time_zone : null,
  };
}

/** One page of cases, clamped to the pages the filters can show. */
async function casePage(db: Database, state: QueueState) {
  const search = caseSearch(state.find);
  const read = async (page: number) =>
    (
      await db.execute<{
        value: Record<string, unknown>;
        total_count: unknown;
      }>(
        sql`select to_jsonb(c) as value, c.total_count from public.moderation_cases(case_status=>${caseStatusParam(state)}::text,report_reason=>${state.reason}::text,target_kind=>${state.kind}::text,sort=>${effectiveSort(state)}::text,search=>${search}::text,page_limit=>${MODERATION_CASE_PAGE_SIZE},page_offset=>${(page - 1) * MODERATION_CASE_PAGE_SIZE}) c where c.content_type is distinct from ${RETIRED_CONTENT_TYPE}`,
      )
    ).rows;
  // A search the database refuses (22023: too short or too long by its own
  // count) is a list with nothing in it, never the whole page failing; in a
  // savepoint, so the rest of the console's read goes on.
  if (search) await db.execute(sql`savepoint case_search`);
  let rows: Awaited<ReturnType<typeof read>>;
  try {
    rows = await read(state.page);
    if (search) await db.execute(sql`release savepoint case_search`);
  } catch (error) {
    if (!search || databaseCode(error) !== "22023") throw error;
    await db.execute(sql`rollback to savepoint case_search`);
    return { cases: [], total: 0, page: 1, pageCount: 1 };
  }
  let total = count(rows[0]?.total_count);
  // Past the last page: the rows say nothing about how many there are, so the
  // first page is asked for its total and the last real page is read instead.
  if (!rows.length && state.page > 1) {
    const first = await read(1);
    total = count(first[0]?.total_count);
    const last = Math.max(1, Math.ceil(total / MODERATION_CASE_PAGE_SIZE));
    rows = last === 1 ? first : await read(last);
  }
  const { page, pageCount } = clampPage(
    String(state.page),
    total,
    MODERATION_CASE_PAGE_SIZE,
  );
  return {
    cases: rows.map((row) => caseOf(row.value)),
    total,
    page,
    pageCount,
  };
}

/** One page of the audit log, clamped to the pages its filters can show. */
async function auditPage(db: Database, state: QueueState) {
  const read = async (page: number) =>
    (
      await db.execute<ModerationAction & { total_count: string | number }>(
        sql`select * from public.moderation_audit_log(by_moderator=>${state.by}::uuid,with_action=>${state.action}::text,target_handle=>${state.who || null}::text,page_limit=>${MODERATION_AUDIT_PAGE_SIZE},page_offset=>${(page - 1) * MODERATION_AUDIT_PAGE_SIZE})`,
      )
    ).rows;
  let rows = await read(state.audit);
  let total = Number(rows[0]?.total_count ?? 0);
  if (!rows.length && state.audit > 1) {
    const first = await read(1);
    total = Number(first[0]?.total_count ?? 0);
    const last = Math.max(1, Math.ceil(total / MODERATION_AUDIT_PAGE_SIZE));
    rows = last === 1 ? first : await read(last);
  }
  const { page, pageCount } = clampPage(
    String(state.audit),
    total,
    MODERATION_AUDIT_PAGE_SIZE,
  );
  return {
    actions: rows.map(({ total_count: _total, ...row }) => {
      void _total;
      return {
        ...(resolveMediaValues(row) as ModerationAction),
        created_at: new Date(row.created_at).toISOString(),
      };
    }),
    auditPage: page,
    auditPageCount: pageCount,
    auditTotal: total,
  };
}

/**
 * The case a report belongs to, for an address that names a report (an audit
 * line, an old link). Read through the queue's own reader, which answers for
 * a named report in any state and only to staff.
 */
async function caseOfReport(db: Database, report: string) {
  const row = (
    await db.execute<{
      id: string;
      content_type: string | null;
      content_id: string | null;
      target_profile_id: string | null;
    }>(
      sql`select r.id, r.content_type::text as content_type, r.content_id, r.target_profile_id from public.moderation_reports(report_status=>${"ALL"}::text,page_limit=>${1},page_offset=>${0},report_ids=>${sql.param([report])}::uuid[]) r`,
    )
  ).rows[0];
  return row && row.content_type !== RETIRED_CONTENT_TYPE
    ? caseKeyFor(row)
    : null;
}

/** A case and everything its view draws, or null when no such case exists. */
export function readCaseDetail(owner: AuthUser, key: string) {
  const parsed = parseCaseKey(key);
  if (!parsed) return Promise.resolve(null);
  return ownedDatabase(owner, async (db) => {
    const value = (
      await db.execute<{ value: Record<string, unknown> | null }>(
        sql`select public.moderation_case(case_key=>${parsed.key}::text) as value`,
      )
    ).rows[0]?.value;
    if (!value || typeof value !== "object" || !value.case) return null;
    if (
      (value.case as { content_type?: unknown }).content_type ===
      RETIRED_CONTENT_TYPE
    )
      return null;
    const resolved = resolveMediaValues(value) as Record<string, unknown>;
    const detail: ModerationCaseDetail = {
      case: caseOf(value.case as Record<string, unknown>),
      reports: Array.isArray(resolved.reports)
        ? (resolved.reports as CaseReport[])
        : [],
      history: Array.isArray(resolved.history)
        ? (resolved.history as CaseHistoryLine[]).map((line) => ({
            ...line,
            count: Math.max(1, count(line.count)),
            report_ids: Array.isArray(line.report_ids)
              ? line.report_ids.filter(
                  (id): id is string => typeof id === "string",
                )
              : [],
          }))
        : [],
      author_record:
        (resolved.author_record as ModerationCaseDetail["author_record"]) ??
        null,
      author_other_cases: Array.isArray(resolved.author_other_cases)
        ? (
            resolved.author_other_cases as ModerationCaseDetail["author_other_cases"]
          )
            .filter((one) => one.content_type !== RETIRED_CONTENT_TYPE)
            .map((one) => ({
              ...one,
              content_type: one.content_type ?? null,
              priority_level: priorityLevel(one.priority_level),
              open_count: count(one.open_count),
              reasons: Array.isArray(one.reasons) ? one.reasons : [],
            }))
        : [],
    };
    await nameGames([detail.case.target]);
    return detail;
  });
}

/** The case open beside the queue, as the page hands it to the console. */
export type SelectedCase = {
  key: string;
  detail: ModerationCaseDetail | null;
  /** No case has this key (any more). */
  missing: boolean;
  /** The read failed; the console offers to try again. */
  failed: boolean;
};

export type QueueData = {
  overview: ModerationOverview | null;
  cases: ModerationCase[];
  total: number;
  page: number;
  pageCount: number;
  /** Open reports, the number the tab title and the account menu poll. */
  openReports: number;
  selected: SelectedCase | null;
  /**
   * When this read started, by the server's clock: a decision the console
   * drew by hand is let go once a read started after it committed.
   */
  readAt: string;
};

export type AccountsData = {
  accounts: ModerationProfile[];
  bans: ModerationBan[];
};

export type AuditData = {
  actions: ModerationAction[];
  staff: ModerationStaffMember[];
  auditPage: number;
  auditPageCount: number;
  auditTotal: number;
};

async function overviewIn(db: Database, zone: string | null) {
  const read = async (name: string) =>
    overviewOf(
      (
        await db.execute<{ value: unknown }>(
          sql`select public.moderation_overview(time_zone=>${name}::text) as value`,
        )
      ).rows[0]?.value,
    );
  if (!zone || zone === "UTC") return read("UTC");
  // A zone PostgreSQL does not know is refused: read the day in UTC rather
  // than losing the page to it.
  await db.execute(sql`savepoint overview_zone`);
  try {
    const overview = await read(zone);
    await db.execute(sql`release savepoint overview_zone`);
    return overview;
  } catch {
    await db.execute(sql`rollback to savepoint overview_zone`);
    return read("UTC");
  }
}

async function queueData(db: Database, state: QueueState, zone: string | null) {
  const overview = await overviewIn(db, zone);
  const page = await casePage(db, state);
  const { open } = await openReports(db);
  const selectedKey =
    state.caseKey ??
    (state.report ? await caseOfReport(db, state.report) : null);
  return { overview, ...page, openReports: open, selectedKey };
}

async function accountsData(
  db: Database,
  state: QueueState,
): Promise<AccountsData> {
  if (state.q.length < 2) return { accounts: [], bans: [] };
  const accounts = (
    await db.execute<{ value: ModerationProfile }>(
      sql`select to_jsonb(account) as value from public.moderation_search_accounts(${state.q}) account`,
    )
  ).rows.map((row) => resolveMediaValues(row.value) as ModerationProfile);
  const bans = accounts.length
    ? await db
        .select(moderationStateFields)
        .from(profileModerationState)
        .where(
          inArray(
            profileModerationState.profileId,
            accounts.map((account) => account.id),
          ),
        )
    : [];
  return {
    accounts,
    bans: bans.map((ban) => ({
      profile_id: ban.profile_id,
      banned_at: new Date(ban.banned_at).toISOString(),
      banned_until: ban.banned_until
        ? new Date(ban.banned_until).toISOString()
        : null,
      reason: ban.reason,
    })),
  };
}

async function auditData(db: Database, state: QueueState): Promise<AuditData> {
  const audit = await auditPage(db, state);
  const staff = (
    await db.execute<{ value: ModerationStaffMember }>(
      sql`select to_jsonb(s) as value from public.moderation_staff() s`,
    )
  ).rows.map((row) => resolveMediaValues(row.value) as ModerationStaffMember);
  return { ...audit, staff };
}

export async function readModerationConsole(
  owner: AuthUser,
  state: QueueState,
  /** The moderator's time zone, for the overview's "today". */
  timeZone: string | null = null,
) {
  // Before the transaction starts, so whatever it reads committed no later.
  const readAt = new Date().toISOString();
  const read = await ownedDatabase(owner, async (db) => {
    const actorRole = (
      await db.execute<{ role: "USER" | "MODERATOR" | "ADMIN" }>(
        sql`select public.own_account_role() as role`,
      )
    ).rows[0].role;
    if (actorRole !== "MODERATOR" && actorRole !== "ADMIN") return null;
    const view: ModerationView = state.view;
    return {
      actorRole,
      viewerId: owner.id,
      view,
      queue:
        view === "reports"
          ? await queueData(db, state, moderationTimeZone(timeZone))
          : null,
      accounts: view === "accounts" ? await accountsData(db, state) : null,
      audit: view === "audit" ? await auditData(db, state) : null,
    };
  });
  if (!read) return null;

  let queue: QueueData | null = null;
  if (read.queue) {
    const { selectedKey, ...rest } = read.queue;
    await nameGames(rest.cases.map((one) => one.target));
    // In a transaction of its own: an unknown key is the function refusing
    // (P0002), which would leave the queue's transaction unusable.
    let selected: SelectedCase | null = null;
    if (selectedKey) {
      const { data, error } = await settleDatabase(
        readCaseDetail(owner, selectedKey),
      );
      selected = {
        key: selectedKey,
        detail: data ?? null,
        missing: (!error && !data) || error?.code === "P0002",
        failed: Boolean(error) && error?.code !== "P0002",
      };
    }
    queue = { ...rest, selected, readAt };
  }
  return { ...read, queue };
}

export type ModerationConsoleData = NonNullable<
  Awaited<ReturnType<typeof readModerationConsole>>
>;
