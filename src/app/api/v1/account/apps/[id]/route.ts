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
 * Arcade was retired on 2026-12-01, and its rows stay in the database,
 * inert. An app that still owns a game that was never removed from it cannot
 * be deleted: the trigger `developer_apps_arcade_guard` (0127) raises
 * `remove_from_arcade_first` at 42501, so the evidence the game keeps is not
 * shed with the app. Only the team can remove it now; this says the refusal
 * as the conflict it is, with the reason the portal turns into words.
 */
function arcadeFirst(error: unknown) {
  const { code, message } = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
  };
  return code === "42501" && message === "remove_from_arcade_first"
    ? new ApiFailure(
        "conflict",
        "This app still owns a game from the retired Arcade; contact uloggd to remove it first.",
        { reason: "remove_from_arcade_first" },
      )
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
