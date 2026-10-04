import type { Pool } from "pg";
import type { CatalogDocument } from "../igdb/catalog-document";

export interface CatalogRepository {
  byIds(ids: number[], detail?: boolean): Promise<CatalogDocument[]>;
  bySlugs(slugs: string[], detail?: boolean): Promise<CatalogDocument[]>;
  upsert(rows: CatalogDocument[], detail?: boolean): Promise<void>;
}
export class PostgresCatalogRepository implements CatalogRepository {
  constructor(readonly pool: Pool) {}
  async byIds(ids: number[], detail = false) {
    const result = await this.pool.query<{ payload: CatalogDocument }>(
      "select payload from catalog.games where id=any($1::bigint[]) and (not $2 or detail_complete)",
      [ids, detail],
    );
    return result.rows.map((row) => row.payload);
  }
  async bySlugs(slugs: string[], detail = false) {
    const result = await this.pool.query<{ payload: CatalogDocument }>(
      "select payload from catalog.games where slug=any($1::text[]) and (not $2 or detail_complete)",
      [slugs, detail],
    );
    return result.rows.map((row) => row.payload);
  }
  async upsert(rows: CatalogDocument[], detail = false) {
    rows = [
      ...new Map(
        rows
          .filter(
            (row) =>
              Number.isSafeInteger(row.id) &&
              row.id > 0 &&
              typeof row.name === "string" &&
              typeof row.slug === "string",
          )
          .map((row) => [row.id, row]),
      ).values(),
    ];
    if (!rows.length) return;
    // A single JSON recordset per batch, rather than one round trip per game.
    await this.pool.query(
      `with capacity as materialized(select catalog.assert_capacity()) insert into catalog.games(id,name,slug,aliases,summary,storyline,category,status,first_release_date,rating,rating_count,total_rating,popularity,cover_image_id,artworks,genre_ids,platform_ids,theme_ids,mode_ids,perspective_ids,company_ids,engine_ids,igdb_updated_at,checksum,payload,detail_complete,search_text)
      select (d->>'id')::bigint,d->>'name',d->>'slug',array(select a->>'name' from jsonb_array_elements(coalesce(d->'alternative_names','[]')) a),coalesce(d->>'summary',''),coalesce(d->>'storyline',''),coalesce((d->>'category')::integer,case jsonb_typeof(d->'game_type') when 'number' then (d->>'game_type')::integer else (d->'game_type'->>'id')::integer end),coalesce((d->>'status')::integer,(d->>'game_status')::integer),(d->>'first_release_date')::bigint,(d->>'rating')::real,coalesce((d->>'rating_count')::integer,0),(d->>'total_rating')::real,coalesce((d->>'total_rating_count')::integer,0),d->'cover'->>'image_id',coalesce(d->'artworks','[]'),
      array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'genres','[]')) a),array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'platforms','[]')) a),array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'themes','[]')) a),array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'game_modes','[]')) a),array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'player_perspectives','[]')) a),array(select (a->'company'->>'id')::integer from jsonb_array_elements(coalesce(d->'involved_companies','[]')) a where a->'company'->>'id' is not null),array(select (a->>'id')::integer from jsonb_array_elements(coalesce(d->'game_engines','[]')) a),coalesce((d->>'updated_at')::bigint,0),d->>'checksum',d,$2,catalog.fold((d->>'name')||' '||coalesce((select string_agg(a->>'name',' ') from jsonb_array_elements(coalesce(d->'alternative_names','[]')) a),''))
      from jsonb_array_elements($1::jsonb) d cross join capacity
      on conflict(id) do update set name=excluded.name,slug=excluded.slug,aliases=excluded.aliases,summary=excluded.summary,storyline=excluded.storyline,category=excluded.category,status=excluded.status,first_release_date=excluded.first_release_date,rating=excluded.rating,rating_count=excluded.rating_count,total_rating=excluded.total_rating,popularity=excluded.popularity,cover_image_id=excluded.cover_image_id,artworks=excluded.artworks,genre_ids=excluded.genre_ids,platform_ids=excluded.platform_ids,theme_ids=excluded.theme_ids,mode_ids=excluded.mode_ids,perspective_ids=excluded.perspective_ids,company_ids=excluded.company_ids,engine_ids=excluded.engine_ids,igdb_updated_at=excluded.igdb_updated_at,checksum=excluded.checksum,payload=excluded.payload,detail_complete=excluded.detail_complete,search_text=excluded.search_text,updated_at=now(),refreshed_at=now()
      where excluded.igdb_updated_at>=catalog.games.igdb_updated_at and (excluded.detail_complete or not catalog.games.detail_complete) and (catalog.games.payload is distinct from excluded.payload or catalog.games.detail_complete is distinct from excluded.detail_complete)`,
      [JSON.stringify(rows), detail],
    );
    const entities: {
      kind: string;
      id: number;
      name: string;
      slug?: string;
      payload: unknown;
    }[] = [];
    for (const row of rows) {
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
                payload: item,
              });
      }
      if (Array.isArray(row.involved_companies))
        for (const entry of row.involved_companies) {
          const item = entry.company;
          if (
            item &&
            Number.isSafeInteger(item.id) &&
            typeof item.name === "string"
          )
            entities.push({
              kind: "companies",
              id: item.id,
              name: item.name,
              slug: item.slug,
              payload: item,
            });
        }
    }
    const unique = [
      ...new Map(
        entities.map((item) => [item.kind + ":" + item.id, item]),
      ).values(),
    ];
    if (unique.length)
      await this.pool.query(
        "insert into catalog.entities(kind,id,name,slug,payload) select kind,id,name,slug,payload from jsonb_to_recordset($1::jsonb) as e(kind text,id integer,name text,slug text,payload jsonb) on conflict(kind,id) do update set name=excluded.name,slug=coalesce(excluded.slug,catalog.entities.slug),payload=catalog.entities.payload||excluded.payload,updated_at=now()",
        [JSON.stringify(unique)],
      );
  }
}
