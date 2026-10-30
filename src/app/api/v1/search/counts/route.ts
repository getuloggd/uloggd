import { apiRoute } from "@/server/api/route";
import { readListPreviews } from "@/features/lists/server/api/list-preview-read";
import { countActivityRows } from "@/features/activity/server/api/activity-query";
import { countCompanies, countGames } from "@/integrations/igdb/igdb";
import { series } from "@/features/series/server/api/series";
import { containsPattern } from "@/features/search/server/api/contains-pattern";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Counts stop here: a tab says "1000+", not how big the catalogue is. */
const CAP = 1000;

/**
 * How many results each search tab holds for a query, for the counts beside
 * the tabs. Each one asks the same reader its tab does (with a page of one),
 * so a count never disagrees with what the tab then shows; games and the
 * other catalogue counts stop at a cap instead of counting everything. One
 * request for every tab, briefly cached, so typing does not cost seven.
 */
export const GET = apiRoute({
  public: true,
  scope: "catalog.read",
  bucket: "read",
  browserCache: () => 60,
  handle: async ({ request, identity, db }) => {
    const raw = (new URL(request.url).searchParams.get("q") ?? "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 80);
    const query = raw.length >= 2 ? raw : "";
    // The lists are counted with the term as the Lists tab searches it:
    // readListPreviews escapes the LIKE wildcards itself.
    const listQuery = query;
    const viewer = identity?.profileId ?? null;
    // The site's own counts, one query after another on one connection,
    // started first so they run while the catalogue counts below do.
    const local = db(async (client) => {
      const [reviews, lists, tierlists, people, awards] = await series(
        () =>
          countActivityRows(client, "review", {
            search: query,
            order: "recent",
            kinds: ["review"],
            limit: 1,
            offset: 0,
          }),
        // Bingo cards are lists to the reader, so the Lists tab holds them
        // with the collections; a pyramid is a tier list and counts there.
        () =>
          readListPreviews(client, null, viewer, {
            visibility: "PUBLIC",
            kind: ["COLLECTION", "BINGO"],
            sort: "recent",
            limit: 1,
            offset: 0,
            query: listQuery.length >= 2 ? listQuery : undefined,
          }).then((result) => result.matching),
        () =>
          readListPreviews(client, null, viewer, {
            visibility: "PUBLIC",
            kind: "TIERLIST",
            sort: "recent",
            limit: 1,
            offset: 0,
            query: listQuery.length >= 2 ? listQuery : undefined,
          }).then((result) => result.matching),
        async () =>
          (
            await client.query<{ total: number }>(
              `select count(*)::int as total from (select 1 from public.profiles
                   where username is not null
                     and ($1::text is null or username ilike $1 or display_name ilike $1)
                   limit $2) c`,
              // Built as the people tab builds it, so a term with a % or a _
              // counts what that tab finds.
              [query ? containsPattern(query) : null, CAP],
            )
          ).rows[0].total,
        async () =>
          (
            await client.query<{ total: number }>(
              `select count(*)::int as total from (select 1 from public.game_awards a
                   where a.status = 'PUBLISHED'
                     and ($1::text = '' or a.name ilike '%'||replace(replace(replace($1,'\\','\\\\'),'%','\\%'),'_','\\_')||'%')
                   limit $2) c`,
              [query.slice(0, 60), CAP],
            )
          ).rows[0].total,
      );
      return { reviews, lists, tierlists, people, awards };
    });
    const [games, companies, rest] = await Promise.all([
      countGames(query, CAP).catch(() => null),
      // With nothing typed the companies tab lists the whole catalogue, as
      // the games tab does, so it gets a count too (capped like theirs).
      countCompanies(query, CAP).catch(() => null),
      local,
    ]);
    return { data: { games, companies, ...rest }, cap: CAP };
  },
});
