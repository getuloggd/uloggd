import { ApiFailure, apiRoute } from "@/server/api/route";
import { readMissionHistory } from "@/features/missions/server/mission-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * A month of the caller's mission days, for the calendar on the Missões
 * page: the days with at least one mission done, whether all were, and the
 * missed days a protection covered. The current month in São Paulo by
 * default.
 */
export const GET = apiRoute({
  scope: "profile.read",
  bucket: "read",
  handle: ({ request, identity, db }) => {
    const month = new URL(request.url).searchParams.get("month");
    if (month !== null && !MONTH.test(month))
      throw new ApiFailure("invalid_request", "month must be YYYY-MM.");
    return db(async (client) => ({
      data: await readMissionHistory(client, identity.profileId, month),
    }));
  },
});
