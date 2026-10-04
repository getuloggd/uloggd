import type { Pool } from "pg";
import type { CatalogDocument } from "../igdb/catalog-document";
import type { CatalogSearchFilters } from "../igdb/igdb";
import type { CatalogSort } from "@/features/catalog/catalog-policy";

export interface SearchProvider {
  search(query: string, limit?: number): Promise<CatalogDocument[]>;
  browse(
    filters: CatalogSearchFilters,
  ): Promise<{ rows: CatalogDocument[]; total: number }>;
}

/**
 * Catalogue search over PostgreSQL: full text, trigrams and folded prefixes.
 *
 * The text decides first, always (docs/architecture/catalog-and-community.md):
 *
 *   0 exact canonical name      3 alias prefix
 *   1 exact alias               4 every word, full text
 *   2 canonical prefix          5 typo or partial (trigram)
 *
 * Inside one text level, the catalogue relevance tier, then uloggd's own
 * popularity, then how close the text is and how short the name. No IGDB
 * popularity or rating takes part, so a popular game never outranks an exact
 * match. Tier 0 ("noise") is shown only on an exact name or alias match: an
 * obscure title stays findable by its name without crowding common words.
 */
export class PostgresSearchProvider implements SearchProvider {
  constructor(
    readonly pool: Pool,
    readonly observe?: (sql: string, values: unknown[]) => Promise<void>,
  ) {}

  async search(query: string, limit = 12) {
    if (query.trim().length < 2) return [];
    const result = await this.run(query, {
      limit: Math.max(1, Math.min(24, limit)),
      offset: 0,
      count: false,
    });
    return result.rows;
  }

  async browse(filters: CatalogSearchFilters) {
    return this.run(filters.query, {
      limit: 24,
      offset: (Math.max(1, Math.min(100, filters.page)) - 1) * 24,
      filters,
      count: true,
    });
  }

  private async run(
    query: string,
    options: {
      limit: number;
      offset: number;
      filters?: CatalogSearchFilters;
      count: boolean;
    },
  ) {
    const term = query.trim().replace(/\s+/g, " ").slice(0, 80);
    const values: unknown[] = [term, term.replace(/[\\%_]/g, "\\$&")];
    const parameter = (value: unknown) => {
      values.push(value);
      return `$${values.length}`;
    };
    const hasQuery = term.length >= 2;
    const clauses = ["g.deleted_at is null"];
    const f = options.filters;
    if (f) {
      clauses.push("g.cover_image_id is not null");
      for (const [column, ids] of [
        ["genre_ids", f.genres],
        ["platform_ids", f.platforms],
        ["theme_ids", f.themes],
        ["mode_ids", f.modes],
        ["perspective_ids", f.perspectives],
        ["company_ids", f.publishers],
      ] as const) {
        const safe = [...new Set(ids)]
          .filter((id) => Number.isSafeInteger(id) && id > 0)
          .slice(0, 24);
        if (safe.length)
          clauses.push(`g.${column} && ${parameter(safe)}::integer[]`);
      }
      clauses.push(
        `coalesce(g.category,0)=any(${parameter(f.types.length ? f.types : [0, 8, 9])}::integer[])`,
      );
      if (f.engines.length)
        clauses.push(
          `exists(select 1 from jsonb_array_elements(coalesce(g.payload->'game_engines','[]')) e where e->>'name'=any(${parameter(f.engines)}::text[]))`,
        );
      if (f.publishers.length && f.publisherRole !== "any")
        clauses.push(
          `exists(select 1 from jsonb_array_elements(coalesce(g.payload->'involved_companies','[]')) c where (c->'company'->>'id')::integer=any(${parameter(f.publishers)}::integer[]) and c->>'${f.publisherRole === "publisher" ? "publisher" : "developer"}'='true')`,
        );
      const today = Math.floor(Date.now() / 86400000) * 86400;
      if (f.releaseStatus === "released")
        clauses.push(`g.first_release_date<=${parameter(today)}`);
      if (f.releaseStatus === "upcoming")
        clauses.push(`g.first_release_date>${parameter(today)}`);
      if (f.yearFrom)
        clauses.push(
          `g.first_release_date>=${parameter(Date.UTC(f.yearFrom, 0, 1) / 1000)}`,
        );
      if (f.yearTo)
        clauses.push(
          `g.first_release_date<${parameter(Date.UTC(f.yearTo + 1, 0, 1) / 1000)}`,
        );
      // Community filters read uloggd's own signals.
      if (f.ratedOnly) clauses.push("coalesce(s.rating_count,0)>0");
      if (f.anticipatedOnly || f.sort === "hype")
        clauses.push(
          `g.first_release_date>${parameter(today)} and (coalesce(s.wishlist_count,0)>0 or g.catalog_relevance_tier=3)`,
        );
      if (f.ratingMin !== null)
        clauses.push(`s.weighted_rating>=${parameter(f.ratingMin)}`);
      if (f.ratingCountMin !== null)
        clauses.push(
          `coalesce(s.rating_count,0)>=${parameter(f.ratingCountMin)}`,
        );
      else if (f.sort === "rating")
        clauses.push("coalesce(s.rating_count,0)>=3");
      // Browsing without a query never shows noise.
      if (!hasQuery) clauses.push("g.catalog_relevance_tier>=1");
    }
    const rank = hasQuery
      ? `case when catalog.fold(g.name)=q.term then 0
          when g.aliases_folded @> array[q.term] then 1
          when catalog.fold(g.name) like q.pattern||'%' then 2
          when exists(select 1 from unnest(g.aliases_folded) a where a like q.pattern||'%') then 3
          when g.search_vector @@ websearch_to_tsquery('simple',q.term) then 4
          else 5 end`
      : "0";
    if (hasQuery) {
      clauses.push(
        "(g.search_vector @@ websearch_to_tsquery('simple',q.term) or g.search_text % q.term or q.term <% g.search_text or g.search_text like '%'||q.pattern||'%' or g.aliases_folded @> array[q.term])",
      );
    }
    const score = hasQuery
      ? "greatest(similarity(g.search_text,q.term),word_similarity(q.term,g.search_text))"
      : "0";
    const sorts: Record<CatalogSort, string> = {
      popular:
        "coalesce(s.popularity_score,0) desc,g.catalog_relevance_tier desc,g.first_release_date desc nulls last",
      rating:
        "s.weighted_rating desc nulls last,coalesce(s.rating_count,0) desc",
      newest: "g.first_release_date desc nulls last",
      oldest: "g.first_release_date asc nulls last",
      hype: "coalesce(s.wishlist_count,0) desc,coalesce(s.trending_score,0) desc,g.first_release_date asc",
      name: "g.name asc",
    };
    // With a query the text decides, then tier and uloggd popularity; an
    // explicit sort only orders inside the same text level.
    const order = hasQuery
      ? `m.text_rank,${f && f.sort !== "popular" ? `${sorts[f.sort]},` : ""}g.catalog_relevance_tier desc,coalesce(s.popularity_score,0) desc,m.text_score desc,length(g.name)`
      : sorts[f?.sort ?? "popular"];
    const limit = parameter(options.limit);
    const offset = parameter(options.offset);
    const visible = hasQuery
      ? "(g.catalog_relevance_tier>=1 or m.text_rank<=1)"
      : "true";
    const sql = `with q as (select catalog.fold($1::text) as term,catalog.fold($2::text) as pattern),
    matched as materialized (
      select g.id,${rank} as text_rank,${score} as text_score from catalog.games g
      cross join q left join catalog.community_signals s on s.game_id=g.id
      where ${clauses.join(" and ")}
    ),
    ranked as (
      select m.id,row_number() over(order by ${order},g.id) as position
      from matched m join catalog.games g on g.id=m.id
      left join catalog.community_signals s on s.game_id=m.id
      where ${visible}
    )
    select (select coalesce(jsonb_agg(g.payload order by r.position),'[]'::jsonb)
        from (select * from ranked order by position limit ${limit} offset ${offset}) r
        join catalog.games g on g.id=r.id) as rows,
      ${options.count ? "(select count(*) from ranked)" : "0"} as total`;
    const {
      rows: [result],
    } = await this.pool.query<{ rows: CatalogDocument[]; total: string }>(
      sql,
      values,
    );
    await this.observe?.(sql, values);
    return { rows: result.rows, total: Number(result.total) };
  }
}
