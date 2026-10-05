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

/**
 * IGDB's own short name for each platform ("SNES", "PS4", "Switch"), by full
 * name. Platforms change a few times a year, so the whole table (a few
 * hundred rows) is read once and kept for an hour; a failed read leaves the
 * full names in place rather than failing a search.
 */
let platformShortNames: { at: number; map: Map<string, string> } | null = null;
export async function platformAbbreviations(): Promise<Map<string, string>> {
  if (platformShortNames && Date.now() - platformShortNames.at < 3_600_000)
    return platformShortNames.map;
  try {
    const { rows } = await catalogPool().query<{
      name: string;
      abbreviation: string | null;
    }>(
      "select payload->>'name' as name, payload->>'abbreviation' as abbreviation from catalog.entities where kind='platforms'",
    );
    const map = new Map<string, string>();
    for (const row of rows)
      if (row.name && row.abbreviation?.trim())
        map.set(row.name, row.abbreviation.trim());
    platformShortNames = { at: Date.now(), map };
    return map;
  } catch {
    return platformShortNames?.map ?? new Map();
  }
}
