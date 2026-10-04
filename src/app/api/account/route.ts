import { sessionFromHeaders } from "@/server/auth/session";
import { getAuth } from "@/server/auth/auth";
import {
  readDeletionConfirmation,
  deleteOwnAccount,
} from "@/features/auth/server/account-deletion";
import { settleDatabase } from "@/server/db/settle-database";
import { scheduleMediaCleanup } from "@/server/media/media-cleanup";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { sameOrigin } from "@/server/api/same-origin";

export const runtime = "nodejs";

export async function DELETE(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  const current = await sessionFromHeaders(request.headers);
  const user = current?.user;
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  let body: { confirmation?: unknown };
  try {
    body = (await request.json()) as { confirmation?: unknown };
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

  const { error } = await settleDatabase(deleteOwnAccount(user));
  if (error) {
    return Response.json({ error: "delete_failed" }, { status: 500 });
  }
  scheduleMediaCleanup();
  const response = Response.json({ deleted: true });
  const signout = await getAuth().api.signOut({
    headers: request.headers,
    asResponse: true,
  });
  for (const cookie of signout.headers.getSetCookie())
    response.headers.append("set-cookie", cookie);
  for (const name of ["uloggd-active", "uloggd-onboarded"])
    response.headers.append(
      "set-cookie",
      `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`,
    );
  return response;
}
