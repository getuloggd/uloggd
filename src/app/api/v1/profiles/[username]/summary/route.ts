import { apiRoute } from "@/server/api/route";
import { segmentBefore, HANDLE } from "@/server/api/path";
import { readProfileSummary } from "@/features/profile/server/api/profile-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = apiRoute({
  public: true,
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, db }) =>
    db(async (client) => {
      return {
        data: await readProfileSummary(
          client,
          segmentBefore(request, 1, "username", HANDLE),
        ),
      };
    }),
});
