import { getAuth } from "@/server/auth/auth";
import { sessionFromHeaders } from "@/server/auth/session";
import { sameOrigin } from "@/server/api/same-origin";
import { staleViewer } from "@/server/api/stale-viewer";
import { passwordSchema } from "@/features/auth/auth-validation";
import { signedInRecently } from "@/server/api/presence-rules";

/** Better Auth intentionally exposes setting the first password only on its server API. */
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  const current = await sessionFromHeaders(request.headers);
  if (!current)
    return Response.json({ error: "unauthorized" }, { status: 401 });
  const stale = staleViewer(request, current.user.id);
  if (stale) return stale;
  if (
    !current.user.mfaVerified &&
    (current.twoFactorEnabled || current.legacyMfaReenrollment)
  )
    return Response.json({ error: "mfa_required" }, { status: 403 });
  // Only an account without a password reaches setPassword, and for it a
  // recent sign-in is the proof that its owner is here. A first password is a
  // proof that outlives the session, so an old session that could set one
  // would then clear the data or delete the account with it: it signs in
  // again first, as it does before turning on two-factor or adding a passkey
  // (the assurance plugin in integrations/better-auth/config.ts).
  if (!signedInRecently(current.signedInAt))
    return Response.json(
      { error: "reauthentication_required", second_factor: false },
      { status: 403 },
    );
  let value: unknown;
  try {
    value = (await request.json()).newPassword;
  } catch {
    return Response.json({ error: "invalid_password" }, { status: 400 });
  }
  if (
    !passwordSchema.safeParse(value).success ||
    typeof value !== "string" ||
    Buffer.byteLength(value) > 72
  )
    return Response.json({ error: "invalid_password" }, { status: 400 });
  try {
    await getAuth().api.setPassword({
      headers: request.headers,
      body: { newPassword: value },
    });
    return Response.json({ updated: true });
  } catch {
    return Response.json({ error: "password_update_failed" }, { status: 400 });
  }
}
