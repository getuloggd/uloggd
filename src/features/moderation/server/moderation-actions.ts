import "server-only";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { ownedDatabase } from "@/server/db/owned-database";
import type { AuthUser } from "@/server/auth/session";
const reason = z.string().trim().max(1000).nullable().optional();

export const moderationRequestSchema = z.discriminatedUnion("do", [
  z.object({
    do: z.literal("report"),
    report: z.uuid(),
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
  z.object({ do: z.literal("search"), term: z.string().trim().max(80) }),
  z.object({ do: z.literal("content"), profile: z.uuid() }),
]);

export function runModerationAction(
  owner: AuthUser,
  asked: z.infer<typeof moderationRequestSchema>,
) {
  return ownedDatabase(owner, async (db) => {
    const query =
      asked.do === "report"
        ? sql`select public.moderate_report(target_report=>${asked.report}::uuid,next_status=>${asked.status}::text,note=>${asked.note ?? null})`
        : asked.do === "profile"
          ? sql`select public.moderate_profile(target_profile=>${asked.profile}::uuid,moderation_action=>${asked.action},reason=>${asked.reason ?? null},duration_days=>${asked.duration_days ?? null}::int)`
          : asked.do === "comment"
            ? asked.table === "CONTENT_COMMENT"
              ? sql`select public.moderate_content_comment(target_comment=>${asked.comment}::uuid,reason=>${asked.reason ?? null},target_report=>${asked.report ?? null}::uuid)`
              : sql`select public.moderate_profile_comment(target_comment=>${asked.comment}::uuid,reason=>${asked.reason ?? null},target_report=>${asked.report ?? null}::uuid)`
            : asked.do === "screenshot"
              ? sql`select public.moderate_screenshot(target_screenshot=>${asked.screenshot}::uuid,reason=>${asked.reason ?? null},target_report=>${asked.report ?? null}::uuid)`
              : asked.do === "post"
                ? sql`select public.moderate_post(post_kind=>${asked.kind},target_post=>${asked.post}::uuid,reason=>${asked.reason ?? null},target_report=>${asked.report ?? null}::uuid)`
                : asked.do === "content"
                  ? sql`select to_jsonb(row) as value from public.moderation_account_content(target_profile=>${asked.profile}::uuid) row`
                  : sql`select to_jsonb(row) as value from public.moderation_search_accounts(term=>${asked.term}) row`;
    const result = await db.execute<{ value: unknown }>(query);
    return asked.do === "content" || asked.do === "search"
      ? result.rows.map((row) => row.value)
      : null;
  });
}
