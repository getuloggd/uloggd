import { apiRoute } from "@/server/api/route";
import { segmentBefore, HANDLE } from "@/server/api/path";
import { readPublishedLayout } from "@/features/profile/server/api/profile-layout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The layout a profile is drawn with, for whoever is reading it: the owner's
 * published layout, or the default. Never the draft, the owner's included.
 * A profile the reader is not allowed to see in full answers with the
 * default, exactly like one with no layout, so the answer says nothing about
 * whether a layout exists.
 */
export const GET = apiRoute({
  public: true,
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, db }) => ({
    data: await db((client) =>
      readPublishedLayout(
        client,
        segmentBefore(request, 1, "username", HANDLE),
      ),
    ),
  }),
});
