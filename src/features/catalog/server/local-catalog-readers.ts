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

/**
 * The catalogue game a Steam session is playing, by the name Steam reports.
 * An exact folded name, read through the name index; among games sharing a
 * name, the one IGDB links to that Steam app first, then the best known. Null
 * when the catalogue has no such name: the card then stays on Steam's side.
 */
export async function catalogGameIdForSteam(
  name: string,
  steamAppId: string | null,
): Promise<number | null> {
  try {
    const { rows } = await catalogPool().query<{ id: string }>(
      `select id from catalog.games
        where catalog.fold(name) = catalog.fold($1) and deleted_at is null
        order by ($2::text is not null and coalesce(payload->'external_games','[]'::jsonb)
                 @> jsonb_build_array(jsonb_build_object('external_game_source',1,'uid',$2::text))) desc,
          catalog_relevance_score desc
        limit 1`,
      [name.slice(0, 200), steamAppId],
    );
    return rows[0] ? Number(rows[0].id) : null;
  } catch {
    return null;
  }
}
