import { apiRoute } from "@/server/api/route";
import { noticeRequestSchema } from "@/features/arcade/contracts";
import { acceptNotice } from "@/features/arcade/server/arcade-calls";
import { bodyOf } from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Jogar on the first-play notice. Recorded per app and origin, taken from the
 * play itself, so it is asked again whenever the game moves to another host.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  noStore: true,
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const { instance_id } = await bodyOf(request, noticeRequestSchema);
    await db((client) => acceptNotice(client, instance_id));
    return new Response(null, { status: 204 });
  },
});
