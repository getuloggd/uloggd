import type { Pool } from "pg";
import type { CatalogDocument } from "../igdb/catalog-document";
import type { CatalogSearchFilters } from "../igdb/igdb";
import {
  CATALOG_MAX_PAGE,
  CATALOG_PAGE_SIZE,
  type CatalogSort,
} from "@/features/catalog/catalog-policy";

/**
 * Why one result ranked where it did, for private diagnostics only (never
 * part of an API response). Every component of the score, so a wrong order
 * can be read off the table instead of guessed at.
 */
export type SearchDiagnostic = {
  id: number;
  finalScore: number;
  textScore: number;
  match: string;
  /** The exact class's score (130 canonical down to 106 sequence alias). */
  exactScore: number | null;
  /** The best partial signal before word coverage and numbers. */
  partialScore: number;
  /** Name prefix coverage, when the folded name starts with the query. */
  namePrefix: number | null;
  /** Compact prefix coverage ("megaman" for "Mega Man X5"). */
  compactPrefix: number | null;
  nameWords: boolean;
  nameSimilarity: number;
  /** Share of the typed words in the title, a misspelt long word included. */
  tokenCoverage: number;
  /** Share of the typed words in the title exactly as typed, joined or not. */
  literalCoverage: number;
  /** Trigram match of the longest typed word, for a typo among several. */
  leadSimilarity: number;
  aliasPrefix: number | null;
  aliasWords: boolean;
  aliasSimilarity: number;
  /** match, missing or conflict against the typed sequence numbers. */
  sequence: "match" | "missing" | "conflict" | null;
  sequenceScore: number;
  closeness: number;
  catalog: number;
  catalogContribution: number;
  uloggd: number;
};

export interface SearchProvider {
  search(query: string, limit?: number): Promise<CatalogDocument[]>;
  browse(
    filters: CatalogSearchFilters,
  ): Promise<{ rows: CatalogDocument[]; total: number }>;
}

/**
 * What separates words in a title, for the search keys: the same explicit set
 * as catalog.compact_folded (db/catalog/0005), never [^[:alnum:]], which under
 * the C locale treats every Chinese or Japanese letter as a separator.
 */
const SEPARATORS = "[[:space:][:punct:]¡-¿‐-⁞、-〿・！-／：-＠［-｀｛-･]+";

/** The typed words checked one by one against each title (the first six). */
const WORD_SLOTS = [1, 2, 3, 4, 5, 6];
/** A typed word in the title, cheapest test first (see the scored CTE). */
const hit = (i: number) =>
  `(case when strpos(k.spaced,' '||q.tokens[${i}])>0 then true
    when strpos(k.sequence_spaced,q.sequence_word[${i}])>0 then true
    when strpos(k.compact,q.tokens[${i}])>0 and k.folded ~ q.word_spread[${i}] then true
    when strpos(k.sequence_key,q.sequence_keys[${i}])>0 and k.sequence_text ~ q.sequence_spread[${i}] then true
    else false end)`;
/** A long word misspelt but close to one in the title ("witchr"). */
const near = (i: number) =>
  `length(q.tokens[${i}])>=4 and q.tokens[${i}] ~ '^[[:alpha:]]+$' and word_similarity(q.tokens[${i}],k.folded)>=0.6`;

/** How each sort orders the catalogue. */
const SORTS: Record<CatalogSort, string> = {
  popular:
    "coalesce(s.popularity_score,0) desc,g.catalog_relevance_score desc,g.first_release_date desc nulls last",
  rating: "s.weighted_rating desc nulls last,coalesce(s.rating_count,0) desc",
  newest: "g.first_release_date desc nulls last",
  oldest: "g.first_release_date asc nulls last",
  hype: "coalesce(s.wishlist_count,0) desc,coalesce(s.trending_score,0) desc,g.first_release_date asc",
  name: "g.name asc",
};

/**
 * The product's filters as SQL, against `g` (catalog.games) and `s`
 * (community_signals): the clauses a filtered catalogue page adds to its
 * text match. Shared by this provider's own search and by pages built from
 * another engine's candidates (`browseCandidates`), so a filter means the
 * same thing whoever found the games.
 */
function filterClauses(
  f: CatalogSearchFilters,
  parameter: (value: unknown) => string,
  hasQuery: boolean,
) {
  const clauses: string[] = [];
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
  // A type chosen in the filters always applies. Without one, browsing
  // shows main games, remakes and remasters; a typed name shows what the
  // search found, as the search box does. The default was invisible (no type
  // shows as selected) and hid the very game typed when the catalogue files
  // it as a port or an expansion: "persona 4 golden" lost Persona 4 Golden.
  if (f.types.length || !hasQuery)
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
    clauses.push(`coalesce(s.rating_count,0)>=${parameter(f.ratingCountMin)}`);
  else if (f.sort === "rating") clauses.push("coalesce(s.rating_count,0)>=3");
  // Browsing without a query shows normal and established games; obscure
  // ones stay findable by name.
  if (!hasQuery) clauses.push("g.catalog_relevance_tier>=2");

  return clauses;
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

  /**
   * How many games a query reaches, for a count beside a tab: the same
   * visible matches a search draws from (name prefix, words, an exact name,
   * alias or compact form), stopping at `cap` rather than counting the
   * catalogue. With no query, the visible catalogue.
   */
  async count(query: string, cap = 1000) {
    const term = query.trim().replace(/\s+/g, " ").slice(0, 80);
    const surface =
      "g.catalog_relevance_tier>=2 and g.cover_image_id is not null";
    const { rows } = await this.pool.query<{ total: string }>(
      term.length < 2
        ? `select count(*) as total from (select 1 from catalog.games g
             where g.deleted_at is null and ${surface} limit $1) c`
        : `with q as (select catalog.fold($2::text) as term,catalog.fold($3::text) as pattern,
             catalog.compact($2::text) as compact,
             (select to_tsquery('simple',string_agg(quote_literal(w)||case when i=n then ':*' else '' end,' & ' order by i))
                from (select w,i,count(*) over () as n
                  from regexp_split_to_table(catalog.fold($2::text),'[^[:alnum:]]+') with ordinality as t(w,i)
                  where w<>'') split) as words)
           select count(*) as total from (select 1 from catalog.games g cross join q
             where g.deleted_at is null
               and (catalog.fold(g.name) like q.pattern||'%' or g.search_vector @@ q.words
                 or g.aliases_folded @> array[q.term] or catalog.compact(g.name)=q.compact)
               and (${surface} or catalog.fold(g.name)=q.term or g.aliases_folded @> array[q.term]
                 or catalog.compact(g.name)=q.compact)
             limit $1) c`,
      term.length < 2 ? [cap] : [cap, term, term.replace(/[\\%_]/g, "\\$&")],
    );
    return Number(rows[0]?.total ?? 0);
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

  /**
   * Full rows for games another engine found (Qirvox), in the order given,
   * without the deleted: the text search is not run again.
   */
  async hydrate(ids: number[]): Promise<CatalogDocument[]> {
    if (!ids.length) return [];
    const { rows } = await this.pool.query<{ payload: CatalogDocument }>(
      `select g.payload from unnest($1::bigint[]) with ordinality as c(id, position)
         join catalog.games g on g.id = c.id
       where g.deleted_at is null
       order by c.position`,
      [ids],
    );
    await this.observe?.("hydrate", [ids.length]);
    return rows.map((row) => row.payload);
  }

  /**
   * A catalogue page from candidates another engine ranked (Qirvox): this
   * provider's filters over those ids only, an explicit sort first, their
   * order (relevance) otherwise and as the tie-break. The total is the
   * candidates that pass the filters.
   */
  async browseCandidates(ids: number[], filters: CatalogSearchFilters) {
    if (!ids.length) return { rows: [] as CatalogDocument[], total: 0 };
    const values: unknown[] = [ids];
    const parameter = (value: unknown) => {
      values.push(value);
      return `$${values.length}`;
    };
    const clauses = [
      "g.deleted_at is null",
      ...filterClauses(filters, parameter, true),
    ];
    const order = `${filters.sort !== "popular" ? `${SORTS[filters.sort]},` : ""}c.position`;
    const limit = parameter(24);
    const offset = parameter(
      (Math.max(1, Math.min(100, filters.page)) - 1) * 24,
    );
    const {
      rows: [result],
    } = await this.pool.query<{ rows: CatalogDocument[]; total: string }>(
      `with c as (select id, position from unnest($1::bigint[]) with ordinality as c(id, position)),
       matched as (
         select g.id, row_number() over (order by ${order}, g.id) as rank
         from c join catalog.games g on g.id = c.id
         left join catalog.community_signals s on s.game_id = g.id
         where ${clauses.join(" and ")}
       )
       select (select coalesce(jsonb_agg(g.payload order by m.rank), '[]'::jsonb)
           from (select * from matched order by rank limit ${limit} offset ${offset}) m
           join catalog.games g on g.id = m.id) as rows,
         (select count(*) from matched) as total`,
      values,
    );
    return { rows: result.rows, total: Number(result.total) };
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
    if (f) clauses.push(...filterClauses(f, parameter, hasQuery));
    // With a query the score decides; an explicit sort orders first and the
    // score breaks its ties.
    const order = hasQuery
      ? `${f && f.sort !== "popular" ? `${SORTS[f.sort]},` : ""}r.final desc`
      : SORTS[f?.sort ?? "popular"];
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
      catalog.compact($1::text) as compact,catalog.sequence_key($1::text) as sequence,
      catalog.numbers($1::text) as numbers,
      (select coalesce(array_agg(w order by i),'{}') from regexp_split_to_table(catalog.fold($1::text),'${SEPARATORS}')
         with ordinality as t(w,i) where w<>'') as tokens,
      -- Each typed word's forms, built once here rather than per title: as a
      -- whole word with numerals as digits, its compact sequence key, and the
      -- patterns for a word spread over whole words ("megaman" over "mega
      -- man"), on the folded and numeral-as-digits forms.
      (select coalesce(array_agg(' '||catalog.sequence_text_folded(w)||' ' order by i),'{}')
         from regexp_split_to_table(catalog.fold($1::text),'${SEPARATORS}') with ordinality as t(w,i) where w<>'') as sequence_word,
      (select coalesce(array_agg(replace(catalog.sequence_text_folded(w),' ','') order by i),'{}')
         from regexp_split_to_table(catalog.fold($1::text),'${SEPARATORS}') with ordinality as t(w,i) where w<>'') as sequence_keys,
      (select coalesce(array_agg('(^|[^[:alnum:]])'||regexp_replace(w,'(.)','\\1[^[:alnum:]]*','g')||'(?![[:alnum:]])' order by i),'{}')
         from regexp_split_to_table(catalog.fold($1::text),'${SEPARATORS}') with ordinality as t(w,i) where w<>'') as word_spread,
      (select coalesce(array_agg('(^|[^[:alnum:]])'||regexp_replace(catalog.sequence_key(w),'(.)','\\1[^[:alnum:]]*','g')||'(?![[:alnum:]])' order by i),'{}')
         from regexp_split_to_table(catalog.fold($1::text),'${SEPARATORS}') with ordinality as t(w,i) where w<>'') as sequence_spread,
      (select w from regexp_split_to_table(catalog.fold($1::text),'${SEPARATORS}') as t(w)
         where w ~ '^[[:alpha:]]{4,}$' order by length(w) desc,w limit 1) as lead,
      (select to_tsquery('simple',string_agg(quote_literal(w)||case when i=n then ':*' else '' end,' & ' order by i))
         from (select w,i,count(*) over () as n
           from regexp_split_to_table(catalog.fold($1::text),'${SEPARATORS}') with ordinality as t(w,i)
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
      -- The same title typed joined, hyphenated or with arabic for roman
      -- numerals ("megamanx5", "darksouls3"), on the name or an alias.
      keyed as (
        (select g.id ${base} and q.compact<>'' and catalog.compact(g.name)=q.compact limit ${bound})
        union
        (select g.id ${base} and q.sequence<>'' and catalog.sequence_key(g.name)=q.sequence limit ${bound})
        union
        (select g.id ${base} and catalog.alias_keys(g.aliases_folded) && array[q.compact,q.sequence] limit ${bound})
      ),
      -- A prefix of the compact name: "megaman" reaches the Mega Man games.
      compact_prefix as (
        select g.id ${base} and ${surface} and length(q.compact)>=4
          and catalog.compact(g.name) ~>=~ (select compact from q)
          and catalog.compact(g.name) ~<~ ((select compact from q)||chr(1114111))
          and catalog.compact(g.name) like q.compact||'%'
        order by g.catalog_relevance_score desc limit ${bound}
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
      -- A typo in one word of several ("witchr 3"): the whole phrase is too
      -- far from any title for a trigram match, its longest word is not.
      lead as (
        select g.id ${base} and ${surface} and cardinality(q.tokens)>=2 and q.lead is not null
          and (select count(*) from words) < ${need}
          and q.lead <% g.search_text
        order by g.catalog_relevance_score desc limit ${bound}
      ),
      scored as materialized (
        select g.id,g.catalog_relevance_tier as tier,g.cover_image_id is not null as cover,
          k.folded=q.term as exact_name,
          g.aliases_folded @> array[q.term] as exact_alias,
          k.compact=q.compact as exact_compact,
          q.compact=any(k.alias_compacts) as exact_compact_alias,
          k.sequence_key=q.sequence as exact_sequence,
          -- An alias's numeral-as-digits form costs a split per alias, so it
          -- is only checked on what the alias key index already matched.
          case when g.id in (select id from keyed)
            then catalog.alias_keys(g.aliases_folded) && array[q.sequence] else false end as exact_sequence_alias,
          -- Only when the typed text covers the title's first two whole words
          -- ("megaman" for Mega Man X5), not when it ends inside a word
          -- ("witchr" is not a way of typing Witch Rise).
          case when length(q.compact)>=3 and k.compact like q.compact||'%'
              and q.compact like regexp_replace(k.folded,
                '^[^[:alnum:]]*([[:alnum:]]+)[^[:alnum:]]+([[:alnum:]]+).*$','\\1\\2')||'%'
            then length(q.compact)::real/greatest(length(k.compact),1) end as compact_prefix,
          w.literal::real/greatest(least(cardinality(q.tokens),${WORD_SLOTS.length}),1) as literal_coverage,
          w.covered::real/greatest(least(cardinality(q.tokens),${WORD_SLOTS.length}),1) as token_coverage,
          -- The sequel asked for against the title's own: the numbers must be
          -- the title's, and a typed identifier (x5, ff7, re4) must be in the
          -- title or an alias as typed. Mega Man 5 has the 5 but is not X5.
          case when cardinality(q.numbers)=0 then null
            when q.numbers <@ k.numbers
              and not exists(select 1 from unnest(q.tokens) t
                where t ~ '[0-9]' and t ~ '[[:alpha:]]'
                  and strpos(k.sequence_key,catalog.sequence_key(t))=0
                  and not exists(select 1 from unnest(k.alias_compacts) a
                    where strpos(a,catalog.sequence_key(t))>0)) then 'match'
            when cardinality(k.numbers)=0 then 'missing'
            else 'conflict' end as sequence,
          similarity(q.term,k.folded) as closeness,
          case when q.lead is null then 0 else word_similarity(q.lead,k.folded) end as lead_similarity,
          k.folded like q.pattern||'%' as name_prefix,
          (select max(length(q.term)::real/greatest(length(a),1)) from unnest(g.aliases_folded) a
            where a like q.pattern||'%') as alias_prefix,
          to_tsvector('simple',k.folded) @@ q.words as name_words,
          g.search_vector @@ q.words as alias_words,
          word_similarity(q.term,k.folded) as name_similarity,
          word_similarity(q.term,g.search_text) as alias_similarity,
          length(q.term)::real/greatest(length(k.folded),1) as coverage,
          g.catalog_relevance_score as catalog,
          10*coalesce(s.popularity_score,0)::real/(coalesce(s.popularity_score,0)+1500) as uloggd
        from (select id from exact union select id from keyed union select id from prefix
          union select id from compact_prefix union select id from words union select id from obscure
          union select id from played union select id from fuzzy union select id from lead) c
        join catalog.games g on g.id=c.id cross join q
        left join catalog.community_signals s on s.game_id=g.id
        -- Every form of the title from one fold of its name, once per
        -- candidate. OFFSET 0 keeps the planner from pasting these
        -- expressions back into each use (and unaccenting again).
        cross join lateral (
          select f.folded,catalog.compact_folded(f.folded) as compact,st.sequence_text,
            ' '||regexp_replace(f.folded,'${SEPARATORS}',' ','g')||' ' as spaced,
            ' '||st.sequence_text||' ' as sequence_spaced,
            replace(st.sequence_text,' ','') as sequence_key,
            catalog.sequence_numbers(st.sequence_text) as numbers,
            array(select catalog.compact_folded(a) from unnest(g.aliases_folded) a) as alias_compacts
          from (select catalog.fold(g.name) as folded offset 0) f
          cross join lateral (select catalog.sequence_text_folded(f.folded) as sequence_text offset 0) st
          offset 0
        ) k
        -- The typed words found in the title: from the start of one of its
        -- words ("x5", "witch"), or spread over whole words ("megaman" over
        -- "mega man") ending where a word ends, so a word cut short never
        -- borrows the next ("witchr" is not "white witch r(emastered)").
        -- covered also counts a long word misspelt ("witchr" in Witcher).
        -- Cheapest test first: a substring check rules most titles out
        -- before any regex or trigram runs. Written out per word (up to six)
        -- rather than as a subquery over the words, which cost an executor
        -- start per candidate.
        cross join lateral (
          select ${WORD_SLOTS.map((i) => `case when q.tokens[${i}] is null then 0 when ${hit(i)} then 1 else 0 end`).join("+")} as literal,
            ${WORD_SLOTS.map((i) => `case when q.tokens[${i}] is null then 0 when ${hit(i)} then 1 when ${near(i)} then 1 else 0 end`).join("+")} as covered
          offset 0
        ) w
      ),
      -- Exact forms first, in a fixed order, each above anything partial.
      -- Partial matches are scaled by how many typed words the title holds
      -- and moved by the sequence numbers: the right number lifts, a title
      -- with none drops, and a different number (X4 for X5) drops hard,
      -- more than catalogue relevance can make up.
      partial as (
        select *,
          case when exact_name then 130 when exact_compact then 124
            when exact_alias then 118 when exact_compact_alias then 114
            when exact_sequence then 110 when exact_sequence_alias then 106 end as exact_score,
          greatest(
            case when name_prefix then 62+30*coverage else 0 end,
            case when compact_prefix is not null then 60+30*compact_prefix else 0 end,
            case when name_words then 50+30*name_similarity else 0 end,
            -- Every typed word in the title, in any spelling ("megaman x"
            -- in Mega Man X5), or some of them.
            case when literal_coverage>=1 then 55+25*closeness
              when literal_coverage>0 then 35*literal_coverage else 0 end,
            case when alias_prefix is not null then 45+20*alias_prefix else 0 end,
            case when alias_words then 40*alias_similarity else 0 end,
            case when name_similarity>=0.6 then 120*(name_similarity-0.5) else 0 end,
            case when lead_similarity>=0.6 then 110*(lead_similarity-0.5) else 0 end,
            case when alias_similarity>=0.6 then 100*(alias_similarity-0.5) else 0 end
          ) as partial_score,
          case sequence when 'missing' then -30 when 'conflict' then -45 else 0 end as sequence_score
        from scored
      ),
      texted as (
        select *,
          -- No textual match at all is no result: a number in common, or the
          -- catalogue's opinion of a game, is not a reason to show it. The
          -- number's bonus needs some text to stand on. A real but outranked
          -- match keeps a floor, so the wrong sequel sinks without vanishing.
          coalesce(exact_score,case when partial_score<=0 then 0 else greatest(2,least(100,
            partial_score*(0.6+0.4*token_coverage)+12*closeness+sequence_score
            +case when sequence='match' then 15 else 0 end)) end) as text,
          case when exact_name then 'exact canonical' when exact_compact then 'exact compact'
            when exact_alias then 'exact alias' when exact_compact_alias then 'exact compact alias'
            when exact_sequence then 'exact sequence' when exact_sequence_alias then 'exact sequence alias'
            when name_prefix then 'canonical prefix' when compact_prefix is not null then 'compact prefix'
            when name_words then 'canonical words' when alias_prefix is not null then 'alias prefix'
            when alias_words then 'alias words' else 'fuzzy' end as match
        from partial
      ),
      visible as (
        select t.*,t.text+${CATALOG_WEIGHT}*t.catalog+t.uloggd as final from texted t
        where (t.exact_score is not null or t.text>0) and (t.exact_name or t.exact_alias
          or t.exact_compact or t.exact_compact_alias or (t.tier>=2 and t.cover)
          or (t.tier=1 and t.cover and (select count(*) from texted v
            where v.tier>=2 and v.cover and not v.exact_name and not v.exact_alias
              and not v.exact_compact and not v.exact_compact_alias) < ${need}))
      ),
      ranked as (
        select r.*,row_number() over(order by ${order},r.id) as position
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
                  or g.aliases_folded @> array[q.term] or catalog.compact(g.name)=q.compact)
                and (${surface} or catalog.fold(g.name)=q.term or g.aliases_folded @> array[q.term]
                  or catalog.compact(g.name)=q.compact)
                limit ${countCap}) c))`
            : "0"
        } as total,
        ${
          options.diagnose
            ? `(select jsonb_agg(jsonb_build_object('id',r.id,'finalScore',r.final,'textScore',r.text,'match',r.match,
                  'exactScore',r.exact_score,'partialScore',r.partial_score,
                  'namePrefix',case when r.name_prefix then r.coverage end,'compactPrefix',r.compact_prefix,
                  'nameWords',r.name_words,'nameSimilarity',r.name_similarity,
                  'tokenCoverage',r.token_coverage,'literalCoverage',r.literal_coverage,'leadSimilarity',r.lead_similarity,
                  'aliasPrefix',r.alias_prefix,'aliasWords',r.alias_words,'aliasSimilarity',r.alias_similarity,
                  'sequence',r.sequence,'sequenceScore',r.sequence_score,'closeness',r.closeness,
                  'catalog',r.catalog,'catalogContribution',${CATALOG_WEIGHT}*r.catalog,'uloggd',r.uloggd)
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
