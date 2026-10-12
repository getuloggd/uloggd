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
 * whether a layout exists. `media` resolves the ids the published document
 * names to files, and only those: an image uploaded for the draft is not in
 * it until the draft is published.
 */
export const GET = apiRoute({
  public: true,
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, db }) => {
    const username = segmentBefore(request, 1, "username", HANDLE);
    return {
      data: await db((client) => readPublishedLayout(client, username)),
    };
  },
});
