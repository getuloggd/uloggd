import "server-only";
import { catalogPool } from "@/server/db/catalog-pool";
import { likeLiteral } from "./like-literal";

/** The lookup query folded, as a `like` pattern that means only itself. */
const QUERY = likeLiteral("catalog.fold($4)");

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
    `select payload from catalog.entities where kind=$1 and ($2::integer[] is null or id=any($2)) and ($3::text[] is null or name=any($3)) and ($4::text is null or catalog.fold(name) like '%'||${QUERY}||'%') order by case when catalog.fold(name)=catalog.fold($4) then 0 when catalog.fold(name) like ${QUERY}||'%' then 1 else 2 end,name,id limit 500`,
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
 * IGDB's own short name for each platform ("SNES", "PS4", "Switch") and its
 * console generation, by full name. Platforms change a few times a year, so the whole table (a few
 * hundred rows) is read once and kept for an hour; a failed read leaves the
 * full names in place rather than failing a search.
 */
export type PlatformShortName = {
  short: string | null;
  generation: number | null;
};
let platformShortNames: {
  at: number;
  map: Map<string, PlatformShortName>;
} | null = null;
export async function platformAbbreviations(): Promise<
  Map<string, PlatformShortName>
> {
  if (platformShortNames && Date.now() - platformShortNames.at < 3_600_000)
    return platformShortNames.map;
  try {
    const { rows } = await catalogPool().query<{
      name: string;
      abbreviation: string | null;
      generation: string | null;
    }>(
      "select payload->>'name' as name, payload->>'abbreviation' as abbreviation, payload->>'generation' as generation from catalog.entities where kind='platforms'",
    );
    const map = new Map<string, PlatformShortName>();
    for (const row of rows)
      if (row.name)
        map.set(row.name, {
          short: row.abbreviation?.trim() || null,
          generation: Number(row.generation) || null,
        });
    platformShortNames = { at: Date.now(), map };
    return map;
  } catch {
    return platformShortNames?.map ?? new Map();
  }
}
