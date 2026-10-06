import { ApiFailure, apiRoute } from "@/server/api/route";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import { segmentBefore, HANDLE } from "@/server/api/path";
import { readProfile } from "@/features/profile/server/api/profile-read";
import { countedLimit, requestedPage } from "@/server/api/paging";
import { GAME_STATUSES } from "@/server/api/enums";
import type { ProfileLibraryRecord } from "@/features/profile/profile-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The shelves a library page offers, as filters. A flag is independent of the
// status (a replay is both PLAYING and COMPLETED), so each is its own switch.
const FLAGS = ["playing", "backlog", "wishlist", "liked"] as const;
const SORTS = {
  updated: "updated_at desc, igdb_id desc",
  rating: "quick_rating desc nulls last, updated_at desc, igdb_id desc",
} as const;

function oneOf<T extends string>(
  value: string | null,
  allowed: readonly T[],
  field: string,
): T | null {
  if (value === null || value === "") return null;
  const match = allowed.find((option) => option === value.toUpperCase());
  if (!match)
    throw new ApiFailure(
      "invalid_request",
      `${field} must be one of ${allowed.join(", ")}.`,
    );
  return match;
}

/**
 * Anybody's library, by their username, with whatever key reads it.
 *
 * The rows are read as the caller, so what comes back is what that person
 * shows to the caller: everything for a public library, nothing for a private
 * one, and a followers-only library only to a follower. A key never sees more
 * than its owner would on the site.
 */
export const GET = apiRoute({
  public: true,
  scope: "library.read",
  bucket: "read",
  handle: async ({ request, db }) => {
    const url = new URL(request.url);
    const limit = countedLimit(request, 100, 1000);
    const page = requestedPage(request);
    const status = oneOf(
      url.searchParams.get("status"),
      GAME_STATUSES,
      "status",
    );
    const flags = FLAGS.filter((flag) => {
      const value = url.searchParams.get(flag);
      if (value === null) return false;
      if (value === "true" || value === "1") return true;
      if (value === "false" || value === "0") return false;
      throw new ApiFailure("invalid_request", `${flag} must be true or false.`);
    });
    const sortKey = url.searchParams.get("sort") ?? "updated";
    if (!(sortKey in SORTS))
      throw new ApiFailure(
        "invalid_request",
        `sort must be one of ${Object.keys(SORTS).join(", ")}.`,
      );
    const order = SORTS[sortKey as keyof typeof SORTS];
    return db(async (client) => {
      const profile = await readProfile(
        client,
        segmentBefore(request, 1, "username", HANDLE),
      );
      const where = ["profile_id = $1"];
      const args: unknown[] = [profile.id];
      if (status) {
        args.push(status);
        where.push(`status = $${args.length}`);
      }
      // Fixed column names from the list above, never the caller's text.
      for (const flag of flags) where.push(flag);
      args.push(limit + 1, (page - 1) * limit);
      const { rows } = await client.query<
        ProfileLibraryRecord & { game_slug: string | null }
      >(
        `select igdb_id,game_slug,status,playing,backlog,wishlist,liked,
                quick_rating,custom_cover_url,updated_at
           from public.user_games where ${where.join(" and ")}
          order by ${order} limit $${args.length - 1} offset $${args.length}`,
        args,
      );
      const data = rows.slice(0, limit);
      const has_more = rows.length > limit;
      const owner = {
        username: profile.username,
        display_name: profile.display_name,
      };

      // `games=1` hydrates the catalogue entry for every row in the page.
      //
      // A library row is an id and a status; a library screen is covers and
      // names. Asking separately means the caller cannot draw anything until
      // two round trips have finished, and the ids for the second one only
      // exist after the first. Answered together, one call draws the page.
      if (url.searchParams.get("games") !== "1")
        return { data, has_more, profile: owner };
      return {
        data,
        has_more,
        profile: owner,
        games: await getGamesForRows(data),
      };
    });
  },
});
