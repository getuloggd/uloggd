import "server-only";
import { catalogPool } from "@/server/db/catalog-pool";
import { publicCatalogue } from "./catalog-runtime";
import { likeLiteral } from "./like-literal";
import type { CatalogDocument } from "@/integrations/igdb/catalog-document";

/**
 * Every catalogue read a page makes, answered by the catalog database.
 *
 * No function here talks to IGDB. A page renders from `catalog.games`,
 * `catalog.companies`, `catalog.objects` and `catalog.community_signals`,
 * with the shared catalogue cache (local LRU, then Redis) in front of the
 * aggregates. IGDB is reached only by the bootstrap, reconciliation and the
 * webhook worker, out of any request.
 *
 * Ordering never uses an IGDB opinion. "Popular", "anticipated" and "for
 * you" sort by uloggd's own signals; the catalogue relevance tier breaks
 * ties and decides what may appear at all; release dates order the rest.
 */

/** What a shelf may show: live, findable, a game rather than an add-on. */
const SHELF = `g.deleted_at is null and g.cover_image_id is not null
  and g.catalog_relevance_tier >= 2 and coalesce(g.category,0) = any('{0,8,9}'::integer[])`;

const today = () => Math.floor(Date.now() / 86_400_000) * 86_400;

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>) {
  const answer = await publicCatalogue.read<T>(
    [key],
    async () => new Map([[key, [await load()]]]),
    { ttlMs, staleMs: ttlMs },
  );
  return answer.get(key)![0];
}

async function documents(sql: string, values: unknown[] = []) {
  const { rows } = await catalogPool().query<{ payload: CatalogDocument }>(
    sql,
    values,
  );
  return rows.map((row) => row.payload);
}

export type DiscoveryShelf = "popular" | "anticipated" | "upcoming" | "gems";

/**
 * The home shelves.
 *
 * - popular: uloggd popularity; topped up with established recent releases
 *   while the community is too small to fill it (cold start).
 * - anticipated: unreleased games uloggd people wishlist or talk about,
 *   then established announced games by date.
 * - upcoming: the next four months, by date.
 * - gems: well rated by uloggd, older than two years, not already popular
 *   here. Empty until the community has rated enough; never IGDB ratings.
 */
export function discoveryShelf(kind: DiscoveryShelf) {
  return cached(`local-discovery:v3:${kind}`, 15 * 60_000, () => {
    const now = today();
    switch (kind) {
      case "popular":
        return documents(
          `(select g.payload, 0 as bucket, s.popularity_score as score, g.first_release_date
            from catalog.community_signals s join catalog.games g on g.id = s.game_id
            where ${SHELF} and s.popularity_score > 0
            order by s.popularity_score desc, g.catalog_relevance_tier desc, g.id limit 16)
           union all
           (select g.payload, 1, 0, g.first_release_date from catalog.games g
            where ${SHELF} and g.catalog_relevance_tier = 3
              and g.first_release_date between $1 - 63072000 and $1
            order by g.first_release_date desc, g.id limit 16)
           order by bucket, score desc, first_release_date desc limit 16`,
          [now],
        ).then(unique(16));
      case "anticipated":
        return documents(
          `select g.payload from catalog.games g
           left join catalog.community_signals s on s.game_id = g.id
           where ${SHELF} and g.first_release_date > $1
             and (coalesce(s.wishlist_count,0) + coalesce(s.trending_score,0) > 0 or g.catalog_relevance_tier = 3)
           order by coalesce(s.wishlist_count,0) desc, coalesce(s.trending_score,0) desc,
             g.catalog_relevance_tier desc, g.first_release_date asc, g.id
           limit 12`,
          [now],
        );
      case "upcoming":
        return documents(
          `select g.payload from catalog.games g
           where ${SHELF} and g.first_release_date > $1 and g.first_release_date < $1 + 10368000
           order by g.first_release_date asc, g.catalog_relevance_tier desc, g.id limit 12`,
          [now],
        );
      case "gems":
        return documents(
          `select g.payload from catalog.community_signals s join catalog.games g on g.id = s.game_id
           where ${SHELF} and coalesce(g.category,0) = 0 and g.first_release_date < $1 - 63072000
             and s.rating_count >= 3 and s.weighted_rating >= 80
             and s.popularity_score < (select coalesce(percentile_cont(0.9) within group (order by popularity_score),0)
                                       from catalog.community_signals where popularity_score > 0)
           order by s.weighted_rating desc, s.rating_count desc, g.id limit 12`,
          [now],
        );
    }
  });
}

const unique =
  (limit: number) =>
  (rows: CatalogDocument[]): CatalogDocument[] =>
    [...new Map(rows.map((row) => [row.id, row])).values()].slice(0, limit);

/**
 * Recommendations from a viewer's recent games: their most common genres,
 * then what uloggd people engage with in those genres.
 */
export async function forYou(seed: number[], exclude: number[]) {
  const { rows } = await catalogPool().query<{ genre: number }>(
    `select genre from catalog.games g, unnest(g.genre_ids) genre
     where g.id = any($1::bigint[]) group by genre order by count(*) desc, genre limit 3`,
    [seed],
  );
  if (!rows.length) return [];
  return documents(
    `select g.payload from catalog.games g
     left join catalog.community_signals s on s.game_id = g.id
     where ${SHELF} and coalesce(g.category,0) = 0 and g.genre_ids && $1::integer[]
       and not g.id = any($2::bigint[])
     order by coalesce(s.popularity_score,0) desc, g.catalog_relevance_tier desc,
       g.first_release_date desc nulls last, g.id
     limit 18`,
    [rows.map((row) => row.genre), [...new Set([...seed, ...exclude])]],
  );
}

/** Other editions of a game: every row whose version parent it is. */
export function editionsOf(rootId: number) {
  return documents(
    `select payload from catalog.games where version_parent_id = $1 and deleted_at is null
     order by first_release_date nulls last, id limit 500`,
    [rootId],
  );
}

export type EventRow = {
  id: number;
  name: string;
  slug: string;
  description?: string;
  start_time?: number;
  end_time?: number;
  live_stream_url?: string;
  event_logo?: { image_id: string };
};

export async function eventsOf(gameIds: number[], limit: number) {
  if (!gameIds.length) return [];
  const { rows } = await catalogPool().query<{ payload: EventRow }>(
    `select payload from catalog.objects
     where kind = 'events' and deleted_at is null and game_ids && $1::integer[]
     order by (payload->>'start_time')::bigint desc nulls last, id desc limit $2`,
    [gameIds, limit],
  );
  return rows.map((row) => row.payload);
}

/** IGDB's completion times, with their source, or nothing. */
export async function durationOf(gameId: number) {
  const { rows } = await catalogPool().query<{
    hastily: number | null;
    normally: number | null;
    completely: number | null;
    count: number;
  }>(
    `select hastily_seconds as hastily, normally_seconds as normally,
       completely_seconds as completely, submission_count as count
     from catalog.external_game_durations where game_id = $1 and source = 'igdb'`,
    [gameId],
  );
  return rows[0] ?? null;
}

export type CompanyRow = {
  id: number;
  name: string;
  slug: string;
  description: string;
  country: number | null;
  start_date: number | null;
  status: string | null;
  logo_image_id: string | null;
  websites: string[];
  developed: number[];
  published: number[];
  igdb_url: string | null;
  parent: { name: string; slug: string } | null;
};

export async function companyBySlug(slug: string) {
  const { rows } = await catalogPool().query<CompanyRow>(
    `select c.id, c.name, c.slug, c.description, c.country, c.start_date, c.status,
       c.logo_image_id, c.websites, c.developed, c.published, c.igdb_url,
       case when p.id is null then null else jsonb_build_object('name', p.name, 'slug', p.slug) end as parent
     from catalog.companies c left join catalog.companies p on p.id = c.parent_id
     where c.slug = $1 and c.deleted_at is null`,
    [slug],
  );
  return rows[0] ?? null;
}

/** A company shelf: its games in one role, the ones uloggd engages with first. */
export function companyShelf(ids: number[], limit: number) {
  if (!ids.length) return Promise.resolve([]);
  return documents(
    `select g.payload from catalog.games g left join catalog.community_signals s on s.game_id = g.id
     where g.id = any($1::bigint[]) and ${SHELF}
     order by coalesce(s.popularity_score,0) desc, g.catalog_relevance_tier desc,
       g.first_release_date desc nulls last, g.id
     limit $2`,
    [ids, limit],
  );
}

/** Releases per year, genres and platforms, over every dated release. */
export function companyCatalogue(companyId: number) {
  return cached(
    `local-company-catalogue:v1:${companyId}`,
    60 * 60_000,
    async () => {
      const { rows } = await catalogPool().query<{
        timeline: { year: number; count: number }[] | null;
        genres: { id: number; name: string; count: number }[] | null;
        platforms: { id: number; name: string; count: number }[] | null;
        counted: number;
      }>(
        `with releases as (
         select g.first_release_date, g.payload from catalog.games g
         where g.company_ids @> array[$1::integer] and g.first_release_date is not null and g.deleted_at is null
       ),
       timeline as (
         select extract(year from to_timestamp(first_release_date))::integer as year, count(*)::integer as count
         from releases group by 1
       ),
       genres as (
         select (x->>'id')::integer as id, x->>'name' as name, count(*)::integer as count
         from releases, jsonb_array_elements(coalesce(payload->'genres','[]')) x
         where x->>'name' is not null group by 1, 2
       ),
       platforms as (
         select (x->>'id')::integer as id, x->>'name' as name, count(*)::integer as count
         from releases, jsonb_array_elements(coalesce(payload->'platforms','[]')) x
         where x->>'name' is not null group by 1, 2
       )
       select (select jsonb_agg(t order by t.year) from timeline t) as timeline,
         (select jsonb_agg(x order by x.count desc, x.name) from genres x) as genres,
         (select jsonb_agg(x order by x.count desc, x.name) from platforms x) as platforms,
         (select count(*)::integer from releases) as counted`,
        [companyId],
      );
      const row = rows[0];
      return {
        timeline: row?.timeline ?? [],
        genres: row?.genres ?? [],
        platforms: row?.platforms ?? [],
        counted: row?.counted ?? 0,
      };
    },
  );
}

/** The company's upcoming games, recent trailers and the games its events list. */
export function companySections(companyId: number) {
  return cached(
    `local-company-sections:v1:${companyId}`,
    30 * 60_000,
    async () => {
      const now = today();
      const [upcoming, trailers, engaged] = await Promise.all([
        documents(
          `select g.payload from catalog.games g
         where g.company_ids @> array[$1::integer] and g.first_release_date > $2 and ${SHELF}
         order by g.first_release_date asc, g.id limit 8`,
          [companyId, now],
        ),
        documents(
          `select g.payload from catalog.games g
         where g.company_ids @> array[$1::integer] and g.first_release_date <= $2 and ${SHELF}
           and jsonb_array_length(coalesce(g.payload->'videos','[]')) > 0
         order by g.first_release_date desc, g.id limit 4`,
          [companyId, now],
        ),
        catalogPool()
          .query<{ id: number }>(
            `select g.id from catalog.games g left join catalog.community_signals s on s.game_id = g.id
           where g.company_ids @> array[$1::integer] and g.deleted_at is null and g.cover_image_id is not null
           order by coalesce(s.popularity_score,0) desc, g.catalog_relevance_tier desc, g.id limit 50`,
            [companyId],
          )
          .then((result) => result.rows.map((row) => Number(row.id))),
      ]);
      return { upcoming, trailers, engaged };
    },
  );
}

export type CompanySearchRow = {
  id: number;
  name: string;
  slug: string;
  logo_image_id: string | null;
  status: string | null;
  start_date: number | null;
  published_count: number;
  developed_count: number;
};

/**
 * Where every company name search starts: `term`, the query folded as
 * `search_text` is, for the exact and trigram matches, and `literal`, the
 * same term as a `like` pattern in which a typed `%`, `_` or backslash means
 * itself, for the contains and prefix matches.
 */
const COMPANY_TERM = `with q as (select term, ${likeLiteral("term")} as literal
  from (select catalog.fold($1::text) as term) folded)`;

/** Company search: exact, then prefix, then fuzzy, filtered and sorted in SQL. */
/**
 * How many companies the companies search tab would list for any role and
 * status, counted only up to `cap`: the tab says "1000+" past it, so an empty
 * query never counts the whole catalogue. The filters are searchCompanyRows'
 * own, so the count agrees with what the tab then shows.
 */
export async function countCompanyRows(query: string, cap: number) {
  const { rows } = await catalogPool().query<{ total: number }>(
    `${COMPANY_TERM}
     select count(*)::int as total from (
       select 1 from catalog.companies c cross join q
       where c.deleted_at is null
         and (cardinality(c.published) > 0 or cardinality(c.developed) > 0)
         and (q.term = '' or c.search_text like '%' || q.literal || '%' or c.search_text % q.term)
       limit $2
     ) capped`,
    [query, cap],
  );
  return rows[0]?.total ?? 0;
}

export async function searchCompanyRows(options: {
  query: string;
  role: "any" | "publisher" | "developer";
  status: "any" | "active";
  sort: "relevance" | "name" | "oldest" | "newest" | "catalog";
  page: number;
  pageSize: number;
}) {
  const term = options.query;
  const role =
    options.role === "publisher"
      ? "cardinality(c.published) > 0"
      : options.role === "developer"
        ? "cardinality(c.developed) > 0"
        : "(cardinality(c.published) > 0 or cardinality(c.developed) > 0)";
  const sort = {
    relevance: "rank, catalog desc, c.name",
    name: "c.name",
    oldest: "c.start_date asc nulls last, c.name",
    newest: "c.start_date desc nulls last, c.name",
    catalog: "catalog desc, c.name",
  }[options.sort];
  const { rows } = await catalogPool().query<
    CompanySearchRow & { total: string }
  >(
    `${COMPANY_TERM}
     select c.id, c.name, c.slug, c.logo_image_id, c.status, c.start_date,
       cardinality(c.published) as published_count, cardinality(c.developed) as developed_count,
       count(*) over () as total,
       case when q.term = '' then 3 when c.search_text = q.term then 0
            when c.search_text like q.literal || '%' then 1 else 2 end as rank,
       cardinality(c.published) + cardinality(c.developed) as catalog
     from catalog.companies c cross join q
     where c.deleted_at is null and ${role}
       and ($2::boolean is false or lower(c.status) = 'active')
       and (q.term = '' or c.search_text like '%' || q.literal || '%' or c.search_text % q.term)
     order by ${sort}, c.id
     limit $3 offset $4`,
    [
      term,
      options.status === "active",
      options.pageSize,
      (Math.max(1, options.page) - 1) * options.pageSize,
    ],
  );
  return {
    rows: rows.map((row) => ({
      ...row,
      id: Number(row.id),
      start_date: row.start_date === null ? null : Number(row.start_date),
    })),
    total: Number(rows[0]?.total ?? 0),
  };
}

/** Companies by id, for the filter chips a shared link names. */
export async function companiesByIds(ids: number[]) {
  const { rows } = await catalogPool().query<{ id: number; name: string }>(
    "select id, name from catalog.companies where id = any($1::bigint[]) order by name",
    [ids],
  );
  return rows.map((row) => ({ id: Number(row.id), name: row.name }));
}

/** Companies whose name contains the query, exact and prefix matches first. */
export async function companiesNamed(query: string, limit: number) {
  const { rows } = await catalogPool().query<{ id: number; name: string }>(
    `${COMPANY_TERM}
     select c.id, c.name from catalog.companies c cross join q
     where c.deleted_at is null and cardinality(c.published) > 0
       and c.search_text like '%' || q.literal || '%'
     order by case when c.search_text = q.term then 0 when c.search_text like q.literal || '%' then 1 else 2 end,
       cardinality(c.published) + cardinality(c.developed) desc, c.name, c.id
     limit $2`,
    [query, limit],
  );
  return rows.map((row) => ({ id: Number(row.id), name: row.name }));
}

/** Series: main games of a collection or franchise, and their editions. */
export async function seriesMembers(
  list: { id: number; kind: "collection" | "franchise" }[],
) {
  const collections = list
    .filter((one) => one.kind === "collection")
    .map((one) => one.id);
  const franchises = list
    .filter((one) => one.kind === "franchise")
    .map((one) => one.id);
  const members = await documents(
    `select payload from catalog.games
     where deleted_at is null and coalesce(category,0) = 0
       and (collection_ids && $1::integer[] or franchise_ids && $2::integer[])
     order by first_release_date nulls last, id`,
    [collections, franchises],
  );
  return members;
}

export function editionsOfMany(parentIds: number[]) {
  if (!parentIds.length) return Promise.resolve([]);
  return documents(
    `select payload from catalog.games where version_parent_id = any($1::bigint[]) and deleted_at is null`,
    [parentIds],
  );
}

/** Names of games by id, for variant labels (remakes, ports, editions). */
export async function namesOf(ids: number[]) {
  if (!ids.length) return new Map<number, string>();
  const { rows } = await catalogPool().query<{ id: string; name: string }>(
    "select id, name from catalog.games where id = any($1::bigint[])",
    [ids],
  );
  return new Map(rows.map((row) => [Number(row.id), row.name]));
}

/** The publishers the catalogue filter offers before anybody types. */
export function topPublishers(limit: number) {
  return cached(`local-publishers:v1:${limit}`, 6 * 60 * 60_000, async () => {
    const { rows } = await catalogPool().query<{ id: string; name: string }>(
      `select id, name from catalog.companies
       where deleted_at is null and cardinality(published) > 0
       order by cardinality(published) desc, name, id limit $1`,
      [limit],
    );
    return rows
      .map((row) => ({ id: Number(row.id), name: row.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
}
