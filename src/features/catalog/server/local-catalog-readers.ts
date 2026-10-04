import "server-only";
import { catalogPool } from "@/server/db/catalog-pool";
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
