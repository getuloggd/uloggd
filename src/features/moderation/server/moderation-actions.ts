import "server-only";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { ownedDatabase } from "@/server/db/owned-database";
import type { DomainDatabase } from "@/server/db/domain-database";
import type { AuthUser } from "@/server/auth/session";
import {
  MODERATION_BULK_LIMIT,
  MODERATION_CASE_ACTION_LIMIT,
  MODERATION_REPORT_STATE_VALUES,
  namedReportsStatus,
} from "@/features/moderation/moderation";
import type {
  BulkOutcome,
  ModerationWritten,
  RemovalOutcome,
} from "@/features/moderation/types";
import {
  arcadeModerationActionSchemas,
  type ArcadeModerationAction,
} from "@/features/arcade/contracts";
import { arcadeReasonFromError } from "@/features/arcade/server/refusal-reason";

export { MODERATION_BULK_LIMIT };

const reason = z.string().trim().max(1000).nullable().optional();
const reportStatus = z.enum(MODERATION_REPORT_STATE_VALUES);
/**
 * The open reports of the case an action started from, which it resolves in
 * its own transaction: as many as the database takes in one action, not the
 * hundred of a decision.
 */
const caseReports = z
  .array(z.uuid())
  .max(MODERATION_CASE_ACTION_LIMIT)
  .optional();

/**
 * The most reports the old bulk decision takes, one transaction each. The
 * console decides through `decide` now; this stays for a console page still
 * open from the build before, during a rolling deploy.
 */
const LEGACY_BULK_LIMIT = 50;

export const moderationRequestSchema = z.discriminatedUnion("do", [
  // Every move names the status the card showed (`expected`), and the
  // database refuses with 55006 when the report has moved on since: two
  // moderators on a stale queue used to overwrite each other's decision, the
  // second audit line on top of the first. Undo is the same call: reopen to
  // REVIEWING, expecting the status just set.
  z.object({
    do: z.literal("report"),
    report: z.uuid(),
    status: reportStatus,
    expected: reportStatus.nullable().optional(),
    note: reason,
  }),
  // A case, or a selection of cases, decided at once: every open report of
  // each, one move and one note, each report against the status it was seen
  // in. Taking, releasing, resolving, dismissing and undoing are all this.
  z.object({
    do: z.literal("decide"),
    reports: z
      .array(z.object({ report: z.uuid(), expected: reportStatus.nullable() }))
      .min(1)
      .max(MODERATION_BULK_LIMIT),
    status: reportStatus,
    note: reason,
  }),
  // The decision the console made before cases, kept for a page of it still
  // open: many reports, one decision, each in its own transaction.
  z.object({
    do: z.literal("reports"),
    reports: z
      .array(z.object({ report: z.uuid(), expected: reportStatus }))
      .min(1)
      .max(LEGACY_BULK_LIMIT),
    status: z.enum(["RESOLVED", "DISMISSED"]),
    note: reason,
  }),
  z.object({
    do: z.literal("profile"),
    profile: z.uuid(),
    action: z.string().max(40),
    reason,
    duration_days: z.number().int().positive().nullable().optional(),
    // A warning or a suspension from a case resolves its reports with it.
    reports: caseReports,
  }),
  // A removal does not need a report behind it. It used to: the only way to
  // reach a comment was a report about that exact comment, so an account
  // posting the same thing forty times kept the forty unless forty people
  // flagged them. Null means the console went at it from the account.
  z.object({
    do: z.literal("comment"),
    comment: z.uuid(),
    table: z.enum(["CONTENT_COMMENT", "PROFILE_COMMENT"]),
    report: z.uuid().nullable().optional(),
    reports: caseReports,
    reason,
  }),
  z.object({
    do: z.literal("screenshot"),
    screenshot: z.uuid(),
    report: z.uuid().nullable().optional(),
    reports: caseReports,
    reason,
  }),
  // A review, a session or a list: the three that could be reported and
  // could not be taken down, because only comments and screenshots had a
  // removal function behind them.
  z.object({
    do: z.literal("post"),
    kind: z.enum(["REVIEW", "DIARY", "LIST"]),
    post: z.uuid(),
    report: z.uuid().nullable().optional(),
    reports: caseReports,
    reason,
  }),
  // The lighter answer to a spoiler: the post stays, with the warning it
  // should have had. Lists have no spoiler flag, so they are not offered.
  z.object({
    do: z.literal("spoiler"),
    kind: z.enum([
      "REVIEW",
      "DIARY",
      "SCREENSHOT",
      "CONTENT_COMMENT",
      "PROFILE_COMMENT",
    ]),
    content: z.uuid(),
    spoilers: z.boolean().default(true),
    report: z.uuid().nullable().optional(),
    reports: caseReports,
    reason,
  }),
  z.object({ do: z.literal("search"), term: z.string().trim().max(80) }),
  z.object({ do: z.literal("content"), profile: z.uuid() }),
  z.object({ do: z.literal("record"), profile: z.uuid() }),
  // Arcade's review, publishing and kill actions (arcade-contract.md 4),
  // strict, with their own module beside the game's other server code.
  ...arcadeModerationActionSchemas,
]);

export type ModerationRequest = z.infer<typeof moderationRequestSchema>;

type DatabaseRefusal = { code: string | null; hint: string | null };

/**
 * The code and hint PostgreSQL refused with. Drizzle wraps the driver's error
 * in its own and keeps the original as `cause`, so reading `code` off what
 * was thrown finds nothing; the console needs both, because a 55006 says
 * somebody else decided first and its hint says what they decided.
 */
export function databaseRefusal(error: unknown): DatabaseRefusal {
  const outer = (error ?? {}) as {
    code?: unknown;
    hint?: unknown;
    cause?: { code?: unknown; hint?: unknown };
  };
  const pick = (value: unknown) => (typeof value === "string" ? value : null);
  return {
    code: pick(outer.code) ?? pick(outer.cause?.code),
    hint: pick(outer.hint) ?? pick(outer.cause?.hint),
  };
}

/**
 * The Arcade reason a refusal carries (`passkey_required`, `claim_required`,
 * `play_time_required`, ...), for the route to send beside its own word, or
 * null for anything else.
 */
export function arcadeReasonOf(error: unknown) {
  return arcadeReasonFromError(error);
}

function isArcadeAction(
  asked: ModerationRequest,
): asked is ArcadeModerationAction {
  return asked.do.startsWith("arcade_");
}

/** A refusal of the whole request, in the shape the route maps. */
function refused(code: string) {
  return Object.assign(new Error("refused"), { code });
}

/**
 * One move over many reports, in one call: `moderate_reports` takes each
 * report in a savepoint of its own, under `moderate_report`'s rules, and
 * answers each. Somebody getting there first (55006, with what they did), a
 * report gone with its reporter's account (P0002), and one the caller may not
 * decide (22023 about themselves, 42501 about staff) are answers about that
 * report, and the rest still land; anything else fails the call whole.
 */
async function decideCases(
  owner: AuthUser,
  asked: Extract<ModerationRequest, { do: "decide" }>,
) {
  const rows = await ownedDatabase(
    owner,
    async (db) =>
      (
        await db.execute<{
          report_id: string;
          ok: boolean;
          code: string | null;
          current_status: string | null;
        }>(
          sql`select report_id, ok, code, current_status from public.moderate_reports(target_reports=>${sql.param(asked.reports.map((one) => one.report))}::uuid[],next_status=>${asked.status}::text,note=>${asked.note ?? null}::text,expected_statuses=>${sql.param(asked.reports.map((one) => one.expected))}::text[])`,
        )
      ).rows,
  );
  const outcomes: BulkOutcome[] = rows.map((row) => ({
    report: row.report_id,
    ok: row.ok,
    current: row.ok ? null : (row.current_status ?? null),
    gone: !row.ok && row.code === "P0002",
    refused: !row.ok && (row.code === "22023" || row.code === "42501"),
  }));
  // Refused on every report is the request itself being refused, as for
  // somebody whose role changed: nothing was decided, so it fails as a whole
  // with that refusal instead of answering a list of them.
  if (outcomes.length && outcomes.every((outcome) => outcome.refused))
    throw refused(rows[0].code ?? "42501");
  return outcomes;
}

/**
 * Each report in its own transaction, so one that somebody else decided in
 * the meantime is skipped, named and left as it is, and the rest still land.
 * One transaction for all of them would have rolled every decision back for
 * the sake of one stale card. The console before cases decided this way.
 */
async function decideMany(
  owner: AuthUser,
  asked: Extract<ModerationRequest, { do: "reports" }>,
) {
  const outcomes: BulkOutcome[] = [];
  let firstRefusal: unknown = null;
  for (const one of asked.reports) {
    try {
      await ownedDatabase(owner, (db) =>
        db.execute(
          sql`select public.moderate_report(target_report=>${one.report}::uuid,next_status=>${asked.status}::text,note=>${asked.note ?? null},expected_status=>${one.expected}::text)`,
        ),
      );
      outcomes.push({
        report: one.report,
        ok: true,
        current: null,
        gone: false,
        refused: false,
      });
    } catch (error) {
      const refusal = databaseRefusal(error);
      // Some refusals are about one report and not the request: somebody got
      // there first (55006), the report is gone (P0002, deleted with its
      // reporter's account), or it is outside the caller's reach (below).
      // The decisions before it have already committed, so failing the whole
      // request here told the console nothing was decided, kept the gone
      // report selected, and failed every retry the same way. Anything else
      // (no permission, a database that is down) is the whole request
      // failing, and is answered as such.
      if (refusal.code === "P0002") {
        outcomes.push({
          report: one.report,
          ok: false,
          current: null,
          gone: true,
          refused: false,
        });
        continue;
      }
      // A report this moderator may not decide: one about themselves (22023)
      // or, for a moderator, about staff (42501). The console does not offer
      // those, but a selection made before a role changed can still carry
      // one, and it is about that report, not the rest.
      if (refusal.code === "22023" || refusal.code === "42501") {
        firstRefusal ??= error;
        outcomes.push({
          report: one.report,
          ok: false,
          current: null,
          gone: false,
          refused: true,
        });
        continue;
      }
      if (refusal.code !== "55006") throw error;
      outcomes.push({
        report: one.report,
        ok: false,
        current: refusal.hint,
        gone: false,
        refused: false,
      });
    }
  }
  // Refused on every report is the request itself being refused, as for
  // somebody who is not staff at all: nothing was decided, so it fails as a
  // whole with that refusal instead of answering a list of them.
  if (firstRefusal && outcomes.every((outcome) => outcome.refused))
    throw firstRefusal;
  return outcomes;
}

/**
 * Where the reports an action named stand once it has run, in one word
 * (`namedReportsStatus`), read in the same transaction; null when none was
 * named.
 */
async function namedReportStatus(db: DomainDatabase, reports: string[]) {
  if (!reports.length) return null;
  const rows = (
    await db.execute<{ status: string }>(
      reports.length === 1
        ? sql`select status::text as status from public.reports where id = ${reports[0]}::uuid`
        : sql`select status::text as status from public.reports where id = any(${sql.param(reports)}::uuid[])`,
    )
  ).rows;
  return namedReportsStatus(rows.map((row) => row.status));
}

/** The kinds whose context is the slug of the game they are about. */
const ABOUT_A_GAME = new Set(["REVIEW", "DIARY", "SCREENSHOT"]);

/**
 * The catalogue's name for the game each piece of an account's content is
 * about. `moderation_account_content` gives only the slug, and a name made
 * from it is a guess ("E2e Game 11" for "E2E Game 11"). Read only when the
 * account's content is asked for; without the catalogue the console falls
 * back to the slug.
 */
async function nameWrittenGames(rows: ModerationWritten[]) {
  const slugs = rows
    .filter((row) => ABOUT_A_GAME.has(row.kind) && row.context)
    .map((row) => row.context);
  if (!slugs.length) return rows;
  try {
    const { getGamesBySlugs } = await import("@/integrations/igdb/igdb");
    const names = new Map(
      (await getGamesBySlugs(slugs)).map((game) => [
        game.slug.toLowerCase(),
        game.name,
      ]),
    );
    return rows.map((row) =>
      ABOUT_A_GAME.has(row.kind)
        ? {
            ...row,
            context_title: names.get(row.context.toLowerCase()) ?? null,
          }
        : row,
    );
  } catch {
    return rows;
  }
}

/** Every report an action names: the one of the old console and a case's. */
function named(asked: { report?: string | null; reports?: string[] }) {
  return [
    ...new Set([
      ...(asked.report ? [asked.report] : []),
      ...(asked.reports ?? []),
    ]),
  ];
}

export async function runModerationAction(
  owner: AuthUser,
  asked: ModerationRequest,
) {
  // Arcade's code (Redis, the checker, the mailer) loads when an Arcade
  // action runs, not with every moderation request.
  if (isArcadeAction(asked)) {
    const { runArcadeAction } = await import("@/features/arcade/server/staff");
    return runArcadeAction(owner, asked);
  }
  if (asked.do === "decide") return decideCases(owner, asked);
  if (asked.do === "reports") return decideMany(owner, asked);
  const result = await runOne(owner, asked);
  // A ban, a suspension or its end changes whether the account's games may
  // be played. The database already says so to every launch; the cached
  // state of each of its games goes now, so running frames hear it within a
  // minute and new player documents at once.
  if (asked.do === "profile") {
    const { forgetArcadeDeveloper } =
      await import("@/features/arcade/server/playability");
    await forgetArcadeDeveloper(asked.profile);
  }
  return result;
}

function runOne(
  owner: AuthUser,
  asked: Exclude<
    ModerationRequest,
    ArcadeModerationAction | { do: "decide" } | { do: "reports" }
  >,
) {
  return ownedDatabase(owner, async (db) => {
    // A case's reports go through the forms of the functions that resolve
    // them (0124); without them, the form every earlier build called. The
    // new forms take every argument, with no defaults, so the old calls keep
    // resolving to the old functions.
    const many =
      "reports" in asked && asked.reports && asked.reports.length > 0
        ? asked.reports
        : null;
    const one =
      "report" in asked && typeof asked.report === "string"
        ? asked.report
        : null;
    const query =
      asked.do === "report"
        ? sql`select public.moderate_report(target_report=>${asked.report}::uuid,next_status=>${asked.status}::text,note=>${asked.note ?? null},expected_status=>${asked.expected ?? null}::text)`
        : asked.do === "profile"
          ? many
            ? sql`select to_jsonb(s) as value from public.moderate_profile(target_profile=>${asked.profile}::uuid,moderation_action=>${asked.action}::text,reason=>${asked.reason ?? null}::text,duration_days=>${asked.duration_days ?? null}::int,target_reports=>${sql.param(many)}::uuid[]) s`
            : sql`select public.moderate_profile(target_profile=>${asked.profile}::uuid,moderation_action=>${asked.action},reason=>${asked.reason ?? null},duration_days=>${asked.duration_days ?? null}::int)`
          : asked.do === "comment"
            ? asked.table === "CONTENT_COMMENT"
              ? many
                ? sql`select public.moderate_content_comment(target_comment=>${asked.comment}::uuid,reason=>${asked.reason ?? null}::text,target_report=>${one}::uuid,target_reports=>${sql.param(many)}::uuid[]) as value`
                : sql`select public.moderate_content_comment(target_comment=>${asked.comment}::uuid,reason=>${asked.reason ?? null},target_report=>${one}::uuid) as value`
              : many
                ? sql`select public.moderate_profile_comment(target_comment=>${asked.comment}::uuid,reason=>${asked.reason ?? null}::text,target_report=>${one}::uuid,target_reports=>${sql.param(many)}::uuid[]) as value`
                : sql`select public.moderate_profile_comment(target_comment=>${asked.comment}::uuid,reason=>${asked.reason ?? null},target_report=>${one}::uuid) as value`
            : asked.do === "screenshot"
              ? many
                ? sql`select public.moderate_screenshot(target_screenshot=>${asked.screenshot}::uuid,reason=>${asked.reason ?? null}::text,target_report=>${one}::uuid,target_reports=>${sql.param(many)}::uuid[]) as value`
                : sql`select public.moderate_screenshot(target_screenshot=>${asked.screenshot}::uuid,reason=>${asked.reason ?? null},target_report=>${one}::uuid) as value`
              : asked.do === "post"
                ? many
                  ? sql`select public.moderate_post(post_kind=>${asked.kind}::text,target_post=>${asked.post}::uuid,reason=>${asked.reason ?? null}::text,target_report=>${one}::uuid,target_reports=>${sql.param(many)}::uuid[]) as value`
                  : sql`select public.moderate_post(post_kind=>${asked.kind},target_post=>${asked.post}::uuid,reason=>${asked.reason ?? null},target_report=>${one}::uuid) as value`
                : asked.do === "spoiler"
                  ? many
                    ? sql`select public.moderate_spoiler(post_kind=>${asked.kind}::text,target_post=>${asked.content}::uuid,spoilers=>${asked.spoilers}::boolean,reason=>${asked.reason ?? null}::text,target_report=>${one}::uuid,target_reports=>${sql.param(many)}::uuid[]) as value`
                    : sql`select public.moderate_spoiler(post_kind=>${asked.kind},target_post=>${asked.content}::uuid,spoilers=>${asked.spoilers}::boolean,reason=>${asked.reason ?? null},target_report=>${one}::uuid) as value`
                  : asked.do === "content"
                    ? sql`select to_jsonb(row) as value from public.moderation_account_content(target_profile=>${asked.profile}::uuid) row`
                    : asked.do === "record"
                      ? sql`select to_jsonb(row) as value from public.moderation_account_record(target_profile=>${asked.profile}::uuid) row`
                      : sql`select to_jsonb(row) as value from public.moderation_search_accounts(term=>${asked.term}) row`;
    const result = await db.execute<{ value: unknown }>(query);
    if (asked.do === "record") return result.rows[0]?.value ?? null;
    if (asked.do === "content")
      return nameWrittenGames(
        result.rows.map((row) => row.value) as ModerationWritten[],
      );
    if (asked.do === "search") return result.rows.map((row) => row.value);
    // A removal or a spoiler mark says what it did: the function's boolean,
    // and where the reports it named stand now. The console calls the content
    // removed and the case resolved only when they are.
    if (
      asked.do === "comment" ||
      asked.do === "screenshot" ||
      asked.do === "post" ||
      asked.do === "spoiler"
    )
      return {
        changed: result.rows[0]?.value === true,
        report: await namedReportStatus(db, named(asked)),
      } satisfies RemovalOutcome;
    // A sanction from a case says whether its reports were resolved with it.
    if (asked.do === "profile" && many)
      return { report: await namedReportStatus(db, many) };
    return null;
  });
}
