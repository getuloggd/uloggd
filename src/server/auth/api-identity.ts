import "server-only";
import type { ApiIdentity } from "./identity";
import { apiPool } from "@/server/db/pool";
import { sameOrigin } from "@/server/api/same-origin";
import { sessionFromHeaders } from "./session";
import { secondFactorOwed } from "@/features/auth/mfa-challenge";

async function fromKey(request: Request): Promise<ApiIdentity | null> {
  const presented = /^Bearer\s+(\S+)$/i.exec(
    request.headers.get("authorization") ?? "",
  )?.[1];
  if (!presented) return null;
  try {
    const row = (
      await apiPool().query<{
        key_id: string;
        profile_id: string;
        scopes: string[];
      }>("select * from public.resolve_api_key($1)", [presented])
    ).rows[0];
    return row
      ? {
          kind: "key",
          keyId: row.key_id,
          profileId: row.profile_id,
          scopes: row.scopes ?? [],
        }
      : null;
  } catch {
    return null;
  }
}

/** An invalid bearer key never falls back to an authenticated browser cookie. */
export async function identifyRequest(
  request: Request,
): Promise<ApiIdentity | null> {
  if (request.headers.has("authorization")) return fromKey(request);
  if (!sameOrigin(request)) return null;
  const current = await sessionFromHeaders(request.headers);
  return current
    ? {
        kind: "session",
        profileId: current.user.id,
        sessionId: current.user.sessionId,
        mfaVerified: current.user.mfaVerified,
        passkeyVerified: current.user.passkeyVerified,
        secondFactorOwed: secondFactorOwed(current),
      }
    : null;
}
