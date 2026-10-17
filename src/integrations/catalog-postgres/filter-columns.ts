import { ageRatingCode } from "@/features/age/age-ratings";
import { languageTagsOf } from "@/features/catalog/catalog-languages";

/**
 * The search filters' columns on `catalog.games` (catalog 0008), derived from
 * a stored IGDB document: the Steam app id, the languages of the interface,
 * audio and subtitles, and the age ratings.
 *
 * Derived here, in one function, and nowhere else: the games upsert writes
 * them beside each document it writes, and `catalog:backfill-columns` fills
 * the rows written before 0008 from the same function, so a backfilled row
 * and a freshly written one cannot disagree. Every array is deduplicated and
 * sorted, so "the same" is a plain comparison.
 */
export type FilterColumns = {
  steam_app_id: number | null;
  interface_locales: string[];
  audio_locales: string[];
  subtitle_locales: string[];
  age_ratings: string[];
};

/** The parts of a document the columns come from. */
export type FilterColumnSource = {
  external_games?: unknown;
  language_supports?: unknown;
  age_ratings?: unknown;
};

const SUPPORT_TYPES = {
  Interface: "interface_locales",
  Audio: "audio_locales",
  Subtitles: "subtitle_locales",
} as const;

const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> =>
          typeof item === "object" && item !== null,
      )
    : [];

const field = (value: unknown, key: string) =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined;

const sorted = (values: Iterable<string>) => [...new Set(values)].sort();

/**
 * IGDB answers Steam under `external_game_source = 1`, as the game page reads
 * it (`steamAppIdOf` in igdb.ts): the first such entry whose uid is a
 * positive whole number.
 */
function steamAppId(externalGames: unknown) {
  for (const entry of list(externalGames)) {
    const source = entry.external_game_source;
    if ((typeof source === "object" ? field(source, "id") : source) !== 1)
      continue;
    const uid = typeof entry.uid === "string" ? entry.uid.trim() : "";
    if (!/^\d{1,15}$/.test(uid)) continue;
    const id = Number(uid);
    if (id > 0) return id;
  }
  return null;
}

/** A stored document, or the parts of one the backfill reads. */
export function filterColumnsOf(source: object): FilterColumns {
  const document = source as FilterColumnSource;
  const locales: Record<
    (typeof SUPPORT_TYPES)[keyof typeof SUPPORT_TYPES],
    string[]
  > = { interface_locales: [], audio_locales: [], subtitle_locales: [] };
  for (const support of list(document.language_supports)) {
    const type = field(support.language_support_type, "name");
    const locale = field(support.language, "locale");
    const column =
      typeof type === "string"
        ? SUPPORT_TYPES[type as keyof typeof SUPPORT_TYPES]
        : undefined;
    if (column && typeof locale === "string")
      locales[column].push(...languageTagsOf(locale));
  }
  const ratings: string[] = [];
  for (const rating of list(document.age_ratings)) {
    const organization = field(rating.organization, "name");
    const value = field(rating.rating_category, "rating");
    if (typeof organization !== "string" || typeof value !== "string") continue;
    const code = ageRatingCode(organization, value);
    if (code) ratings.push(code);
  }
  return {
    steam_app_id: steamAppId(document.external_games),
    interface_locales: sorted(locales.interface_locales),
    audio_locales: sorted(locales.audio_locales),
    subtitle_locales: sorted(locales.subtitle_locales),
    age_ratings: sorted(ratings),
  };
}

/** The columns in the order the SQL below lists them. */
export const FILTER_COLUMNS = [
  "steam_app_id",
  "interface_locales",
  "audio_locales",
  "subtitle_locales",
  "age_ratings",
] as const;

/** `jsonb_to_recordset` column list for rows of `{ id, ...FilterColumns }`. */
export const FILTER_COLUMNS_RECORD =
  "id bigint, steam_app_id bigint, interface_locales text[], audio_locales text[], subtitle_locales text[], age_ratings text[]";

/**
 * The subset of a stored document `filterColumnsOf` reads, built in the
 * database so the backfill does not ship whole payloads: the Steam entries,
 * each language's locale and support type, and the age ratings.
 */
export const FILTER_COLUMNS_SOURCE_SQL = `jsonb_build_object(
  'external_games', (select coalesce(jsonb_agg(e), '[]'::jsonb)
    from jsonb_array_elements(case jsonb_typeof(g.payload->'external_games') when 'array' then g.payload->'external_games' else '[]'::jsonb end) e
    where coalesce(e->'external_game_source'->>'id', e->>'external_game_source') = '1'),
  'language_supports', (select coalesce(jsonb_agg(jsonb_build_object(
      'language', jsonb_build_object('locale', s->'language'->'locale'),
      'language_support_type', jsonb_build_object('name', s->'language_support_type'->'name'))), '[]'::jsonb)
    from jsonb_array_elements(case jsonb_typeof(g.payload->'language_supports') when 'array' then g.payload->'language_supports' else '[]'::jsonb end) s),
  'age_ratings', coalesce(g.payload->'age_ratings', '[]'::jsonb))`;
