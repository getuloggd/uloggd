import type { Pool } from "pg";
import type { CatalogDocument } from "../igdb/catalog-document";
import type { CatalogSearchFilters } from "../igdb/igdb";
import {
  CATALOG_MAX_PAGE,
  CATALOG_PAGE_SIZE,
  type CatalogSort,
} from "@/features/catalog/catalog-policy";

export type SearchDiagnostic = {
  id: number;
  finalScore: number;
  textScore: number;
  match: string;
};

export interface SearchProvider {
  search(query: string, limit?: number): Promise<CatalogDocument[]>;
  browse(
    filters: CatalogSearchFilters,
  ): Promise<{ rows: CatalogDocument[]; total: number }>;
}

/** Weight of the catalogue relevance score against the text score. */
export const CATALOG_WEIGHT = 0.9;

/**
 * Catalogue search over PostgreSQL (docs/architecture/catalog-and-community.md).
 *
 * One continuous score, not a ladder of text levels:
 *
 *   final = text (0..100) + 0.9 x catalogue relevance (0..100)
 *           + uloggd popularity (bounded, 0..10)
 *
 * text: exact canonical 100, exact alias 85, canonical prefix 55 + 30 x
 * coverage, the words of the canonical name 70 x word similarity, alias
 * prefix 45 + 20 x coverage, alias words 45 x word similarity. A typo
 * counts steeply, 120 x (similarity - 0.5) on the name and 100 x on an
 * alias, so a close misspelling of a known game matters and a passing
 * resemblance does not. An exact name keeps the largest bonus but is not
 * absolute: a mod called "Mario" no longer outranks the series, and "witchr"
 * finds The Witcher before an obscure WitchRider. uloggd's signal helps but
 * is never needed, since most games have none yet.
 *
 * Visibility widens progressively: normal and established games with a
 * cover first; obscure ones only when those do not fill the page; noise only
 * on an exact name or alias. Every candidate comes from an index, bounded by
 * catalogue relevance, so a common word never ranks the whole table.
 */
export class PostgresSearchProvider implements SearchProvider {
  constructor(
    readonly pool: Pool,
    readonly observe?: (sql: string, values: unknown[]) => Promise<void>,
  ) {}

  /**
   * The ranking behind a search, for private diagnostics only: ids in order
   * with their final score, text score and how the text matched.
   */
  async explain(query: string, limit = 10) {
    const result = await this.run(query, {
      limit: Math.max(1, Math.min(24, limit)),
      offset: 0,
      count: false,
      diagnose: true,
    });
    return result.diagnostics;
  }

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
    const { rows, total } = await this.run(filters.query, {
      limit: 24,
      offset: (Math.max(1, Math.min(100, filters.page)) - 1) * 24,
      filters,
      count: true,
    });
    return { rows, total };
  }

  private async run(
    query: string,
    options: {
      limit: number;
      offset: number;
      filters?: CatalogSearchFilters;
      count: boolean;
      diagnose?: boolean;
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
      // Browsing without a query shows normal and established games; obscure
      // ones stay findable by name.
      if (!hasQuery) clauses.push("g.catalog_relevance_tier>=2");
    }
    const sorts: Record<CatalogSort, string> = {
      popular:
        "coalesce(s.popularity_score,0) desc,g.catalog_relevance_score desc,g.first_release_date desc nulls last",
      rating:
        "s.weighted_rating desc nulls last,coalesce(s.rating_count,0) desc",
      newest: "g.first_release_date desc nulls last",
      oldest: "g.first_release_date asc nulls last",
      hype: "coalesce(s.wishlist_count,0) desc,coalesce(s.trending_score,0) desc,g.first_release_date asc",
      name: "g.name asc",
    };
    // With a query the score decides; an explicit sort orders first and the
    // score breaks its ties.
    const order = hasQuery
      ? `${f && f.sort !== "popular" ? `${sorts[f.sort]},` : ""}r.final desc`
      : sorts[f?.sort ?? "popular"];
    const limit = parameter(options.limit);
    const offset = parameter(options.offset);
    // Pages past the last reachable one are never asked for, so nothing is
    // counted past them either.
    const countCap = CATALOG_MAX_PAGE * CATALOG_PAGE_SIZE;
    const base = `from catalog.games g cross join q
      left join catalog.community_signals s on s.game_id=g.id
      where ${clauses.join(" and ")}`;
    // The words, folded, every one required, the last as a prefix so a
    // half-typed word still matches ("zelda bre").
    const head = `with q as (select catalog.fold($1::text) as term,catalog.fold($2::text) as pattern,
      (select to_tsquery('simple',string_agg(quote_literal(w)||case when i=n then ':*' else '' end,' & ' order by i))
         from (select w,i,count(*) over () as n
           from regexp_split_to_table(catalog.fold($1::text),'[^[:alnum:]]+') with ordinality as t(w,i)
           where w<>'') split) as words)`;
    let sql: string;
    if (!hasQuery) {
      // Browsing: the order is the sort's, read straight off the filtered
      // rows; the count stops at the last reachable page.
      sql = `${head},
      page as (
        select g.id,row_number() over () as position from (
          select g.id ${base} order by ${order},g.id limit ${limit} offset ${offset}
        ) g
      )
      select (select coalesce(jsonb_agg(g.payload order by p.position),'[]'::jsonb)
          from page p join catalog.games g on g.id=p.id) as rows,
        ${options.count ? `(select count(*) from (select 1 ${base} limit ${countCap}) c)` : "0"} as total,
        null as diagnostics`;
    } else {
      const bound = parameter(options.offset + options.limit + 150);
      const need = parameter(options.offset + options.limit);
      const surface =
        "g.catalog_relevance_tier>=2 and g.cover_image_id is not null";
      sql = `${head},
      exact as (
        (select g.id ${base} and catalog.fold(g.name)=q.term limit ${bound})
        union
        (select g.id ${base} and g.aliases_folded @> array[q.term] limit ${bound})
      ),
      prefix as (
        select g.id ${base} and ${surface}
          and catalog.fold(g.name) ~>=~ (select term from q)
          and catalog.fold(g.name) ~<~ ((select term from q)||chr(1114111))
          and catalog.fold(g.name) like q.pattern||'%'
        order by g.catalog_relevance_score desc limit ${bound}
      ),
      words as (
        select g.id ${base} and ${surface}
          and g.search_vector @@ q.words
        order by g.catalog_relevance_score desc limit ${bound}
      ),
      -- Obscure games, only while the visible catalogue has not filled the
      -- page; noise never comes in by a partial match.
      obscure as (
        select g.id ${base} and g.catalog_relevance_tier=1 and g.cover_image_id is not null
          and (select count(*) from prefix)+(select count(*) from words) < ${need}
          and ((catalog.fold(g.name) ~>=~ (select term from q)
              and catalog.fold(g.name) ~<~ ((select term from q)||chr(1114111))
              and catalog.fold(g.name) like q.pattern||'%')
            or g.search_vector @@ q.words
            or q.term <% g.search_text)
        order by g.catalog_relevance_score desc limit ${bound}
      ),
      played as (
        select g.id ${base} and ${surface} and s.popularity_score>0
          and (g.search_vector @@ q.words or g.search_text like '%'||q.pattern||'%')
        order by s.popularity_score desc limit ${bound}
      ),
      fuzzy as (
        select g.id ${base} and ${surface}
          and (select count(*) from words) < ${need}
          and q.term <% g.search_text
        order by g.catalog_relevance_score desc limit ${bound}
      ),
      scored as materialized (
        select g.id,g.catalog_relevance_tier as tier,g.cover_image_id is not null as cover,
          catalog.fold(g.name)=q.term as exact_name,
          g.aliases_folded @> array[q.term] as exact_alias,
          catalog.fold(g.name) like q.pattern||'%' as name_prefix,
          (select max(length(q.term)::real/greatest(length(a),1)) from unnest(g.aliases_folded) a
            where a like q.pattern||'%') as alias_prefix,
          to_tsvector('simple',catalog.fold(g.name)) @@ q.words as name_words,
          g.search_vector @@ q.words as alias_words,
          word_similarity(q.term,catalog.fold(g.name)) as name_similarity,
          word_similarity(q.term,g.search_text) as alias_similarity,
          length(q.term)::real/greatest(length(catalog.fold(g.name)),1) as coverage,
          g.catalog_relevance_score as catalog,
          10*coalesce(s.popularity_score,0)::real/(coalesce(s.popularity_score,0)+1500) as uloggd
        from (select id from exact union select id from prefix union select id from words
          union select id from obscure union select id from played union select id from fuzzy) c
        join catalog.games g on g.id=c.id cross join q
        left join catalog.community_signals s on s.game_id=g.id
      ),
      texted as (
        select *,least(100,greatest(
            case when exact_name then 100 else 0 end,
            case when exact_alias then 85 else 0 end,
            case when name_prefix then 55+30*coverage else 0 end,
            case when name_words then 70*name_similarity else 0 end,
            case when name_similarity>=0.6 then 120*(name_similarity-0.5) else 0 end,
            case when alias_prefix is not null then 45+20*alias_prefix else 0 end,
            case when alias_words then 45*alias_similarity else 0 end,
            case when alias_similarity>=0.6 then 100*(alias_similarity-0.5) else 0 end
          )) as text,
          case when exact_name then 'exact canonical' when exact_alias then 'exact alias'
            when name_prefix then 'canonical prefix' when alias_prefix is not null then 'alias prefix'
            when name_words then 'canonical words' when alias_words then 'alias words'
            else 'fuzzy' end as match
        from scored
      ),
      visible as (
        select t.*,t.text+${CATALOG_WEIGHT}*t.catalog+t.uloggd as final from texted t
        where t.exact_name or t.exact_alias or (t.tier>=2 and t.cover)
          or (t.tier=1 and t.cover and (select count(*) from texted v
            where v.tier>=2 and v.cover and not v.exact_name and not v.exact_alias) < ${need})
      ),
      ranked as (
        select r.id,r.final,r.text,r.match,row_number() over(order by ${order},r.id) as position
        from visible r join catalog.games g on g.id=r.id
        left join catalog.community_signals s on s.game_id=r.id
      )
      select (select coalesce(jsonb_agg(g.payload order by r.position),'[]'::jsonb)
          from (select * from ranked order by position limit ${limit} offset ${offset}) r
          join catalog.games g on g.id=r.id) as rows,
        ${
          options.count
            ? `greatest((select count(*) from ranked),(select count(*) from (select 1 ${base}
                and (catalog.fold(g.name) like q.pattern||'%' or g.search_vector @@ q.words
                  or g.aliases_folded @> array[q.term])
                and (${surface} or catalog.fold(g.name)=q.term or g.aliases_folded @> array[q.term])
                limit ${countCap}) c))`
            : "0"
        } as total,
        ${
          options.diagnose
            ? `(select jsonb_agg(jsonb_build_object('id',r.id,'finalScore',r.final,'textScore',r.text,'match',r.match)
                order by r.position) from (select * from ranked order by position limit ${limit} offset ${offset}) r)`
            : "null"
        } as diagnostics`;
    }
    const {
      rows: [result],
    } = await this.pool.query<{
      rows: CatalogDocument[];
      total: string;
      diagnostics: SearchDiagnostic[] | null;
    }>(sql, values);
    await this.observe?.(sql, values);
    return {
      rows: result.rows,
      total: Number(result.total),
      diagnostics: (result.diagnostics ?? []).map((row) => ({
        ...row,
        id: Number(row.id),
      })),
    };
  }
}
