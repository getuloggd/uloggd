import "server-only";
import { catalogPool } from "@/server/db/catalog-pool";
import { publicCatalogue } from "./catalog-runtime";
import type { CatalogDocument } from "@/integrations/igdb/catalog-document";
export async function localDiscovery(
  kind: "popular" | "hot" | "upcoming" | "gems",
) {
  const now = Math.floor(Date.now() / 86400000) * 86400;
  const queries = {
    popular: { where: "popularity>500", order: "popularity desc" },
    hot: {
      where:
        "coalesce((payload->>'hypes')::integer,0)>5 and first_release_date>$1",
      order: "coalesce((payload->>'hypes')::integer,0) desc",
    },
    upcoming: {
      where: "first_release_date>$1 and first_release_date<$1+10368000",
      order: "first_release_date asc",
    },
    gems: {
      where:
        "first_release_date<$1-63072000 and total_rating>=80 and popularity between 50 and 349 and coalesce(category,0)=0 and coalesce(payload->'franchises','[]')='[]'::jsonb and coalesce(payload->'collections','[]')='[]'::jsonb",
      order: "total_rating desc",
    },
  };
  const selected = queries[kind];
  const key = "discovery-local:v2:" + kind;
  return (
    (
      await publicCatalogue.read<CatalogDocument>(
        [key],
        async () => {
          const rows = await catalogPool().query<{ payload: CatalogDocument }>(
            `select payload from catalog.games where cover_image_id is not null and coalesce(category,0)=any('{0,8,9}'::integer[]) and ${selected.where} order by ${selected.order},id limit ${kind === "popular" ? 16 : 12}`,
            selected.where.includes("$1") ? [now] : [],
          );
          return new Map([[key, rows.rows.map((row) => row.payload)]]);
        },
        { ttlMs: 3600000, staleMs: 3600000 },
      )
    ).get(key) ?? []
  );
}
export async function localEntities(
  kind: string,
  options: { ids?: number[]; names?: string[]; query?: string } = {},
) {
  const { rows } = await catalogPool().query<{
    payload: {
      id: number;
      name: string;
      type?: string;
      [key: string]: unknown;
    };
  }>(
    "select payload from catalog.entities where kind=$1 and ($2::integer[] is null or id=any($2)) and ($3::text[] is null or name=any($3)) and ($4::text is null or catalog.fold(name) like '%'||catalog.fold($4)||'%') order by case when catalog.fold(name)=catalog.fold($4) then 0 when catalog.fold(name) like catalog.fold($4)||'%' then 1 else 2 end,name,id limit 500",
    [
      kind,
      options.ids ?? null,
      options.names ?? null,
      options.query?.slice(0, 80) ?? null,
    ],
  );
  return rows.map((row) => row.payload);
}
