import { apiRoute } from "@/server/api/route";
import { segmentBefore, HANDLE } from "@/server/api/path";
import { readProfile } from "@/features/profile/server/api/profile-read";
import { readProfileBadges } from "@/features/badges/server/badge-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The badges somebody earned, as the caller may see them, how many members
 * hold each, and for the profile's owner the progress toward every badge.
 * The profile's badge block and its badges page read it.
 */
export const GET = apiRoute({
  public: true,
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, identity, db }) =>
    db(async (client) => {
      const profile = await readProfile(
        client,
        segmentBefore(request, 1, "username", HANDLE),
      );
      return {
        data: await readProfileBadges(
          client,
          profile.id,
          identity?.profileId ?? null,
        ),
      };
    }),
});
