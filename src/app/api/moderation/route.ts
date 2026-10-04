import type { NextRequest } from "next/server";
import { z } from "zod";
import { getAuthUser } from "@/server/auth/session";
import {
  moderationRequestSchema as act,
  runModerationAction,
} from "@/features/moderation/server/moderation-actions";
import { readModerationStates } from "@/features/moderation/server/console-read";
import { settleDatabase } from "@/server/db/settle-database";
import { sameOrigin } from "@/server/api/same-origin";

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

  const parsed = act.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: "invalid_request" }, { status: 400 });

  const { data, error } = await settleDatabase(
    runModerationAction(user, parsed.data),
  );
  if (error) return Response.json({ error: "refused" }, { status: 403 });
  return Response.json({ ok: true, data: data ?? null });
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
