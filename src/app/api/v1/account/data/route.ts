import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { jsonBody } from "@/server/api/body";
import { presenceFailure, provePresence } from "@/server/api/presence";
import { readPresenceProof } from "@/server/api/presence-rules";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { sessionFromHeaders } from "@/server/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CATEGORIES = [
  "library",
  "reviews",
  "sessions",
  "journeys",
  "lists",
  "screenshots",
  "comments",
  "views",
  "everything",
] as const;

/**
 * Throwing away one kind of thing, on purpose and by name.
 *
 * The category is required and never defaults: a delete that guesses what it
 * was asked to remove is a delete nobody can take back.
 *
 * And it asks the person to show they are the owner, now: the password, or
 * for an account without one a recent sign-in or a second-factor code
 * (`presence-rules.ts`). A session left open is enough to read the account,
 * and was enough to empty it.
 *
 * Before any of that, a session that still owes its second factor is turned
 * away, as `DELETE /api/account` does. The proxy only sends pages to the code
 * step, never `/api`, and the presence check counts a fresh sign-in as proof,
 * so without this an OAuth sign-in by someone who holds the provider account
 * but not the authenticator could clear whatever the database lets through
 * without the factor. A key never gets this far: the route is session only.
 */
export const DELETE = apiRoute({
  sessionOnly: true,
  bucket: "write",
  handle: async ({ request, db }) => {
    const category = new URL(request.url).searchParams.get("category") ?? "";
    if (!(CATEGORIES as readonly string[]).includes(category))
      throw new ApiFailure(
        "invalid_request",
        `category must be one of ${CATEGORIES.join(", ")}.`,
      );

    if (mfaChallengeRequired(await sessionFromHeaders(request.headers)))
      throw new ApiFailure(
        "forbidden",
        "Complete two-factor verification to continue.",
        { reason: "mfa_required" },
      );

    const refusal = await provePresence(
      request.headers,
      readPresenceProof(await jsonBody(request)),
    );
    if (refusal) throw presenceFailure(refusal);

    const removed = await db(async (client) => {
      const { rows } = await client.query<{ removed: string }>(
        "select public.erase_account_data(category => $1) as removed",
        [category],
      );
      return Number(rows[0]?.removed ?? 0);
    });
    return { data: { category, removed } };
  },
});
