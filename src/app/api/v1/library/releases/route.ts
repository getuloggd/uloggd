import { apiRoute } from "@/server/api/route";
import { readWishlistReleases } from "@/features/library/server/api/wishlist-releases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The caller's wishlisted games still to come, with their release dates,
 * for the releases calendar. Yours alone: there is no way to read another
 * person's.
 */
export const GET = apiRoute({
  scope: "library.read",
  bucket: "read",
  handle: ({ identity, db }) =>
    db(async (client) => ({
      data: await readWishlistReleases(client, identity.profileId),
    })),
});
