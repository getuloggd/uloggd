import "server-only";
import { inArray, sql } from "drizzle-orm";
import { ownedDatabase } from "@/server/db/owned-database";
import type { DomainDatabase } from "@/server/db/domain-database";
import { profileModerationState } from "@/server/db/schema/domain";
import type { AuthUser } from "@/server/auth/session";
import type {
  ModerationAccountRecord,
  ModerationAction,
  ModerationProfile,
  ModerationReport,
  ModerationStaffMember,
} from "@/features/moderation/types";
import {
  MODERATION_REPORT_STATE_VALUES,
  MODERATION_PAGE_SIZE,
  MODERATION_AUDIT_PAGE_SIZE,
  clampPage,
  type ModerationStatus,
} from "@/features/moderation/moderation";
import {
  effectiveSort,
  type QueueState,
} from "@/features/moderation/queue-filters";
import { resolveMediaValues } from "@/features/media/media-url";
import { getGamesForRows } from "@/integrations/igdb/igdb";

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
 * The counts per status under a reason and kind filter, plus ALL, and
 * `mine`: how many of the REVIEWING ones the reader took, for "Minhas".
 */
async function statusCounts(
  db: Database,
  reason: string | null,
  kind: string | null,
) {
  const rows = (
    await db.execute<{
      status: string;
      report_count: string | number;
      mine: string | number;
    }>(
      sql`select status, report_count, mine from public.moderation_report_counts(report_reason=>${reason}::text,target_kind=>${kind}::text)`,
    )
  ).rows;
  const counts = Object.fromEntries(
    MODERATION_REPORT_STATE_VALUES.map((status) => [
      status,
      Number(rows.find((row) => row.status === status)?.report_count ?? 0),
    ]),
  ) as Record<ModerationStatus, number>;
  counts.ALL = MODERATION_REPORT_STATE_VALUES.reduce(
    (sum, status) => sum + counts[status],
    0,
  );
  const mine = Number(
    rows.find((row) => row.status === "REVIEWING")?.mine ?? 0,
  );
  return { counts, mine, staff: rows.length > 0 };
}

/**
 * How many reports are waiting, for whoever polls it. Null for anybody who
 * is not staff: the reader answers them with no rows at all.
 */
export function readOpenReportCount(owner: AuthUser) {
  return ownedDatabase(owner, async (db) => {
    const { counts, staff } = await statusCounts(db, null, null);
    return staff ? counts.OPEN : null;
  });
}

/**
 * The game each preview points at, by name. The previews carry only the id
 * and slug, and a card that says a review is about "super-mario-bros" makes a
 * moderator translate it back into a game.
 */
async function nameGames(reports: ModerationReport[]) {
  const refs = reports.flatMap((report) => {
    const both: {
      igdb_id?: number | null;
      game_slug?: string | null;
      game_name?: string | null;
    }[] = [report.target];
    if (report.target.posted_on) both.push(report.target.posted_on);
    return both.filter((ref) => Boolean(ref.igdb_id));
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
  // Past the last page: the rows say nothing about how many there are, so the
  // first page is asked for its total and the last real page is read instead.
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
        ...row,
        created_at: new Date(row.created_at).toISOString(),
      };
    }),
    auditPage: page,
    auditPageCount: pageCount,
    auditTotal: total,
  };
}

export function readModerationConsole(owner: AuthUser, state: QueueState) {
  return ownedDatabase(owner, async (db) => {
    const actorRole = (
      await db.execute<{ role: "USER" | "MODERATOR" | "ADMIN" }>(
        sql`select public.own_account_role() as role`,
      )
    ).rows[0].role;
    if (actorRole !== "MODERATOR" && actorRole !== "ADMIN") return null;

    const { counts, mine } = await statusCounts(db, state.reason, state.kind);
    // The switcher's badge is the open work across every filter, because that
    // is what needs somebody; it used to follow whichever tab was selected,
    // so it read 41 on Resolvidas and 118 on Todas.
    const openTotal =
      state.reason || state.kind
        ? (await statusCounts(db, null, null)).counts.OPEN
        : counts.OPEN;
    // A report opened by id is one page of at most one row, whatever the
    // counts say; "Minhas" is counted by the database beside the statuses.
    const listedTotal = state.report
      ? 1
      : state.mine
        ? mine
        : (counts[state.status] ?? 0);
    const { page, pageCount } = clampPage(
      String(state.page),
      listedTotal,
      MODERATION_PAGE_SIZE,
    );

    // JSON conversion belongs to PostgreSQL so timestamps reach the client as
    // the same strings everywhere, rather than as pg Date objects.
    // `taken_by_me` reads the reader's REVIEWING reports whatever the status
    // says; `report_ids` reads the named report in any status. The reason
    // and kind filters would still narrow a named report, so a filter left
    // on from earlier made the report an audit line opened read as gone.
    const named = Boolean(state.report);
    const reports = (
      await db.execute<{ value: ModerationReport }>(
        sql`select to_jsonb(r) - 'total_count' as value from public.moderation_reports(report_status=>${state.status}::text,report_reason=>${named ? null : state.reason}::text,target_kind=>${named ? null : state.kind}::text,sort=>${effectiveSort(state)}::text,page_limit=>${MODERATION_PAGE_SIZE},page_offset=>${(page - 1) * MODERATION_PAGE_SIZE},taken_by_me=>${state.mine && !state.report}::boolean,report_ids=>${state.report ? sql.param([state.report]) : null}::uuid[]) r`,
      )
    ).rows.map((row) => resolveMediaValues(row.value) as ModerationReport);
    const reportTotal = state.report ? reports.length : listedTotal;

    // The record of everybody the page's reports are about, in one read, for
    // the compact line on each card: a moderator deciding a report sees the
    // warnings, bans and removals already on the account without leaving it.
    const targets = [
      ...new Set(
        reports
          .map((report) => report.target_profile_id)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const records = targets.length
      ? (
          await db.execute<{ value: ModerationAccountRecord }>(
            sql`select to_jsonb(r) as value from unnest(${sql.param(targets)}::uuid[]) as wanted(id), lateral public.moderation_account_record(target_profile=>wanted.id) r`,
          )
        ).rows.map(
          (row) => resolveMediaValues(row.value) as ModerationAccountRecord,
        )
      : [];

    const audit = await auditPage(db, state);
    const staff = (
      await db.execute<{ value: ModerationStaffMember }>(
        sql`select to_jsonb(s) as value from public.moderation_staff() s`,
      )
    ).rows.map((row) => row.value);

    const accounts =
      state.q.length < 2
        ? []
        : (
            await db.execute<{ value: ModerationProfile }>(
              sql`select to_jsonb(account) as value from public.moderation_search_accounts(${state.q}) account`,
            )
          ).rows.map((row) => row.value);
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

    await nameGames(reports);

    return {
      actorRole,
      viewerId: owner.id,
      reports,
      records,
      statusCounts: counts,
      mineCount: mine,
      openTotal,
      reportTotal,
      page,
      pageCount,
      accounts,
      bans,
      staff,
      ...audit,
    };
  });
}

export type ModerationConsoleData = NonNullable<
  Awaited<ReturnType<typeof readModerationConsole>>
>;
