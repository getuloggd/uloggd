import { apiRoute } from "@/server/api/route";
import { readOwnerView } from "@/features/arcade/server/readers";
import { removeArcadeApp } from "@/features/arcade/server/arcade-calls";
import { appIdFrom } from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";
import { sendArcadeMail } from "@/features/arcade/server/arcade-mail";
import { forgetArcadeApp } from "@/features/arcade/server/playability";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Takes the game off Arcade for good: the slug and the origin are never
 * reused, and the evidence stays for 180 days. A recent sign-in, the caches
 * forgotten at once so no new player document frames it, and an email.
 */
export const POST = apiRoute({
  sessionOnly: true,
  recentSignIn: true,
  bucket: "write",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    const view = await db(async (client) => {
      await removeArcadeApp(client, appId);
      return readOwnerView(client, appId);
    });
    await forgetArcadeApp(appId, view?.slug ?? null);
    void sendArcadeMail(
      appId,
      view?.listing.approved?.name ?? view?.slug ?? null,
      { kind: "app_removed" },
    );
    return { data: { app: view } };
  },
});
