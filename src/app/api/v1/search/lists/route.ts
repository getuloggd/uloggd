import { ApiFailure, apiRoute } from "@/server/api/route";
import { entitySearch } from "@/features/search/server/api/search-input";
import { readListPreviews } from "@/features/lists/server/api/list-preview-read";
import { LIST_KINDS, type ListKind } from "@/features/lists/lists-types";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = apiRoute({
  public: true,
  scope: "lists.read",
  bucket: "read",
  // No `browserCache`, unlike the counts beside it: every list carries the
  // reader's like mark, which the card's heart toggles, and a copy from
  // before the reader's last press would draw it as it was and turn the next
  // press into the opposite. A reader with no identity still gets the
  // half-minute copy every public read has.
  handle: async ({ request, identity, db }) => {
    const input = entitySearch(request, ["recent", "oldest", "name", "likes"]);
    const params = new URL(request.url).searchParams;
    // One kind, several joined by commas (the site's Lists tab asks for
    // COLLECTION,BINGO), or ALL. A single kind means what it always did.
    const kind = params.get("kind") ?? "COLLECTION";
    const kinds = kind === "ALL" ? null : [...new Set(kind.split(","))];
    if (kinds?.some((one) => !LIST_KINDS.includes(one as ListKind)))
      throw new ApiFailure(
        "invalid_request",
        "kind must be COLLECTION, TIERLIST, BINGO, several of them joined by commas, or ALL.",
      );
    const limit = Number(params.get("limit") ?? 24);
    if (!Number.isInteger(limit) || limit < 1 || limit > 24)
      throw new ApiFailure(
        "invalid_request",
        "limit must be between 1 and 24.",
      );
    // readListPreviews escapes the LIKE wildcards itself, so a "_" or "%" in
    // the term means itself. Deleting them, as this did for an old filter
    // string, made "a_b" look for "ab".
    const query = input.query;
    const result = await db((client) =>
      readListPreviews(client, null, identity?.profileId ?? null, {
        visibility: "PUBLIC",
        kind: (kinds as ListKind[] | null) ?? undefined,
        sort: input.sort as "recent" | "oldest" | "name" | "likes",
        limit,
        offset: (input.page - 1) * limit,
        query: query.length >= 2 ? query : undefined,
      }),
    );
    return { data: result.data, total: result.matching };
  },
});
