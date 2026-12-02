import { apiRoute } from "@/server/api/route";
import { readProfile } from "@/features/profile/server/api/profile-read";
import { readGalleryFolders } from "@/features/screenshots/server/gallery-folder-read";
import { segmentBefore, HANDLE } from "@/server/api/path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Somebody's gallery folders as the reader may see them: anybody but the
 * owner gets only the folders holding a live item they can see, counted and
 * covered with those items alone.
 */
export const GET = apiRoute({
  public: true,
  scope: "screenshots.read",
  bucket: "read",
  handle: ({ request, db }) =>
    db(async (client) => {
      const profile = await readProfile(
        client,
        segmentBefore(request, 2, "username", HANDLE),
      );
      return readGalleryFolders(client, profile.id);
    }),
});
