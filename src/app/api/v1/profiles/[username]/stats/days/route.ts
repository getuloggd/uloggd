import { ApiFailure, apiRoute } from "@/server/api/route";
import { segmentBefore, HANDLE } from "@/server/api/path";
import { readProfile } from "@/features/profile/server/api/profile-read";
import { readActivityDays } from "@/features/profile/server/api/profile-insights";
import { HEATMAP_PERIODS } from "@/features/profile/layout/layout-blocks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What somebody did on each of their last days, counted in the database:
 * sessions by the day they were played, reviews and shots by the day they
 * were posted, read as the caller, so only what the caller may see is
 * counted. The profile's activity map draws it.
 */
export const GET = apiRoute({
  public: true,
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, db }) => {
    const asked = new URL(request.url).searchParams.get("days") ?? "90";
    const days = HEATMAP_PERIODS.find((one) => String(one) === asked);
    if (!days)
      throw new ApiFailure(
        "invalid_request",
        `days must be one of ${HEATMAP_PERIODS.join(", ")}.`,
      );
    return db(async (client) => {
      const profile = await readProfile(
        client,
        segmentBefore(request, 2, "username", HANDLE),
      );
      return { data: await readActivityDays(client, profile.id, days) };
    });
  },
});
