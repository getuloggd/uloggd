import type { NextRequest } from "next/server";
import { z } from "zod";
import { readListPreviews } from "@/features/lists/server/api/list-preview-read";
import { asOwner } from "@/server/api/owner";
import {
  LIST_PAGE_SIZE,
  LIST_PAGE_SIZE_MAX,
} from "@/features/lists/lists-types";
import { getAuthUser } from "@/server/auth/session";

const querySchema = z.object({
  profile: z.uuid(),
  before: z.iso.datetime({ offset: true }).optional(),
  offset: z.coerce.number().int().min(0).max(2_000).optional(),
  q: z.string().trim().max(60).optional(),
  visibility: z.enum(["ALL", "PUBLIC", "FOLLOWERS", "PRIVATE"]).optional(),
  mode: z.enum(["ALL", "RANKED", "COLLECTION", "TIERLIST", "BINGO"]).optional(),
  sort: z.enum(["recent", "oldest", "name", "size", "likes"]).optional(),
  folder: z
    .union([z.literal("NONE"), z.string().regex(/^[0-9A-Za-z]{8,24}$/)])
    .optional(),
  scope: z.enum(["own", "shared"]).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(LIST_PAGE_SIZE_MAX)
    .default(LIST_PAGE_SIZE),
});

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams),
  );
  if (!parsed.success)
    return Response.json({ error: "invalid" }, { status: 400 });
  const {
    profile,
    before,
    offset,
    limit,
    q,
    visibility,
    mode,
    sort,
    folder,
    scope,
  } = parsed.data;
  const viewer = await getAuthUser();
  const isOwner = viewer?.id === profile;
  const result = await asOwner(viewer?.id ?? null, (client) =>
    readListPreviews(client, profile, viewer?.id ?? null, {
      before,
      offset: offset ?? 0,
      limit,
      query: q || undefined,
      // Owners can filter publication settings. Visitors read only rows their
      // policies permit, including lists shared with followers.
      visibility: isOwner ? visibility : "ALL",
      mode,
      sort,
      folder,
      shared: scope === "shared",
    }),
  );
  // How many matched, beside the page of them. Without it the client keeps
  // the count the server rendered with, so after any filter it both prints
  // the wrong total and offers to load more of a list that is already whole.
  return Response.json({ lists: result.data, matching: result.matching });
}
