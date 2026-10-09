import { jsonBody, optionalText } from "@/server/api/body";
import { ApiFailure, apiRoute } from "@/server/api/route";
import {
  createApp,
  listApps,
  readApp,
} from "@/features/developers/server/apps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The account's developer apps, and only ever from a session: an app holds
 * keys, and a key that could make apps could make itself more keys.
 */
export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  handle: async ({ identity, db }) => ({
    data: await db((client) => listApps(client, identity.profileId)),
  }),
});

export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  status: 201,
  handle: async ({ request, db }) => {
    const body = await jsonBody(request);
    const name = optionalText(body, "name", 60)?.trim();
    if (!name) throw new ApiFailure("invalid_request", "name is required.");
    const description = optionalText(body, "description", 400)?.trim() ?? "";
    const app = await db(async (client) => {
      const id = await createApp(client, name, description);
      return id ? readApp(client, id) : null;
    });
    if (!app) throw new ApiFailure("internal", "The app was not created.");
    return { data: app };
  },
});
