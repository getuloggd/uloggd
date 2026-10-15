import { UUID } from "@/server/api/path";
import { apiRoute } from "@/server/api/route";
import {
  ARCADE_SLUG,
  framePolicyQuerySchema,
  type FramePolicy,
} from "@/features/arcade/contracts";
import { readFramePolicy } from "@/features/arcade/server/readers";
import { queryOf } from "@/features/arcade/server/route-input";
import {
  arcadeFailure,
  arcadeRefusal,
} from "@/features/arcade/server/refusals";
import { cachedLivePolicy } from "@/features/arcade/server/arcade-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOTHING: FramePolicy = { origin: null, app_id: null, release_id: null };

/**
 * The origin a player document may frame, read by `src/proxy.ts` with the
 * request's cookies (`arcade-contract.md` section 3). The proxy pins exactly
 * what this says and answers `frame-src 'none'` for anything but a 200 with
 * an origin, so every doubt here is a null.
 *
 * - live: the live release of a playable app. It is the same for every
 *   viewer, so Redis keeps it for 30 s by slug, and every path that changes
 *   playability forgets it.
 * - review and test: only for the reviewer holding the claim, or the owner
 *   with a check passed in the last 24 h. Never cached.
 * - override, by app id: the origin of the owner's development URL, for the
 *   owner alone on a session that passed its second factor, while the URL is
 *   usable; `release_id` is the base release it borrows from. Never cached,
 *   since a save, a clear or the clock changes it. The proxy alone checks it
 *   against the host the browser asked for (`pinnableOverrideOrigin`): this
 *   request is the proxy's own, and its Host is not the browser's.
 */
export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  noStore: true,
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const { kind, target } = queryOf(request, framePolicyQuerySchema);
    if (kind === "live" ? !ARCADE_SLUG.test(target) : !UUID.test(target))
      throw arcadeFailure("fields_invalid", { field: "target" });
    if (kind !== "live")
      return db((client) => readFramePolicy(client, kind, target));
    const policy = await cachedLivePolicy(target, async () => {
      const read = await db((client) =>
        readFramePolicy(client, "live", target),
      );
      return read.origin ? read : null;
    });
    return policy ?? NOTHING;
  },
});
