import type { PoolClient } from "pg";
import { jsonBody, optionalBool } from "@/server/api/body";
import { ApiFailure, apiRoute } from "@/server/api/route";
import {
  offsetFor,
  pageMeta,
  PAGE_SIZE,
  requestedPage,
  withoutCount,
} from "@/server/api/paging";
import { searchTerm } from "@/features/search/server/api/search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Who has asked to follow a private account and is still waiting.
 *
 * Only the incoming direction exists. The outgoing one (what this account has
 * asked of others) is the other person's queue to answer, and listing it here
 * would be reading a decision that has not been made about somebody else.
 */
export const GET = apiRoute({
  scope: "social.read",
  bucket: "read",
  handle: async ({ request, identity, db }) => {
    const page = requestedPage(request);
    const term = searchTerm(request);

    const rows = await db(async (client) => {
      const result = await client.query(
        `select asker.id, asker.username, asker.display_name, asker.avatar_url,
                asker.verified, ask.created_at, count(*) over() as total_count
           from public.follow_requests ask
           join public.profiles asker on asker.id = ask.requester_id
          where ask.target_id = $1
            and ($4::text is null
                 or asker.username ilike $4
                 or asker.display_name ilike $4)
          order by ask.created_at desc, asker.id desc
          limit $2 offset $3`,
        [identity.profileId, PAGE_SIZE, offsetFor(page), term],
      );
      return result.rows as Record<string, unknown>[];
    });

    return { data: withoutCount(rows), page: pageMeta(page, rows) };
  },
});

/**
 * Answering every waiting request at once: PUT accepts them all, DELETE
 * declines them all, and each says how many it answered.
 *
 * One statement in the database, which answers each request the way the
 * single route does (an approval goes through the same follow triggers and
 * asks for the same second factor), so a request that lands while it runs is
 * answered with the rest or left waiting, never half done. `all` has to be
 * said: a bare PUT or DELETE on the queue reads like a mistake, and an
 * emptied queue does not come back.
 */
async function answerAll(client: PoolClient, approve: boolean) {
  const { rows } = await client.query<{ answered: number }>(
    "select public.review_all_follow_requests(approve => $1::boolean) as answered",
    [approve],
  );
  return rows[0]?.answered ?? 0;
}

export const PUT = apiRoute({
  scope: "social.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    if (optionalBool(await jsonBody(request), "all") !== true)
      throw new ApiFailure(
        "invalid_request",
        'Send {"all": true} to accept every waiting request; one request is answered at /social/follow-requests/{username}.',
      );
    return {
      data: { approved: await db((client) => answerAll(client, true)) },
    };
  },
});

export const DELETE = apiRoute({
  scope: "social.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    if (new URL(request.url).searchParams.get("all") !== "true")
      throw new ApiFailure(
        "invalid_request",
        "Add ?all=true to decline every waiting request; one request is answered at /social/follow-requests/{username}.",
      );
    return {
      data: { declined: await db((client) => answerAll(client, false)) },
    };
  },
});
