import { jsonBody, optionalText } from "@/server/api/body";
import { segmentBefore, UUID } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";
import {
  createAppKey,
  listAppKeys,
  readApp,
} from "@/features/developers/server/apps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  handle: async ({ request, db }) => {
    const id = segmentBefore(request, 1, "app id", UUID);
    const keys = await db(async (client) =>
      (await readApp(client, id)) ? listAppKeys(client, id) : null,
    );
    if (!keys)
      throw new ApiFailure("not_found", "No app of yours with that id.");
    return { data: keys };
  },
});

/**
 * A key for the app, holding the app's permissions. The token comes back
 * once, in this answer: only its hash is ever stored.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  status: 201,
  handle: async ({ request, db }) => {
    const id = segmentBefore(request, 1, "app id", UUID);
    const body = await jsonBody(request);
    const name = optionalText(body, "name", 60)?.trim();
    if (!name) throw new ApiFailure("invalid_request", "name is required.");
    const days = body.expires_in_days;
    if (
      days !== undefined &&
      days !== null &&
      (typeof days !== "number" ||
        !Number.isInteger(days) ||
        days < 1 ||
        days > 3650)
    )
      throw new ApiFailure(
        "invalid_request",
        "expires_in_days must be a whole number of days, or null to never expire.",
      );
    const made = await db((client) =>
      createAppKey(
        client,
        id,
        name,
        (days as number | null | undefined) ?? null,
      ),
    );
    if (!made) throw new ApiFailure("internal", "The key was not created.");
    return { data: made };
  },
});
