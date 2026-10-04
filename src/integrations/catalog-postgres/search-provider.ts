import type { Pool } from "pg";
import type { CatalogDocument } from "../igdb/catalog-document";
import type { CatalogSearchFilters } from "../igdb/igdb";
export interface SearchProvider {
  search(query: string, limit?: number): Promise<CatalogDocument[]>;
  browse(
    filters: CatalogSearchFilters,
  ): Promise<{ rows: CatalogDocument[]; total: number }>;
}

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
    });
    return result.rows;
  }
  async browse(filters: CatalogSearchFilters) {
    return this.run(filters.query, {
      limit: 24,
      offset: (Math.max(1, Math.min(100, filters.page)) - 1) * 24,
      filters,
    });
  }
  private async run(
    query: string,
    options: { limit: number; offset: number; filters?: CatalogSearchFilters },
  ) {
    const term = query.trim().replace(/\s+/g, " ").slice(0, 80);
    const values: unknown[] = [term, term.replace(/[\\%_]/g, "\\$&")];
    const parameter = (value: unknown) => {
      values.push(value);
      return `$${values.length}`;
    };
    const clauses = ["g.cover_image_id is not null"];
    const f = options.filters;
    if (f) {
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
          `exists(select 1 from jsonb_array_elements(coalesce(g.payload->'involved_companies','[]')) c where (c->'company'->>'id')::integer=any(${parameter(f.publishers)}::integer[]) and c->>'${f.publisherRole}'='true')`,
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
      if (f.ratedOnly || f.sort === "popular") clauses.push("g.popularity>0");
      if (f.anticipatedOnly || f.sort === "hype")
        clauses.push("coalesce((g.payload->>'hypes')::integer,0)>0");
      if (f.ratingMin !== null)
        clauses.push(`g.total_rating>=${parameter(f.ratingMin)}`);
      if (f.ratingCountMin !== null)
        clauses.push(`g.popularity>=${parameter(f.ratingCountMin)}`);
      else if (f.sort === "rating") clauses.push("g.popularity>=10");
    }
    const hasQuery = String(values[0]).length >= 2;
    if (hasQuery)
      clauses.push(
        "(g.search_vector @@ websearch_to_tsquery('simple',q.term) or g.search_text % q.term or q.term <% g.search_text or g.search_text like '%'||q.pattern||'%')",
      );
    const tier = hasQuery
      ? "case when catalog.fold(g.name)=q.term or exists(select 1 from unnest(g.aliases) a where catalog.fold(a)=q.term) then 0 when catalog.fold(g.name) like q.pattern||'%' then 1 when g.search_vector @@ websearch_to_tsquery('simple',q.term) then 2 else 3 end"
      : "0";
    const score = hasQuery
      ? "ts_rank_cd(g.search_vector,websearch_to_tsquery('simple',q.term))+greatest(similarity(g.search_text,q.term),word_similarity(q.term,g.search_text))"
      : "0";
    const sorts = {
      popular: "popularity desc",
      rating: "total_rating desc nulls last,popularity desc",
      newest: "first_release_date desc nulls last",
      oldest: "first_release_date asc nulls last",
      hype: "hype desc",
      name: "name asc",
    };
    const sort = sorts[f?.sort ?? "popular"];
    const limit = parameter(options.limit);
    const offset = parameter(options.offset);
    const sql = `with q as (select catalog.fold($1::text) as term,catalog.fold($2::text) as pattern), matched as materialized (
      select g.id,g.name,g.popularity,g.total_rating,g.first_release_date,coalesce((g.payload->>'hypes')::integer,0) as hype,${tier} as tier,${score} as score from catalog.games g cross join q where ${clauses.join(" and ")}
    ), page as (select id,row_number() over(order by tier,score desc,${sort},id) as position from matched order by tier,score desc,${sort},id limit ${limit} offset ${offset})
    select (select coalesce(jsonb_agg(g.payload order by p.position),'[]'::jsonb) from page p join catalog.games g on g.id=p.id) as rows,(select count(*) from matched) as total`;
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
