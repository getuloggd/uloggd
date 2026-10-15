import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { sessionFromHeaders } from "@/server/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Everything the account has written, in one document.
 *
 * Session-only, and not because the export is secret: it is the person's own
 * data. It is because one call returns all of it: a key that could ask for
 * this would be a key that is one leak away from the whole account, which is
 * not what anybody hands an integration a key to do.
 *
 * For the same reason a session that still owes its second factor is turned
 * away first, as the data deletion route does. The proxy sends only pages to
 * the code step, never `/api`, so without this a password alone (or a
 * provider account without the authenticator) could take the whole account
 * in one request, development URLs and every other private field included.
 */
export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  handle: async ({ request, db }) => {
    if (mfaChallengeRequired(await sessionFromHeaders(request.headers)))
      throw new ApiFailure(
        "forbidden",
        "Complete two-factor verification to continue.",
        { reason: "mfa_required" },
      );
    const everything = await db(async (client) => {
      const { rows } = await client.query<{ export: unknown }>(
        "select public.export_account_data() as export",
      );
      return rows[0]?.export ?? null;
    });
    return { data: everything };
  },
});
