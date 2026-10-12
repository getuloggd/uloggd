import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import {
  LAYOUT_MEDIA_ID,
  removeLayoutMedia,
} from "@/features/profile/server/api/profile-layout-media";
import { lastSegment } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { sessionFromHeaders } from "@/server/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Removes one of the owner's layout images. While the draft or the published
 * layout still names it the answer is a 409 `in_use`, because a page would be
 * left with a hole; `?force=true` removes it anyway. The file itself goes to
 * the cleanup queue, which `apiRoute` drains after every write. A session
 * that still owes its second factor is turned away first, as the upload
 * does: the table's trigger would refuse the removal anyway, but only this
 * says why.
 */
export const DELETE = apiRoute({
  sessionOnly: true,
  scope: "profile.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    if (mfaChallengeRequired(await sessionFromHeaders(request.headers)))
      throw new ApiFailure(
        "forbidden",
        "Complete two-factor verification to continue.",
        { reason: "mfa_required" },
      );
    const id = lastSegment(request, "layout image id", LAYOUT_MEDIA_ID);
    const force = new URL(request.url).searchParams.get("force") === "true";
    const removed = await db((client) => removeLayoutMedia(client, id, force));
    if (!removed)
      throw new ApiFailure(
        "not_found",
        "No layout image of yours with that id.",
      );
    return { data: { id, deleted: true } };
  },
});
