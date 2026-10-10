import { ApiFailure, apiRoute } from "@/server/api/route";
import { readLayoutSave } from "@/features/profile/server/api/profile-layout-contract";
import {
  readOwnLayout,
  resetOwnLayout,
  saveOwnLayout,
} from "@/features/profile/server/api/profile-layout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The owner's Profile Studio layout: the draft they are editing, the copy
 * visitors see, and the version every save must name.
 */
export const GET = apiRoute({
  scope: "profile.read",
  bucket: "read",
  handle: async ({ identity, db }) => ({
    data: await db((client) => readOwnLayout(client, identity.profileId)),
  }),
});

/**
 * Saves the draft. Validated in full here before the database sees it; the
 * database keeps the version check, so two open editors cannot overwrite each
 * other, and a stale one is told the version to reload.
 */
export const PUT = apiRoute({
  scope: "profile.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const save = readLayoutSave(await request.text());
    if (!save.ok)
      throw new ApiFailure(
        "invalid_request",
        save.detail,
        save.issues ? { issues: save.issues } : undefined,
      );
    return {
      data: await db((client) =>
        saveOwnLayout(client, save.layout, save.version),
      ),
    };
  },
});

/** Back to the default layout, for the owner and for everyone else. */
export const DELETE = apiRoute({
  scope: "profile.write",
  bucket: "write",
  handle: async ({ db }) => {
    await db((client) => resetOwnLayout(client));
    return { data: { reset: true } };
  },
});
