import { jsonBody, optionalText } from "@/server/api/body";
import { lastSegment, UUID } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";
import {
  deleteApp,
  describeApp,
  listAppKeys,
  readApp,
  setAppScopes,
} from "@/features/developers/server/apps";
import { KNOWN_SCOPES } from "@/features/developers/app-scopes";
import { arcadeRefusal } from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const missing = () =>
  new ApiFailure("not_found", "No app of yours with that id.");

export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  handle: async ({ request, db }) => {
    const id = lastSegment(request, "app id", UUID);
    const found = await db(async (client) => {
      const app = await readApp(client, id);
      return app ? { ...app, keys: await listAppKeys(client, id) } : null;
    });
    if (!found) throw missing();
    return { data: found };
  },
});

/** Name, description and permissions; each is optional, all in one write. */
export const PATCH = apiRoute({
  sessionOnly: true,
  bucket: "write",
  handle: async ({ request, db }) => {
    const id = lastSegment(request, "app id", UUID);
    const body = await jsonBody(request);
    const name = optionalText(body, "name", 60)?.trim();
    if (name === "")
      throw new ApiFailure("invalid_request", "name cannot be empty.");
    const description = optionalText(body, "description", 400)?.trim();
    let scopes: string[] | null = null;
    if (body.scopes !== undefined) {
      if (
        !Array.isArray(body.scopes) ||
        body.scopes.some(
          (one) => typeof one !== "string" || !KNOWN_SCOPES.has(one),
        )
      )
        throw new ApiFailure(
          "invalid_request",
          "scopes must be a list of known scope names.",
        );
      scopes = body.scopes as string[];
    }
    const app = await db(async (client) => {
      if (name !== undefined || description !== undefined)
        if (!(await describeApp(client, id, { name, description })))
          return null;
      if (scopes && !(await setAppScopes(client, id, scopes))) return null;
      return readApp(client, id);
    });
    if (!app) throw missing();
    return { data: app };
  },
});

/**
 * An app with a game still on Arcade cannot go: its developer removes the
 * game first ("Remova do Arcade primeiro"), so the evidence an Arcade app
 * keeps cannot be shed by deleting what it hangs from. The database refuses;
 * this only says it as the conflict it is, with the reason.
 */
function arcadeFirst(error: unknown) {
  const refusal = arcadeRefusal(error);
  return refusal?.extra?.reason === "remove_from_arcade_first"
    ? new ApiFailure("conflict", refusal.detail, refusal.extra)
    : null;
}

/** The app and every key it holds: they stop working on the next request. */
export const DELETE = apiRoute({
  sessionOnly: true,
  bucket: "write",
  refusal: arcadeFirst,
  handle: async ({ request, db }) => {
    const id = lastSegment(request, "app id", UUID);
    const deleted = await db((client) => deleteApp(client, id));
    if (!deleted) throw missing();
    return { data: { id, deleted: true } };
  },
});
