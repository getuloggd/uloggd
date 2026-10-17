import {
  GAME_STATUS_IDS,
  keepsToChosenSet,
  type CatalogFilterKey,
  type CatalogSearchFilters,
} from "@/features/catalog/catalog-filter-definitions";
import { ageRatingCodesUpTo } from "@/features/age/age-ratings";
import type { CatalogSort } from "@/features/catalog/catalog-policy";

/**
 * The catalogue search filters as SQL, against `g` (catalog.games) and `s`
 * (catalog.community_signals): the clauses a filtered catalogue page adds to
 * its text match. Shared by the PostgreSQL search and by pages built from
 * another engine's candidates (`browseCandidates`, Qirvox), so a filter means
 * the same thing whoever found the games.
 *
 * One builder per filter in `catalog-filter-definitions.ts`, keyed by the same
 * name: a filter added there without SQL here fails to compile. Every value
 * reaches the query as a parameter, never as text.
 */

/** How each sort orders the catalogue. */
export const SORTS: Record<CatalogSort, string> = {
  popular:
    "coalesce(s.popularity_score,0) desc,g.catalog_relevance_score desc,g.first_release_date desc nulls last",
  // uloggd's own trend, then its popularity for the many games with none.
  trending:
    "coalesce(s.trending_score,0) desc,coalesce(s.popularity_score,0) desc,g.catalog_relevance_score desc",
  rating: "s.weighted_rating desc nulls last,coalesce(s.rating_count,0) desc",
  // Most rated on uloggd: how many people gave it a score here.
  votes:
    "coalesce(s.rating_count,0) desc,s.weighted_rating desc nulls last,g.catalog_relevance_score desc",
  newest: "g.first_release_date desc nulls last",
  oldest: "g.first_release_date asc nulls last",
  hype: "coalesce(s.wishlist_count,0) desc,coalesce(s.trending_score,0) desc,g.first_release_date asc",
  name: "g.name asc",
};

type Parameter = (value: unknown) => string;
type Context = {
  f: CatalogSearchFilters;
  p: Parameter;
  /** Today at 00:00 UTC, in seconds, as release dates are stored. */
  today: number;
};
type Clause = (context: Context) => string | null;

const DAY = 86400;

/** Only positive whole numbers reach an id filter, at most 24. */
const safeIds = (ids: number[]) =>
  [...new Set(ids)]
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .slice(0, 24);

const overlap =
  (column: string, key: CatalogFilterKey, all?: "genresMode" | "themesMode") =>
  ({ f, p }: Context) => {
    const ids = safeIds(f[key] as number[]);
    if (!ids.length) return null;
    return `g.${column} ${all && f[all] === "all" ? "@>" : "&&"} ${p(ids)}::integer[]`;
  };

const languages =
  (columns: string[], key: CatalogFilterKey) =>
  ({ f, p }: Context) => {
    const tags = f[key] as string[];
    if (!tags.length) return null;
    const wanted = p(tags);
    return `(${columns.map((column) => `g.${column} && ${wanted}::text[]`).join(" or ")})`;
  };

/**
 * The viewer's own games. Without the sets (no signed-in viewer, or a caller
 * that did not read them) the filter matches nothing: fail closed.
 */
const viewer =
  (
    key: CatalogFilterKey,
    set: keyof NonNullable<CatalogSearchFilters["viewer"]>,
    include: boolean,
  ) =>
  ({ f, p }: Context) => {
    if (f[key] !== true) return null;
    if (!f.viewer) return "false";
    const ids = [...new Set(f.viewer[set])].filter(
      (id) => Number.isSafeInteger(id) && id > 0,
    );
    if (include)
      return ids.length ? `g.id = any(${p(ids)}::bigint[])` : "false";
    return ids.length ? `not (g.id = any(${p(ids)}::bigint[]))` : null;
  };

const CLAUSES: Record<CatalogFilterKey, Clause> = {
  genres: overlap("genre_ids", "genres", "genresMode"),
  genresMode: () => null, // read by genres
  platforms: overlap("platform_ids", "platforms"),
  themes: overlap("theme_ids", "themes", "themesMode"),
  themesMode: () => null, // read by themes
  modes: overlap("mode_ids", "modes"),
  perspectives: overlap("perspective_ids", "perspectives"),
  publishers: overlap("company_ids", "publishers"),
  franchises: overlap("franchise_ids", "franchises"),
  collections: overlap("collection_ids", "collections"),
  // Types are applied with the browse default below.
  types: () => null,
  // Engines travel by name in links; the ids come from the lookup table, so
  // the indexed engine_ids answers instead of every candidate's payload.
  engines: ({ f, p }) =>
    f.engines.length
      ? `g.engine_ids && array(select e.id from catalog.entities e where e.kind='game_engines' and e.name=any(${p(f.engines)}::text[]))`
      : null,
  publisherRole: ({ f, p }) => {
    const ids = safeIds(f.publishers);
    if (!ids.length || f.publisherRole === "any") return null;
    return `exists(select 1 from jsonb_array_elements(coalesce(g.payload->'involved_companies','[]')) c where (c->'company'->>'id')::integer=any(${p(ids)}::integer[]) and c->>'${f.publisherRole === "publisher" ? "publisher" : "developer"}'='true')`;
  },
  releaseStatus: ({ f, p, today }) =>
    f.releaseStatus === "released"
      ? `g.first_release_date<=${p(today)}`
      : f.releaseStatus === "upcoming"
        ? `g.first_release_date>${p(today)}`
        : null,
  releasePeriod: ({ f, p, today }) => {
    const date = new Date(today * 1000);
    const year = date.getUTCFullYear();
    switch (f.releasePeriod) {
      case "last-30-days":
        return `g.first_release_date between ${p(today - 30 * DAY)} and ${p(today + DAY - 1)}`;
      case "last-90-days":
        return `g.first_release_date between ${p(today - 90 * DAY)} and ${p(today + DAY - 1)}`;
      case "this-year":
        return `g.first_release_date>=${p(Date.UTC(year, 0, 1) / 1000)} and g.first_release_date<${p(Date.UTC(year + 1, 0, 1) / 1000)}`;
      case "next-3-months":
        return `g.first_release_date>${p(today)} and g.first_release_date<${p(Date.UTC(year, date.getUTCMonth() + 3, date.getUTCDate() + 1) / 1000)}`;
      default:
        return null;
    }
  },
  yearFrom: ({ f, p }) =>
    f.yearFrom
      ? `g.first_release_date>=${p(Date.UTC(f.yearFrom, 0, 1) / 1000)}`
      : null,
  yearTo: ({ f, p }) =>
    f.yearTo
      ? `g.first_release_date<${p(Date.UTC(f.yearTo + 1, 0, 1) / 1000)}`
      : null,
  statuses: ({ f, p }) =>
    f.statuses.length
      ? `g.status=any(${p(f.statuses.map((status) => GAME_STATUS_IDS[status]))}::integer[])`
      : null,
  hideCancelled: ({ f }) =>
    f.hideCancelled ? "coalesce(g.status,0) not in (6,7)" : null,
  // Read by the browse floor below; its tier is never shown.
  includeObscure: () => null,
  // Playable now, by the registry the discovery job keeps. The array form
  // keeps the plan on the eighty or so ids.
  demo: ({ f }) =>
    f.demo
      ? "g.id = any(array(select e.game_id from catalog.game_embeds e where e.provider='spawnd' and e.status='active' and e.playable and e.game_id is not null))"
      : null,
  onSteam: ({ f }) => (f.onSteam ? "g.steam_app_id is not null" : null),
  languages: languages(
    ["interface_locales", "audio_locales", "subtitle_locales"],
    "languages",
  ),
  interfaceLanguages: languages(["interface_locales"], "interfaceLanguages"),
  audioLanguages: languages(["audio_locales"], "audioLanguages"),
  subtitleLanguages: languages(["subtitle_locales"], "subtitleLanguages"),
  ageRating: ({ f, p }) => {
    if (!f.ageRating) return null;
    const [board, rating] = f.ageRating.toLowerCase().split(":");
    const codes = ageRatingCodesUpTo(board, rating);
    return codes.length ? `g.age_ratings && ${p(codes)}::text[]` : "false";
  },
  // IGDB's main-story estimate ("hastily"), shown on the game page as such.
  hoursMin: ({ f, p }) =>
    f.hoursMin !== null
      ? `exists(select 1 from catalog.external_game_durations d where d.game_id=g.id and d.source='igdb' and d.hastily_seconds>=${p(f.hoursMin * 3600)})`
      : null,
  hoursMax: ({ f, p }) =>
    f.hoursMax !== null
      ? `exists(select 1 from catalog.external_game_durations d where d.game_id=g.id and d.source='igdb' and d.hastily_seconds>0 and d.hastily_seconds<=${p(f.hoursMax * 3600)})`
      : null,
  // Community filters read uloggd's own signals.
  ratedOnly: ({ f }) => (f.ratedOnly ? "coalesce(s.rating_count,0)>0" : null),
  reviewedOnly: ({ f }) =>
    f.reviewedOnly ? "coalesce(s.review_count,0)>0" : null,
  anticipatedOnly: ({ f, p, today }) =>
    f.anticipatedOnly || f.sort === "hype"
      ? `g.first_release_date>${p(today)} and (coalesce(s.wishlist_count,0)>0 or g.catalog_relevance_tier=3)`
      : null,
  ratingMin: ({ f, p }) =>
    f.ratingMin !== null ? `s.weighted_rating>=${p(f.ratingMin)}` : null,
  ratingCountMin: ({ f, p }) =>
    f.ratingCountMin !== null
      ? `coalesce(s.rating_count,0)>=${p(f.ratingCountMin)}`
      : f.sort === "rating"
        ? "coalesce(s.rating_count,0)>=3"
        : null,
  libraryCountMin: ({ f, p }) =>
    f.libraryCountMin !== null
      ? `coalesce(s.library_count,0)>=${p(f.libraryCountMin)}`
      : null,
  played: viewer("played", "played", true),
  inLibrary: viewer("inLibrary", "library", true),
  wishlist: viewer("wishlist", "wishlist", true),
  unplayed: viewer("unplayed", "played", false),
  hideIgnored: viewer("hideIgnored", "ignored", false),
};

/**
 * Every clause the filters add. A browse with no query also keeps to the
 * visible catalogue: normal and established games, obscure ones too when
 * asked, and any tier for a set somebody chose game by game (spawnd's demos,
 * the viewer's own games), so a demo or a game you played is never hidden
 * for being little known.
 */
export function filterClauses(
  f: CatalogSearchFilters,
  parameter: Parameter,
  hasQuery: boolean,
) {
  const context: Context = {
    f,
    p: parameter,
    today: Math.floor(Date.now() / 86400000) * 86400,
  };
  const clauses = ["g.cover_image_id is not null"];
  // A type chosen in the filters always applies. Without one, browsing
  // shows main games, remakes and remasters; a typed name shows what the
  // search found, as the search box does. The default was invisible (no type
  // shows as selected) and hid the very game typed when the catalogue files
  // it as a port or an expansion: "persona 4 golden" lost Persona 4 Golden.
  if (f.types.length || !hasQuery)
    clauses.push(
      `coalesce(g.category,0)=any(${parameter(f.types.length ? f.types : [0, 8, 9])}::integer[])`,
    );
  for (const clause of Object.values(CLAUSES)) {
    const sql = clause(context);
    if (sql) clauses.push(sql);
  }
  if (!hasQuery) {
    if (!keepsToChosenSet(f))
      clauses.push(
        f.includeObscure
          ? "g.catalog_relevance_tier>=1"
          : "g.catalog_relevance_tier>=2",
      );
  }
  return clauses;
}
