import { jsonBody, optionalText, optionalUuid } from "@/server/api/body";
import { createAppKey } from "@/features/developers/server/apps";
import { ApiFailure, apiRoute } from "@/server/api/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SHAPE = `id, app_id, name, prefix, scopes, last_used_at, expires_at, revoked_at,
  created_at`;

/**
 * The keys themselves, and only ever from a session.
 *
 * A key that could mint another key is a key that grants itself every scope
 * the owner has, which is the whole point of a scope undone in one call. There
 * is no scope that makes this safe, so there is none: signing in is the only
 * way in.
 */
export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  handle: async ({ identity, db }) => {
    const keys = await db(async (client) => {
      const { rows } = await client.query(
        `select ${SHAPE} from public.api_keys
          where profile_id = $1
          order by created_at desc`,
        [identity.profileId],
      );
      return rows;
    });
    return { data: keys };
  },
});

/**
 * A key for one of the account's apps (body `app_id`), holding the app's
 * permissions: keys belong to apps, made and managed in the developer portal.
 * Kept here for whatever already posts to it; the portal posts to
 * /api/v1/account/apps/{id}/keys.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  status: 201,
  handle: async ({ request, db }) => {
    const body = await jsonBody(request);
    const appId = optionalUuid(body, "app_id");
    if (!appId)
      throw new ApiFailure(
        "invalid_request",
        "app_id is required: a key belongs to an app, made in the developer portal.",
      );
    const name = optionalText(body, "name", 60)?.trim();
    if (!name) throw new ApiFailure("invalid_request", "name is required.");

    const days = body.expires_in_days;
    if (days !== undefined && days !== null && typeof days !== "number")
      throw new ApiFailure(
        "invalid_request",
        "expires_in_days must be a number of days, or null to never expire.",
      );

    const made = await db((client) =>
      createAppKey(
        client,
        appId,
        name,
        (days as number | null | undefined) ?? null,
      ),
    );
    if (!made) throw new ApiFailure("internal", "The key was not created.");
    return { data: made };
  },
});
