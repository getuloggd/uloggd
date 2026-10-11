import "server-only";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { ownedDatabase } from "@/server/db/owned-database";
import type { DomainDatabase } from "@/server/db/domain-database";
import type { AuthUser } from "@/server/auth/session";
import { MODERATION_REPORT_STATE_VALUES } from "@/features/moderation/moderation";
import type { BulkOutcome, RemovalOutcome } from "@/features/moderation/types";

const reason = z.string().trim().max(1000).nullable().optional();
const reportStatus = z.enum(MODERATION_REPORT_STATE_VALUES);

/**
 * The most reports one bulk decision may carry. A spam wave fills a page or
 * two; anything larger is a job for a query, not a selection.
 */
export const MODERATION_BULK_LIMIT = 50;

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
  // Many reports, one decision and one note: the spam wave decided once.
  // Each report is still its own call with its own expected status, so one
  // somebody else already decided is skipped and named, not overwritten.
  z.object({
    do: z.literal("reports"),
    reports: z
      .array(z.object({ report: z.uuid(), expected: reportStatus }))
      .min(1)
      .max(MODERATION_BULK_LIMIT),
    status: z.enum(["RESOLVED", "DISMISSED"]),
    note: reason,
  }),
  z.object({
    do: z.literal("profile"),
    profile: z.uuid(),
    action: z.string().max(40),
    reason,
    duration_days: z.number().int().positive().nullable().optional(),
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
    reason,
  }),
  z.object({
    do: z.literal("screenshot"),
    screenshot: z.uuid(),
    report: z.uuid().nullable().optional(),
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
    reason,
  }),
  z.object({ do: z.literal("search"), term: z.string().trim().max(80) }),
  z.object({ do: z.literal("content"), profile: z.uuid() }),
  z.object({ do: z.literal("record"), profile: z.uuid() }),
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
 * Each report in its own transaction, so one that somebody else decided in
 * the meantime is skipped, named and left as it is, and the rest still land.
 * One transaction for all of them would have rolled every decision back for
 * the sake of one stale card.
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
      // reporter's account), or it is outside the caller's reach (below). The decisions before it have already committed,
      // so failing the whole request here told the console nothing was
      // decided, kept the gone report selected, and failed every retry the
      // same way. Anything else (no permission, a database that is down) is
      // the whole request failing, and is answered as such.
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

/** The report a removal names, as it stands once the removal has run. */
async function namedReportStatus(
  db: DomainDatabase,
  report: string | null | undefined,
) {
  if (!report) return null;
  const result = await db.execute<{ status: string }>(
    sql`select status::text as status from public.reports where id = ${report}::uuid`,
  );
  return result.rows[0]?.status ?? null;
}

export function runModerationAction(owner: AuthUser, asked: ModerationRequest) {
  if (asked.do === "reports") return decideMany(owner, asked);
  return ownedDatabase(owner, async (db) => {
    const query =
      asked.do === "report"
        ? sql`select public.moderate_report(target_report=>${asked.report}::uuid,next_status=>${asked.status}::text,note=>${asked.note ?? null},expected_status=>${asked.expected ?? null}::text)`
        : asked.do === "profile"
          ? sql`select public.moderate_profile(target_profile=>${asked.profile}::uuid,moderation_action=>${asked.action},reason=>${asked.reason ?? null},duration_days=>${asked.duration_days ?? null}::int)`
          : asked.do === "comment"
            ? asked.table === "CONTENT_COMMENT"
              ? sql`select public.moderate_content_comment(target_comment=>${asked.comment}::uuid,reason=>${asked.reason ?? null},target_report=>${asked.report ?? null}::uuid) as value`
              : sql`select public.moderate_profile_comment(target_comment=>${asked.comment}::uuid,reason=>${asked.reason ?? null},target_report=>${asked.report ?? null}::uuid) as value`
            : asked.do === "screenshot"
              ? sql`select public.moderate_screenshot(target_screenshot=>${asked.screenshot}::uuid,reason=>${asked.reason ?? null},target_report=>${asked.report ?? null}::uuid) as value`
              : asked.do === "post"
                ? sql`select public.moderate_post(post_kind=>${asked.kind},target_post=>${asked.post}::uuid,reason=>${asked.reason ?? null},target_report=>${asked.report ?? null}::uuid) as value`
                : asked.do === "spoiler"
                  ? sql`select public.moderate_spoiler(post_kind=>${asked.kind},target_post=>${asked.content}::uuid,spoilers=>${asked.spoilers}::boolean,reason=>${asked.reason ?? null},target_report=>${asked.report ?? null}::uuid) as value`
                  : asked.do === "content"
                    ? sql`select to_jsonb(row) as value from public.moderation_account_content(target_profile=>${asked.profile}::uuid) row`
                    : asked.do === "record"
                      ? sql`select to_jsonb(row) as value from public.moderation_account_record(target_profile=>${asked.profile}::uuid) row`
                      : sql`select to_jsonb(row) as value from public.moderation_search_accounts(term=>${asked.term}) row`;
    const result = await db.execute<{ value: unknown }>(query);
    if (asked.do === "record") return result.rows[0]?.value ?? null;
    if (asked.do === "content" || asked.do === "search")
      return result.rows.map((row) => row.value);
    // A removal or a spoiler mark says what it did: the function's boolean,
    // and where the report it named stands now. The console calls the content
    // removed and the report resolved only when they are.
    if (
      asked.do === "comment" ||
      asked.do === "screenshot" ||
      asked.do === "post" ||
      asked.do === "spoiler"
    )
      return {
        changed: result.rows[0]?.value === true,
        report: await namedReportStatus(db, asked.report),
      } satisfies RemovalOutcome;
    return null;
  });
}
