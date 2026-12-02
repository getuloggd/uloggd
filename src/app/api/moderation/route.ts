import type { NextRequest } from "next/server";
import { z } from "zod";
import { getAuthUser } from "@/server/auth/session";
import {
  databaseRefusal,
  moderationRequestSchema as act,
  runModerationAction,
} from "@/features/moderation/server/moderation-actions";
import {
  readCaseDetail,
  readModerationStates,
  readOpenReportCount,
} from "@/features/moderation/server/console-read";
import { parseCaseKey } from "@/features/moderation/case-key";
import { settleDatabase } from "@/server/db/settle-database";
import { sameOrigin } from "@/server/api/same-origin";
import { staleViewer } from "@/server/api/stale-viewer";

/**
 * Staff work, and deliberately not v1.
 *
 * Deciding a report and reading who is banned are not things anybody was ever
 * given a key to do, and publishing them would turn the shape of the
 * moderation queue into a contract we would owe an integration. They stay
 * here, on a session, where the surface can keep changing with the console
 * that uses it.
 *
 * There is no permission check in this file. The definer functions and the
 * policies behind them already refuse anyone who is not staff, and a second
 * check written here is one that can disagree with the first.
 */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const stale = staleViewer(request, user.id);
  if (stale) return stale;

  const parsed = act.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: "invalid_request" }, { status: 400 });

  try {
    const data = await runModerationAction(user, parsed.data);
    // When the write had committed, by this server's clock: the console
    // draws its decision until a read of the queue taken after this.
    return Response.json({
      ok: true,
      data: data ?? null,
      at: new Date().toISOString(),
    });
  } catch (error) {
    return refusal(error);
  }
}

/**
 * What the database said, as an answer the console can act on.
 *
 * Every failure used to be a 403 "refused", so a report another moderator
 * had just decided read the same as having no permission at all. A decision
 * against a state that has moved on is a conflict and carries the status it
 * moved to, so the console can say who got there first and redraw that card.
 */
function refusal(error: unknown) {
  const { code, hint } = databaseRefusal(error);
  if (code === "55006")
    return Response.json({ error: "conflict", current: hint }, { status: 409 });
  // A unique index said no: reopening a report (an undo) while its reporter
  // has filed a new open one about the same item. `moderate_report` is meant
  // to catch that first and answer 55006; this is the net under it, so any
  // path to the same index is a conflict the console redraws from, not a 500.
  if (code === "23505")
    return Response.json({ error: "conflict", current: null }, { status: 409 });
  if (code === "22023" || code === "23514")
    return Response.json({ error: "invalid_request" }, { status: 400 });
  if (code === "P0002")
    return Response.json({ error: "not_found" }, { status: 404 });
  if (code === "42501")
    return Response.json({ error: "refused" }, { status: 403 });
  // A deadlock (40P01) or a lock that waited too long (55P03): the action met
  // another one writing the same rows (a removal and the author's account
  // going, two decisions on one report) and its transaction was rolled back
  // whole. For `decide` that is the whole call, every report in it, since
  // `moderate_reports` runs them in one transaction; only the older `reports`
  // action, one transaction per report, keeps the ones before it. Nothing is
  // wrong with the request, and the same request a moment later is expected
  // to go through, so it is answered as busy, not as a failure the console
  // can only report.
  if (code === "40P01" || code === "55P03")
    return Response.json(
      { error: "busy" },
      { status: 503, headers: { "Retry-After": "1" } },
    );
  return Response.json({ error: "internal" }, { status: 500 });
}

const wanted = z.object({
  ids: z
    .string()
    .transform((value) => value.split(",").filter(Boolean))
    .pipe(z.array(z.uuid()).min(1).max(100)),
});

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  // The open count, for the console's tab title, its "new reports" line and
  // the badge beside Moderação in the account menu. One number, polled.
  if (request.nextUrl.searchParams.get("counts") === "open") {
    const { data, error } = await settleDatabase(readOpenReportCount(user));
    if (error) return Response.json({ error: "refused" }, { status: 403 });
    if (data === null)
      return Response.json({ error: "refused" }, { status: 403 });
    return Response.json(
      { open: data },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }

  // One case in full, for the console opening it beside the queue: its
  // content, every report, the audit lines about it and its author's record.
  const caseParam = request.nextUrl.searchParams.get("case");
  if (caseParam !== null) {
    const key = parseCaseKey(caseParam)?.key;
    if (!key)
      return Response.json({ error: "invalid_request" }, { status: 400 });
    const { data, error } = await settleDatabase(readCaseDetail(user, key));
    const headers = { "Cache-Control": "private, no-store" };
    if (error?.code === "P0002" || (!error && !data))
      return Response.json({ error: "not_found" }, { status: 404, headers });
    if (error?.code === "22023")
      return Response.json(
        { error: "invalid_request" },
        { status: 400, headers },
      );
    if (error?.code === "42501")
      return Response.json({ error: "refused" }, { status: 403, headers });
    if (error)
      return Response.json({ error: "internal" }, { status: 500, headers });
    return Response.json({ case: data }, { headers });
  }

  const parsed = wanted.safeParse(
    Object.fromEntries(request.nextUrl.searchParams),
  );
  if (!parsed.success)
    return Response.json({ error: "invalid_request" }, { status: 400 });

  const { data, error } = await settleDatabase(
    readModerationStates(user, parsed.data.ids),
  );
  if (error) return Response.json({ error: "refused" }, { status: 403 });
  return Response.json({ states: data ?? [] });
}
