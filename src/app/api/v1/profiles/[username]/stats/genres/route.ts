import { apiRoute } from "@/server/api/route";
import { segmentBefore, HANDLE } from "@/server/api/path";
import { countedLimit } from "@/server/api/paging";
import { readProfile } from "@/features/profile/server/api/profile-read";
import { readTopGenres } from "@/features/profile/server/api/profile-insights";
import { GENRE_LIMIT } from "@/features/profile/layout/layout-blocks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The genres of the games somebody played, from the catalogue entries of
 * their library, most games first. The library is read as the caller, so a
 * library closed to them answers with no genres. The profile's genre chart
 * draws it.
 */
export const GET = apiRoute({
  public: true,
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, db }) => {
    const limit = countedLimit(request, 6, GENRE_LIMIT.max);
    return db(async (client) => {
      const profile = await readProfile(
        client,
        segmentBefore(request, 2, "username", HANDLE),
      );
      return { data: await readTopGenres(client, profile.id, limit) };
    });
  },
});
