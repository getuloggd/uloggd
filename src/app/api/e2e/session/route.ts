import type { NextRequest } from "next/server";
import { getAuth } from "@/server/auth/auth";
import { apiPool } from "@/server/db/pool";
import { serializeSignedCookie } from "better-call";
import { sameOrigin } from "@/server/api/same-origin";

export const runtime = "nodejs";

/**
 * Installs a signed cookie for an existing, unexpired native fixture session.
 * Direct database tooling provisions only accounts in the reserved test domain.
 * This route cannot create users or sessions and refuses non-fixture owners.
 * Both the explicit suite flag and a loopback host are required; normal
 * deployments always answer 404.
 */
export async function POST(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:|$)/.test(host))
    return new Response(null, { status: 404 });
  if (process.env.ULOGGD_E2E !== "1")
    return new Response(null, { status: 404 });
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  if (Number(request.headers.get("content-length")) > 1024)
    return new Response(null, { status: 400 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  const { sessionToken } = (body ?? {}) as {
    sessionToken?: string;
  };
  if (
    typeof sessionToken !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(sessionToken)
  )
    return new Response(null, { status: 400 });
  const matched = (
    await apiPool().query(
      "select 1 from uloggd_auth.session s join uloggd_auth.\"user\" u on u.id=s.user_id where s.token=$1 and s.expires_at>now() and u.email like '%@uloggd-e2e.test'",
      [sessionToken],
    )
  ).rowCount;
  if (!matched) return new Response(null, { status: 401 });
  const context = await getAuth().$context;
  const cookie = context.authCookies.sessionToken;
  const serialized = await serializeSignedCookie(
    cookie.name,
    sessionToken,
    context.secret,
    cookie.attributes,
  );
  return new Response(null, {
    status: 204,
    headers: { "set-cookie": serialized },
  });
}
