import type { Pool, PoolClient } from "pg";
import type { CatalogDocument } from "../igdb/catalog-document";
import {
  CATALOG_FIELD_POLICY_VERSION,
  IGDB_GAME_TOP_LEVEL_FIELDS,
} from "../igdb/catalog-field-policy";

type Queryable = Pool | PoolClient;

export interface CatalogRepository {
  byIds(ids: number[], detail?: boolean): Promise<CatalogDocument[]>;
  bySlugs(slugs: string[], detail?: boolean): Promise<CatalogDocument[]>;
  upsert(rows: CatalogDocument[], detail?: boolean): Promise<UpsertResult>;
}

export type UpsertResult = { written: number; skipped: number };

const RELATIONS = [
  "dlcs",
  "expansions",
  "standalone_expansions",
  "remakes",
  "remasters",
  "ports",
  "bundles",
  "expanded_games",
  "similar_games",
] as const;

const idOf = (value: unknown) =>
  typeof value === "number"
    ? value
    : typeof value === "object" && value !== null && "id" in value
      ? Number((value as { id: unknown }).id)
      : NaN;

/**
 * A game as the field policy keeps it.
 *
 * Fields outside the policy are dropped, so an IGDB answer that carries more
 * (or an old stored document from before the policy) never leaks a rating or
 * a nested copy of another game into storage. Relations become plain id
 * arrays: every game is local, so a related game's card is read by id.
 */
export function policyDocument(raw: CatalogDocument): CatalogDocument {
  const document: Record<string, unknown> = { id: raw.id };
  for (const [key, value] of Object.entries(raw)) {
    if (key === "id" || !IGDB_GAME_TOP_LEVEL_FIELDS.has(key)) continue;
    if (value === null || value === undefined) continue;
    if ((RELATIONS as readonly string[]).includes(key)) {
      const ids = (Array.isArray(value) ? value : [])
        .map(idOf)
        .filter((id) => Number.isSafeInteger(id) && id > 0);
      if (ids.length) document[key] = [...new Set(ids)];
      continue;
    }
    if (key === "parent_game" || key === "version_parent") {
      const id = idOf(value);
      if (Number.isSafeInteger(id) && id > 0) document[key] = id;
      continue;
    }
    if (key === "game_type" || key === "game_status") {
      const id = idOf(value);
      if (Number.isSafeInteger(id) && id >= 0) document[key] = id;
      continue;
    }
    document[key] = value;
  }
  return document as CatalogDocument;
}

const validGame = (row: CatalogDocument) =>
  Number.isSafeInteger(row.id) &&
  row.id > 0 &&
  typeof row.name === "string" &&
  typeof row.slug === "string" &&
  row.slug.length > 0;

/**
 * Durable public catalogue in PostgreSQL. Reads exclude nothing by id or
 * slug (a tombstoned game a library still points at keeps resolving);
 * search and discovery exclude tombstones themselves.
 */
export class PostgresCatalogRepository implements CatalogRepository {
  constructor(readonly pool: Queryable) {}

  async byIds(ids: number[], detail = false) {
    if (!ids.length) return [];
    const result = await this.pool.query<{ payload: CatalogDocument }>(
      "select payload from catalog.games where id=any($1::bigint[]) and (not $2 or detail_complete)",
      [ids, detail],
    );
    return result.rows.map((row) => row.payload);
  }

  async bySlugs(slugs: string[], detail = false) {
    if (!slugs.length) return [];
    const result = await this.pool.query<{ payload: CatalogDocument }>(
      "select payload from catalog.games where slug=any($1::text[]) and (not $2 or detail_complete)",
      [slugs, detail],
    );
    return result.rows.map((row) => row.payload);
  }

  /**
   * Bulk upsert of policy documents, one statement per batch.
   *
   * A row is replaced only by a newer or equal `updated_at` under the same
   * policy, or by any document from a newer policy. A tombstone is only
   * lifted by a document IGDB updated after the deletion was recorded, so a
   * late event cannot resurrect a deleted game. A slug that moved to another
   * id is released first, inside the same statement's transaction.
   */
  async upsert(rows: CatalogDocument[], detail = true): Promise<UpsertResult> {
    const documents = [
      ...new Map(
        rows
          .filter(validGame)
          .map(policyDocument)
          .map((row) => [row.id, row]),
      ).values(),
    ];
    if (!documents.length) return { written: 0, skipped: rows.length };
    const json = JSON.stringify(documents);
    const { rowCount } = await this.inTransaction(async (client) => {
      await this.releaseSlugs(client, "catalog.games", documents);
      return client.query(
        `with capacity as materialized (select catalog.assert_capacity()),
      incoming as (
        select
          (d->>'id')::bigint as id, d->>'name' as name, d->>'slug' as slug,
          array(select a->>'name' from jsonb_array_elements(coalesce(d->'alternative_names','[]')) a where a->>'name' is not null) as aliases,
          coalesce(d->>'summary','') as summary, coalesce(d->>'storyline','') as storyline,
          (d->>'game_type')::integer as category, (d->>'game_status')::integer as status,
          (d->>'first_release_date')::bigint as first_release_date,
          d->'cover'->>'image_id' as cover_image_id,
          array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'genres','[]')) a where a->>'id' is not null) as genre_ids,
          array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'platforms','[]')) a where a->>'id' is not null) as platform_ids,
          array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'themes','[]')) a where a->>'id' is not null) as theme_ids,
          array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'game_modes','[]')) a where a->>'id' is not null) as mode_ids,
          array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'player_perspectives','[]')) a where a->>'id' is not null) as perspective_ids,
          array(select distinct (a->'company'->>'id')::integer from jsonb_array_elements(coalesce(d->'involved_companies','[]')) a where a->'company'->>'id' is not null) as company_ids,
          array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'game_engines','[]')) a where a->>'id' is not null) as engine_ids,
          array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'collections','[]')) a where a->>'id' is not null) as collection_ids,
          array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'franchises','[]')) a where a->>'id' is not null) as franchise_ids,
          (d->>'parent_game')::bigint as parent_game_id,
          (d->>'version_parent')::bigint as version_parent_id,
          coalesce((d->>'total_rating_count')::integer,0) as rating_hint,
          coalesce((d->>'hypes')::integer,0) as hype_hint,
          coalesce((d->>'updated_at')::bigint,0) as igdb_updated_at,
          d->>'checksum' as checksum,
          d as payload
        from jsonb_array_elements($1::jsonb) d
      )
      insert into catalog.games(id,name,slug,aliases,aliases_folded,summary,storyline,category,status,first_release_date,
        rating,rating_count,total_rating,popularity,cover_image_id,artworks,genre_ids,platform_ids,theme_ids,mode_ids,
        perspective_ids,company_ids,engine_ids,collection_ids,franchise_ids,parent_game_id,version_parent_id,
        igdb_rating_count_hint,igdb_hype_hint,catalog_relevance_tier,catalog_relevance_score,field_policy_version,
        igdb_updated_at,checksum,payload,detail_complete,search_text,deleted_at)
      select i.id,i.name,i.slug,i.aliases,
        array(select distinct catalog.fold(a) from unnest(i.aliases) a),
        i.summary,i.storyline,i.category,i.status,i.first_release_date,
        null,0,null,0,i.cover_image_id,'[]'::jsonb,i.genre_ids,i.platform_ids,i.theme_ids,i.mode_ids,
        i.perspective_ids,i.company_ids,i.engine_ids,i.collection_ids,i.franchise_ids,i.parent_game_id,i.version_parent_id,
        i.rating_hint,i.hype_hint,
        catalog.relevance_tier(i.name,i.category,i.status,i.cover_image_id is not null,i.first_release_date is not null,
          cardinality(i.platform_ids),cardinality(i.company_ids),
          jsonb_array_length(coalesce(i.payload->'external_games','[]'))>0 or jsonb_array_length(coalesce(i.payload->'websites','[]'))>0,
          length(btrim(i.summary))>0,i.rating_hint,i.hype_hint),
        catalog.relevance_score(i.category,i.status,i.cover_image_id is not null,i.first_release_date is not null,
          cardinality(i.platform_ids),cardinality(i.company_ids),
          jsonb_array_length(coalesce(i.payload->'external_games','[]'))>0 or jsonb_array_length(coalesce(i.payload->'websites','[]'))>0,
          length(btrim(i.summary))>0,cardinality(i.franchise_ids)+cardinality(i.collection_ids)>0,i.rating_hint,i.hype_hint),
        $3,i.igdb_updated_at,i.checksum,i.payload,$2,
        catalog.fold(i.name||' '||coalesce(array_to_string(i.aliases,' '),'')),
        null
      from incoming i cross join capacity
      on conflict(id) do update set
        name=excluded.name,slug=excluded.slug,aliases=excluded.aliases,aliases_folded=excluded.aliases_folded,
        summary=excluded.summary,storyline=excluded.storyline,category=excluded.category,status=excluded.status,
        first_release_date=excluded.first_release_date,rating=null,rating_count=0,total_rating=null,popularity=0,
        cover_image_id=excluded.cover_image_id,artworks='[]'::jsonb,genre_ids=excluded.genre_ids,
        platform_ids=excluded.platform_ids,theme_ids=excluded.theme_ids,mode_ids=excluded.mode_ids,
        perspective_ids=excluded.perspective_ids,company_ids=excluded.company_ids,engine_ids=excluded.engine_ids,
        collection_ids=excluded.collection_ids,franchise_ids=excluded.franchise_ids,
        parent_game_id=excluded.parent_game_id,version_parent_id=excluded.version_parent_id,
        igdb_rating_count_hint=excluded.igdb_rating_count_hint,igdb_hype_hint=excluded.igdb_hype_hint,
        catalog_relevance_tier=excluded.catalog_relevance_tier,catalog_relevance_score=excluded.catalog_relevance_score,
        field_policy_version=excluded.field_policy_version,
        igdb_updated_at=excluded.igdb_updated_at,checksum=excluded.checksum,payload=excluded.payload,
        detail_complete=excluded.detail_complete or catalog.games.detail_complete,
        search_text=excluded.search_text,deleted_at=null,updated_at=now(),refreshed_at=now()
      where (
          excluded.field_policy_version > catalog.games.field_policy_version
          or (excluded.field_policy_version = catalog.games.field_policy_version
              and excluded.igdb_updated_at >= catalog.games.igdb_updated_at
              and (catalog.games.payload is distinct from excluded.payload
                   or catalog.games.deleted_at is not null
                   or (excluded.detail_complete and not catalog.games.detail_complete)))
        )
        -- A card (a partial document) never replaces a complete one, however
        -- recent: the next complete fetch carries the change.
        and (excluded.detail_complete or not catalog.games.detail_complete)
        and (catalog.games.deleted_at is null
             or excluded.igdb_updated_at > extract(epoch from catalog.games.deleted_at))`,
        [json, detail, CATALOG_FIELD_POLICY_VERSION],
      );
    });
    await this.upsertEmbeddedEntities(documents);
    return {
      written: rowCount ?? 0,
      skipped: rows.length - (rowCount ?? 0),
    };
  }

  /**
   * The small entities a document embeds by id and name. The full entity
   * sync fills the rest; this keeps a brand-new genre or series nameable the
   * moment a game mentioning it arrives.
   */
  private async upsertEmbeddedEntities(rows: CatalogDocument[]) {
    const entities: {
      kind: string;
      id: number;
      name: string;
      slug?: string;
    }[] = [];
    for (const row of rows)
      for (const kind of [
        "genres",
        "platforms",
        "themes",
        "game_modes",
        "player_perspectives",
        "franchises",
        "collections",
        "game_engines",
      ]) {
        const items = row[kind];
        if (Array.isArray(items))
          for (const item of items)
            if (
              item &&
              Number.isSafeInteger(item.id) &&
              typeof item.name === "string"
            )
              entities.push({
                kind,
                id: item.id,
                name: item.name,
                slug: item.slug,
              });
      }
    const unique = [
      ...new Map(
        entities.map((item) => [`${item.kind}:${item.id}`, item]),
      ).values(),
    ];
    if (!unique.length) return;
    // Only fills gaps: a full entity sync owns the complete payload.
    await this.pool.query(
      `insert into catalog.entities(kind,id,name,slug,payload)
       select kind,id,name,slug,jsonb_build_object('id',id,'name',name)||case when slug is null then '{}'::jsonb else jsonb_build_object('slug',slug) end
       from jsonb_to_recordset($1::jsonb) as e(kind text,id integer,name text,slug text)
       on conflict(kind,id) do nothing`,
      [JSON.stringify(unique)],
    );
  }

  /** Every company, from the companies endpoint. Same ordering rules as games. */
  async upsertCompanies(
    rows: Record<string, unknown>[],
  ): Promise<UpsertResult> {
    const valid = rows.filter(
      (row) =>
        Number.isSafeInteger(row.id) &&
        (row.id as number) > 0 &&
        typeof row.name === "string" &&
        typeof row.slug === "string",
    );
    if (!valid.length) return { written: 0, skipped: rows.length };
    const { rowCount } = await this.inTransaction(async (client) => {
      await this.releaseSlugs(
        client,
        "catalog.companies",
        valid as { id: number; slug: string; updated_at?: number }[],
      );
      return client.query(
        `with capacity as materialized (select catalog.assert_capacity()),
      incoming as (
        select (d->>'id')::bigint as id, d->>'name' as name, d->>'slug' as slug,
          coalesce(d->>'description','') as description, (d->>'country')::integer as country,
          (d->>'start_date')::bigint as start_date,
          case jsonb_typeof(d->'status') when 'object' then d->'status'->>'name' else null end as status,
          (case jsonb_typeof(d->'parent') when 'object' then d->'parent'->>'id' else d->>'parent' end)::bigint as parent_id,
          (case jsonb_typeof(d->'changed_company_id') when 'object' then d->'changed_company_id'->>'id' else d->>'changed_company_id' end)::bigint as changed_company_id,
          d->'logo'->>'image_id' as logo_image_id,
          array(select w->>'url' from jsonb_array_elements(coalesce(d->'websites','[]')) w where w->>'url' is not null) as websites,
          array(select (x::text)::integer from jsonb_array_elements(coalesce(d->'developed','[]')) x where jsonb_typeof(x)='number') as developed,
          array(select (x::text)::integer from jsonb_array_elements(coalesce(d->'published','[]')) x where jsonb_typeof(x)='number') as published,
          d->>'url' as igdb_url, coalesce((d->>'updated_at')::bigint,0) as igdb_updated_at, d->>'checksum' as checksum, d as payload
        from jsonb_array_elements($1::jsonb) d
      )
      insert into catalog.companies(id,name,slug,description,country,start_date,status,parent_id,changed_company_id,
        logo_image_id,websites,developed,published,igdb_url,igdb_updated_at,checksum,payload,field_policy_version,search_text)
      select i.id,i.name,i.slug,i.description,i.country,i.start_date,i.status,i.parent_id,i.changed_company_id,
        i.logo_image_id,i.websites,i.developed,i.published,i.igdb_url,i.igdb_updated_at,i.checksum,i.payload,$2,catalog.fold(i.name)
      from incoming i cross join capacity
      on conflict(id) do update set name=excluded.name,slug=excluded.slug,description=excluded.description,
        country=excluded.country,start_date=excluded.start_date,status=excluded.status,parent_id=excluded.parent_id,
        changed_company_id=excluded.changed_company_id,logo_image_id=excluded.logo_image_id,websites=excluded.websites,
        developed=excluded.developed,published=excluded.published,igdb_url=excluded.igdb_url,
        igdb_updated_at=excluded.igdb_updated_at,checksum=excluded.checksum,payload=excluded.payload,
        field_policy_version=excluded.field_policy_version,search_text=excluded.search_text,deleted_at=null,
        updated_at=now(),refreshed_at=now()
      where (excluded.field_policy_version > catalog.companies.field_policy_version
          or (excluded.igdb_updated_at >= catalog.companies.igdb_updated_at
              and (catalog.companies.payload is distinct from excluded.payload or catalog.companies.deleted_at is not null)))
        and (catalog.companies.deleted_at is null
             or excluded.igdb_updated_at > extract(epoch from catalog.companies.deleted_at))`,
        [JSON.stringify(valid), CATALOG_FIELD_POLICY_VERSION],
      );
    });
    return { written: rowCount ?? 0, skipped: rows.length - (rowCount ?? 0) };
  }

  /** Lookup tables: genres, platforms, series, engines, game types. */
  async upsertEntities(kind: string, rows: Record<string, unknown>[]) {
    const valid = rows.filter(
      (row) =>
        Number.isSafeInteger(row.id) &&
        (row.id as number) >= 0 &&
        (typeof row.name === "string" || typeof row.type === "string"),
    );
    if (!valid.length) return { written: 0, skipped: rows.length };
    const { rowCount } = await this.pool.query(
      `with capacity as materialized (select catalog.assert_capacity())
       insert into catalog.entities(kind,id,name,slug,payload)
       select $1,(d->>'id')::integer,coalesce(d->>'name',d->>'type'),d->>'slug',d
       from jsonb_array_elements($2::jsonb) d cross join capacity
       on conflict(kind,id) do update set name=excluded.name,slug=coalesce(excluded.slug,catalog.entities.slug),
         payload=excluded.payload,updated_at=now()
       where catalog.entities.payload is distinct from excluded.payload`,
      [kind, JSON.stringify(valid)],
    );
    return { written: rowCount ?? 0, skipped: rows.length - (rowCount ?? 0) };
  }

  /** Events, with the games they featured as an indexed id array. */
  async upsertEvents(rows: Record<string, unknown>[]) {
    const valid = rows.filter(
      (row) => Number.isSafeInteger(row.id) && (row.id as number) > 0,
    );
    if (!valid.length) return { written: 0, skipped: rows.length };
    const { rowCount } = await this.pool.query(
      `with capacity as materialized (select catalog.assert_capacity())
       insert into catalog.objects(kind,id,payload,game_ids,igdb_updated_at,checksum)
       select 'events',(d->>'id')::bigint,d,
         array(select (x::text)::integer from jsonb_array_elements(coalesce(d->'games','[]')) x where jsonb_typeof(x)='number'),
         coalesce((d->>'updated_at')::bigint,0),d->>'checksum'
       from jsonb_array_elements($1::jsonb) d cross join capacity
       on conflict(kind,id) do update set payload=excluded.payload,game_ids=excluded.game_ids,
         igdb_updated_at=excluded.igdb_updated_at,checksum=excluded.checksum,deleted_at=null,updated_at=now(),refreshed_at=now()
       where excluded.igdb_updated_at >= catalog.objects.igdb_updated_at and catalog.objects.payload is distinct from excluded.payload`,
      [JSON.stringify(valid)],
    );
    return { written: rowCount ?? 0, skipped: rows.length - (rowCount ?? 0) };
  }

  /** IGDB completion times, stored under their source. */
  async upsertDurations(rows: Record<string, unknown>[]) {
    const valid = rows.filter(
      (row) =>
        Number.isSafeInteger(row.id) &&
        Number.isSafeInteger(row.game_id) &&
        (row.game_id as number) > 0,
    );
    if (!valid.length) return { written: 0, skipped: rows.length };
    const { rowCount } = await this.pool.query(
      `with capacity as materialized (select catalog.assert_capacity())
       insert into catalog.external_game_durations(game_id,source,source_id,hastily_seconds,normally_seconds,
         completely_seconds,submission_count,source_updated_at,checksum)
       select (d->>'game_id')::bigint,'igdb',(d->>'id')::bigint,(d->>'hastily')::integer,(d->>'normally')::integer,
         (d->>'completely')::integer,coalesce((d->>'count')::integer,0),coalesce((d->>'updated_at')::bigint,0),d->>'checksum'
       from jsonb_array_elements($1::jsonb) d cross join capacity
       on conflict(game_id,source) do update set source_id=excluded.source_id,hastily_seconds=excluded.hastily_seconds,
         normally_seconds=excluded.normally_seconds,completely_seconds=excluded.completely_seconds,
         submission_count=excluded.submission_count,source_updated_at=excluded.source_updated_at,
         checksum=excluded.checksum,updated_at=now()
       where excluded.source_updated_at >= catalog.external_game_durations.source_updated_at
         and catalog.external_game_durations.checksum is distinct from excluded.checksum`,
      [JSON.stringify(valid)],
    );
    return { written: rowCount ?? 0, skipped: rows.length - (rowCount ?? 0) };
  }

  /** Runs on one connection in one transaction, whatever kind of pool. */
  private async inTransaction<T>(run: (client: Queryable) => Promise<T>) {
    const owned =
      "connect" in this.pool &&
      typeof this.pool.connect === "function" &&
      !("release" in this.pool);
    const client = owned
      ? await (this.pool as Pool).connect()
      : (this.pool as PoolClient);
    try {
      await client.query("begin");
      const result = await run(client);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback").catch(() => {});
      throw error;
    } finally {
      if (owned) (client as PoolClient).release();
    }
  }

  /**
   * IGDB reuses a slug when a game is renamed or merged. The row that held it
   * keeps existing under a suffixed slug, but only when it is older than the
   * row taking it or already deleted, so a stale batch cannot steal a slug.
   */
  private async releaseSlugs(
    client: Queryable,
    table: "catalog.games" | "catalog.companies",
    rows: { id: number; slug: string; updated_at?: number }[],
  ) {
    await client.query(
      `update ${table} t set slug = t.slug || '~' || t.id, updated_at = now()
       from jsonb_to_recordset($1::jsonb) as i(id bigint, slug text, updated_at bigint)
       where t.slug = i.slug and t.id <> i.id
         and (t.deleted_at is not null or t.igdb_updated_at <= coalesce(i.updated_at, 0))`,
      [
        JSON.stringify(
          rows.map((row) => ({
            id: row.id,
            slug: row.slug,
            updated_at: row.updated_at ?? 0,
          })),
        ),
      ],
    );
  }

  /**
   * IGDB deleted these. The row stays (a library or review may still point at
   * it) and leaves search and discovery; only a later update lifts it.
   */
  async tombstone(endpoint: "games" | "companies", ids: number[]) {
    if (!ids.length) return 0;
    const table = endpoint === "games" ? "catalog.games" : "catalog.companies";
    const { rowCount } = await this.pool.query(
      `update ${table} set deleted_at=now(),updated_at=now() where id=any($1::bigint[]) and deleted_at is null`,
      [ids],
    );
    return rowCount ?? 0;
  }
}
