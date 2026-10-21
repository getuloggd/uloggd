import { apiRoute } from "@/server/api/route";
import { activityInput } from "@/features/activity/server/api/activity-input";
import { readActivity } from "@/features/activity/server/api/activity-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = apiRoute({
  public: true,
  scope: "profile.read",
  bucket: "read",
  // Never kept in a signed-in reader's browser, the public gallery included:
  // every item carries the reader's like mark, which the card's heart
  // toggles, and a copy from before the reader's last press would draw it as
  // it was and turn the next press into the opposite. A reader with no
  // identity still gets the half-minute copy every public read has.
  handle: async ({ request, identity, db }) => {
    const options = activityInput(request);
    return {
      data: await db((client) =>
        readActivity(client, identity?.profileId ?? null, options),
      ),
    };
  },
});
