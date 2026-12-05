import { HANDLE } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { readTransferPreview } from "@/features/wallet/server/mineral-transfers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Before a send: who would receive it (the card the dialog shows, so a
 * lookalike name is told apart by its picture, its @ and its age), what the
 * caller may send them right now and why not, and the caller's own balances.
 *
 * Advice for the interface. The send reads every rule again under its lock,
 * so nothing here is a promise.
 */
export const GET = apiRoute({
  scope: "profile.read",
  bucket: "read",
  personal: () => true,
  handle: async ({ request, db }) => {
    const username = new URL(request.url).searchParams.get("username") ?? "";
    if (!HANDLE.test(username))
      throw new ApiFailure("invalid_request", "username is required.");
    return {
      data: await db((client) => readTransferPreview(client, username)),
    };
  },
});
