import { sessionFromHeaders } from "@/server/auth/session";
import { leaveDeviceAccount } from "@/server/auth/device-accounts";
import {
  readDeletionConfirmation,
  deleteOwnAccount,
} from "@/features/auth/server/account-deletion";
import { settleDatabase } from "@/server/db/settle-database";
import { scheduleMediaCleanup } from "@/server/media/media-cleanup";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { sameOrigin } from "@/server/api/same-origin";
import { staleViewer } from "@/server/api/stale-viewer";
import { provePresence } from "@/server/api/presence";
import { readPresenceProof } from "@/server/api/presence-rules";
import { expiredCookie } from "@/server/auth/route-cookies";

export const runtime = "nodejs";

export async function DELETE(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  const current = await sessionFromHeaders(request.headers);
  const user = current?.user;
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const stale = staleViewer(request, user.id);
  if (stale) return stale;

  let body: { confirmation?: unknown; password?: unknown; code?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "invalid_request" }, { status: 400 });
  }

  const { data: profile, error: profileError } = await settleDatabase(
    readDeletionConfirmation(user),
  );
  if (profileError || !profile?.username) {
    return Response.json({ error: "profile_not_found" }, { status: 404 });
  }
  if (body.confirmation !== `@${profile.username}`) {
    return Response.json({ error: "confirmation_mismatch" }, { status: 400 });
  }

  const challenge = mfaChallengeRequired(current);
  if (challenge) {
    return Response.json({ error: "mfa_required" }, { status: 403 });
  }

  // The handle typed out says the person means it; this says it is the owner
  // and not whoever found the session open. The password, or for an account
  // without one a recent sign-in or a second-factor code.
  const { data: refusal, error: proofError } = await settleDatabase(
    provePresence(request.headers, readPresenceProof(body)),
  );
  if (proofError) {
    return Response.json({ error: "delete_failed" }, { status: 500 });
  }
  if (refusal) {
    const { reason, ...rest } = refusal;
    return Response.json(
      { error: reason, ...rest },
      { status: reason === "too_many_attempts" ? 429 : 403 },
    );
  }

  const { error } = await settleDatabase(deleteOwnAccount(user));
  if (error) {
    return Response.json({ error: "delete_failed" }, { status: 500 });
  }
  scheduleMediaCleanup();
  // Only this account leaves the browser: its session went with it, so its
  // cookies are expired, and the account used last (if any) becomes active,
  // owing its code if it has one. /sign-out would have signed every other
  // account in the browser out too.
  // The account is gone either way: a failure here leaves only cookies
  // that name no session, which the next request clears.
  const left = await leaveDeviceAccount(request.headers, {
    then: "next",
  }).catch(() => null);
  const response = Response.json({
    deleted: true,
    active: left?.ok ? left.answer.active : null,
  });
  for (const cookie of left?.cookies ?? [])
    response.headers.append("set-cookie", cookie);
  for (const name of ["uloggd-active", "uloggd-onboarded"])
    response.headers.append("set-cookie", expiredCookie(name));
  return response;
}
