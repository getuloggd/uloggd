import { languageTag } from "./catalog-languages";
import type { UiLang } from "@/shared/i18n/ui-text";
import {
  AGE_RATING_BOARDS,
  AGE_RATING_SCALES,
  type AgeRatingBoard,
} from "@/features/age/age-ratings";
import {
  CATALOG_FILTER_LIMIT,
  CATALOG_HOURS_MAX,
  CATALOG_LANGUAGE_LIMIT,
  CATALOG_LIBRARIES_MAX,
  CATALOG_YEAR_MAX,
  CATALOG_YEAR_MIN,
  type CatalogSort,
} from "./catalog-policy";

/**
 * Every catalogue search filter, described once.
 *
 * A filter used to be written out in six places (the URL reader and writer,
 * the type, the SQL, the page's draft and chips, the test catalogue and the
 * API reference), so every new one touched all six and any of them could
 * disagree. Each one is described here, once: its address parameter, kind,
 * bounds, default and labels. The reader and writer, the active count and
 * the API reference rows are derived from this list; the SQL
 * (`catalog-postgres/filter-clauses.ts`) and the test catalogue
 * (`igdb-e2e.ts`) are tables keyed by `key`, so the compiler refuses a filter
 * either of them forgot.
 *
 * Pure and serialisable: the page imports it as well as the server.
 */

/** Order is [pt-BR, en, es], as everywhere else. */
export type Text = readonly [string, string, string];

/**
 * A signed-in viewer's own games, by state, read from the main database as
 * that viewer (`data-guardian`'s reader). Only the server sets it, never a
 * URL; a request that carries it is personal and is never cached publicly.
 */
export type CatalogViewerSets = {
  played: number[];
  library: number[];
  wishlist: number[];
  ignored: number[];
};

export type GameStatusFilter = "early_access" | "alpha" | "beta";
export type ReleasePeriod =
  "any" | "last-30-days" | "last-90-days" | "this-year" | "next-3-months";

export type CatalogSearchFilters = {
  query: string;
  genres: number[];
  /** "all": every chosen genre; "any": at least one. */
  genresMode: "any" | "all";
  platforms: number[];
  themes: number[];
  themesMode: "any" | "all";
  modes: number[];
  /** Human-readable names keep shared search URLs understandable. */
  engines: string[];
  types: number[];
  perspectives: number[];
  publishers: number[];
  /** Narrows a selected company to one role; "any" keeps both. */
  publisherRole: "any" | "publisher" | "developer";
  franchises: number[];
  /** IGDB collections, which the site calls series. */
  collections: number[];
  releaseStatus: "all" | "released" | "upcoming";
  releasePeriod: ReleasePeriod;
  yearFrom: number | null;
  yearTo: number | null;
  statuses: GameStatusFilter[];
  hideCancelled: boolean;
  /** Obscure games join a browse; their tier is never shown. */
  includeObscure: boolean;
  /** Playable spawnd demos only. */
  demo: boolean;
  onSteam: boolean;
  /** In any of interface, audio or subtitles. */
  languages: string[];
  interfaceLanguages: string[];
  audioLanguages: string[];
  subtitleLanguages: string[];
  /** A stored code (`CLASS_IND:12`): that board's ratings up to this one. */
  ageRating: string | null;
  /** IGDB's main-story time to beat, in hours. */
  hoursMin: number | null;
  hoursMax: number | null;
  ratedOnly: boolean;
  anticipatedOnly: boolean;
  reviewedOnly: boolean;
  ratingMin: number | null;
  ratingCountMin: number | null;
  libraryCountMin: number | null;
  played: boolean;
  inLibrary: boolean;
  unplayed: boolean;
  wishlist: boolean;
  hideIgnored: boolean;
  sort: CatalogSort;
  page: number;
  /** Server only; see CatalogViewerSets. */
  viewer?: CatalogViewerSets;
};

export type CatalogFilterKey = Exclude<
  keyof CatalogSearchFilters,
  "query" | "sort" | "page" | "viewer"
>;

export type CatalogFilterGroup =
  | "platform"
  | "genre"
  | "language"
  | "companies"
  | "community"
  | "advanced"
  | "viewer";

type Choice<V extends string = string> = { value: V; label: Text };

type Meta = {
  param: string;
  group: CatalogFilterGroup;
  label: Text;
  /** What the API reference says about the parameter. */
  api: Text;
  /** A toggle on the toolbar, outside the drawer. */
  quick?: boolean;
  /**
   * Only part of the catalogue carries it. The drawer used to say "onde
   * informado" beside such a filter; the owner found the pills noise
   * (2026-10-19), so nothing is shown.
   */
  partial?: boolean;
  /** Whose data it is, when that is not uloggd's own catalogue. */
  source?: "igdb" | "spawnd";
  /**
   * The viewer's own games: the site offers it only when signed in, and the
   * API only to a session or an app holding library.read.
   */
  viewer?: boolean;
  /** Means nothing without this other filter, so it is dropped without it. */
  with?: CatalogFilterKey;
};

type KeysOf<T> = {
  [K in CatalogFilterKey]: CatalogSearchFilters[K] extends T ? K : never;
}[CatalogFilterKey];

export type CatalogFilterDefinition = Meta &
  (
    | { key: KeysOf<number[]>; kind: "ids" }
    | { key: KeysOf<string[]>; kind: "names" }
    | { key: KeysOf<string[]>; kind: "languages" }
    | { key: "statuses"; kind: "tokens"; values: readonly Choice[] }
    | { key: KeysOf<boolean>; kind: "flag" }
    | {
        key: KeysOf<string>;
        kind: "choice";
        values: readonly Choice[];
        fallback: string;
      }
    | { key: KeysOf<number | null>; kind: "number"; min: number; max: number }
    | { key: "ageRating"; kind: "age" }
  );

const ANY_ALL = [
  { value: "any", label: ["Qualquer um", "Any of them", "Cualquiera"] },
  { value: "all", label: ["Todos", "All of them", "Todos"] },
] as const satisfies readonly Choice[];

const LANGUAGE_NOTE = (where: Text): Text => [
  `Até ${CATALOG_LANGUAGE_LIMIT} idiomas separados por vírgula (pt, pt-BR, en-US) ${where[0]}. pt encontra pt-BR e pt-PT. Só onde o IGDB informa.`,
  `Up to ${CATALOG_LANGUAGE_LIMIT} comma-separated languages (pt, pt-BR, en-US) ${where[1]}. pt finds pt-BR and pt-PT. Only where IGDB says.`,
  `Hasta ${CATALOG_LANGUAGE_LIMIT} idiomas separados por coma (pt, pt-BR, en-US) ${where[2]}. pt encuentra pt-BR y pt-PT. Solo donde IGDB lo informa.`,
];

const IDS_NOTE = (what: Text): Text => [
  `Ids do IGDB de ${what[0]}, separados por vírgula, até ${CATALOG_FILTER_LIMIT}.`,
  `Comma-separated IGDB ${what[1]} ids, up to ${CATALOG_FILTER_LIMIT}.`,
  `Ids de IGDB de ${what[2]}, separados por coma, hasta ${CATALOG_FILTER_LIMIT}.`,
];

// What `/api/v1/games` answers is decided there; this only says it.
const VIEWER_NOTE = (what: Text): Text => [
  `1 para ${what[0]}. Só com sessão, ou com uma chave com library.read: sem nenhuma das duas a resposta é 401 unauthorized, e uma chave sem library.read recebe 403 insufficient_scope.`,
  `1 for ${what[1]}. Only with a session, or a key holding library.read: with neither the answer is 401 unauthorized, and a key without library.read gets 403 insufficient_scope.`,
  `1 para ${what[2]}. Solo con sesión, o con una llave con library.read: sin ninguna de las dos la respuesta es 401 unauthorized, y una llave sin library.read recibe 403 insufficient_scope.`,
];

/** Every filter, in the order the drawer groups them. */
export const CATALOG_FILTERS = [
  // ── Platform and release ──────────────────────────────────────────────
  {
    key: "platforms",
    kind: "ids",
    param: "platforms",
    group: "platform",
    label: ["Plataformas", "Platforms", "Plataformas"],
    api: IDS_NOTE(["plataformas", "platform", "plataformas"]),
  },
  {
    key: "releaseStatus",
    kind: "choice",
    param: "release",
    group: "platform",
    quick: true,
    label: [
      "Situação de lançamento",
      "Release status",
      "Estado de lanzamiento",
    ],
    values: [
      { value: "all", label: ["Todos", "All", "Todos"] },
      { value: "released", label: ["Lançados", "Released", "Lanzados"] },
      {
        value: "upcoming",
        label: ["Em breve", "Coming soon", "Próximamente"],
      },
    ],
    fallback: "all",
    api: [
      "released ou upcoming. Padrão: todos.",
      "released or upcoming. Defaults to both.",
      "released o upcoming. Por defecto: todos.",
    ],
  },
  {
    key: "releasePeriod",
    kind: "choice",
    param: "period",
    group: "platform",
    label: [
      "Período de lançamento",
      "Release window",
      "Periodo de lanzamiento",
    ],
    values: [
      { value: "any", label: ["Qualquer data", "Any date", "Cualquier fecha"] },
      {
        value: "last-30-days",
        label: ["Últimos 30 dias", "Last 30 days", "Últimos 30 días"],
      },
      {
        value: "last-90-days",
        label: ["Últimos 90 dias", "Last 90 days", "Últimos 90 días"],
      },
      { value: "this-year", label: ["Este ano", "This year", "Este año"] },
      {
        value: "next-3-months",
        label: ["Próximos 3 meses", "Next 3 months", "Próximos 3 meses"],
      },
    ],
    fallback: "any",
    api: [
      "last-30-days, last-90-days, this-year ou next-3-months, contados a partir de hoje (UTC).",
      "last-30-days, last-90-days, this-year or next-3-months, counted from today (UTC).",
      "last-30-days, last-90-days, this-year o next-3-months, contados desde hoy (UTC).",
    ],
  },
  {
    key: "yearFrom",
    kind: "number",
    param: "yearFrom",
    group: "platform",
    min: CATALOG_YEAR_MIN,
    max: CATALOG_YEAR_MAX,
    label: ["Lançado a partir de", "Released from", "Lanzado desde"],
    api: [
      `Primeiro ano de lançamento, de ${CATALOG_YEAR_MIN} a ${CATALOG_YEAR_MAX}.`,
      `First release year, ${CATALOG_YEAR_MIN} to ${CATALOG_YEAR_MAX}.`,
      `Primer año de lanzamiento, de ${CATALOG_YEAR_MIN} a ${CATALOG_YEAR_MAX}.`,
    ],
  },
  {
    key: "yearTo",
    kind: "number",
    param: "yearTo",
    group: "platform",
    min: CATALOG_YEAR_MIN,
    max: CATALOG_YEAR_MAX,
    label: ["Lançado até", "Released until", "Lanzado hasta"],
    api: [
      `Último ano de lançamento, de ${CATALOG_YEAR_MIN} a ${CATALOG_YEAR_MAX}.`,
      `Last release year, ${CATALOG_YEAR_MIN} to ${CATALOG_YEAR_MAX}.`,
      `Último año de lanzamiento, de ${CATALOG_YEAR_MIN} a ${CATALOG_YEAR_MAX}.`,
    ],
  },
  {
    key: "demo",
    kind: "flag",
    param: "demo",
    group: "platform",
    quick: true,
    source: "spawnd",
    label: ["Demos", "Demos", "Demos"],
    api: [
      "1 para só jogos com uma demo jogável agora no spawnd.",
      "1 for games with a demo playable on spawnd now.",
      "1 para solo juegos con una demo jugable ahora en spawnd.",
    ],
  },
  {
    key: "onSteam",
    kind: "flag",
    param: "steam",
    group: "platform",
    partial: true,
    label: ["Na Steam", "On Steam", "En Steam"],
    api: [
      "1 para só jogos que o IGDB liga a uma página da Steam.",
      "1 for games IGDB links to a Steam page.",
      "1 para solo juegos que IGDB enlaza con una página de Steam.",
    ],
  },
  // ── Genre and style ───────────────────────────────────────────────────
  {
    key: "genres",
    kind: "ids",
    param: "genres",
    group: "genre",
    label: ["Gêneros", "Genres", "Géneros"],
    api: IDS_NOTE(["gêneros", "genre", "géneros"]),
  },
  {
    key: "genresMode",
    kind: "choice",
    param: "genresMode",
    group: "genre",
    with: "genres",
    label: ["Combinar gêneros", "Match genres", "Combinar géneros"],
    values: ANY_ALL,
    fallback: "any",
    api: [
      "Com genres: all exige todos; padrão any, qualquer um.",
      "With genres: all requires every one; defaults to any.",
      "Con genres: all exige todos; por defecto any, cualquiera.",
    ],
  },
  {
    key: "themes",
    kind: "ids",
    param: "themes",
    group: "genre",
    label: ["Temas", "Themes", "Temas"],
    api: IDS_NOTE(["temas", "theme", "temas"]),
  },
  {
    key: "themesMode",
    kind: "choice",
    param: "themesMode",
    group: "genre",
    with: "themes",
    label: ["Combinar temas", "Match themes", "Combinar temas"],
    values: ANY_ALL,
    fallback: "any",
    api: [
      "Com themes: all exige todos; padrão any, qualquer um.",
      "With themes: all requires every one; defaults to any.",
      "Con themes: all exige todos; por defecto any, cualquiera.",
    ],
  },
  {
    key: "modes",
    kind: "ids",
    param: "modes",
    group: "genre",
    label: ["Modos de jogo", "Game modes", "Modos de juego"],
    api: IDS_NOTE(["modos de jogo", "game mode", "modos de juego"]),
  },
  {
    key: "perspectives",
    kind: "ids",
    param: "perspectives",
    group: "genre",
    label: ["Perspectiva", "Perspective", "Perspectiva"],
    api: IDS_NOTE(["perspectivas", "player perspective", "perspectivas"]),
  },
  {
    key: "types",
    kind: "ids",
    param: "types",
    group: "genre",
    label: ["Tipo de conteúdo", "Content type", "Tipo de contenido"],
    api: [
      `Tipos do IGDB separados por vírgula (0 jogo principal, 8 remake, 9 remaster...), até ${CATALOG_FILTER_LIMIT}. Sem busca, o padrão é 0, 8 e 9.`,
      `Comma-separated IGDB game types (0 main game, 8 remake, 9 remaster...), up to ${CATALOG_FILTER_LIMIT}. Browsing without a query defaults to 0, 8 and 9.`,
      `Tipos de IGDB separados por coma (0 juego principal, 8 remake, 9 remaster...), hasta ${CATALOG_FILTER_LIMIT}. Sin búsqueda, por defecto 0, 8 y 9.`,
    ],
  },
  // ── Language and rating ───────────────────────────────────────────────
  {
    key: "languages",
    kind: "languages",
    param: "language",
    group: "language",
    partial: true,
    source: "igdb",
    label: ["Idioma", "Language", "Idioma"],
    api: LANGUAGE_NOTE([
      "na interface, no áudio ou nas legendas",
      "in the interface, audio or subtitles",
      "en la interfaz, el audio o los subtítulos",
    ]),
  },
  {
    key: "interfaceLanguages",
    kind: "languages",
    param: "interface",
    group: "language",
    partial: true,
    source: "igdb",
    label: ["Interface", "Interface", "Interfaz"],
    api: LANGUAGE_NOTE(["na interface", "in the interface", "en la interfaz"]),
  },
  {
    key: "audioLanguages",
    kind: "languages",
    param: "audio",
    group: "language",
    partial: true,
    source: "igdb",
    label: ["Áudio", "Audio", "Audio"],
    api: LANGUAGE_NOTE(["no áudio", "in the audio", "en el audio"]),
  },
  {
    key: "subtitleLanguages",
    kind: "languages",
    param: "subtitles",
    group: "language",
    partial: true,
    source: "igdb",
    label: ["Legendas", "Subtitles", "Subtítulos"],
    api: LANGUAGE_NOTE([
      "nas legendas",
      "in the subtitles",
      "en los subtítulos",
    ]),
  },
  {
    key: "ageRating",
    kind: "age",
    param: "age",
    group: "language",
    partial: true,
    source: "igdb",
    label: [
      "Classificação indicativa até",
      "Age rating up to",
      "Clasificación por edad hasta",
    ],
    api: [
      `Órgão e classificação: ${AGE_RATING_BOARDS.join(", ")}, um hífen e o degrau (class_ind-12, pegi-16, esrb-t). Jogos com classificação desse órgão até esse degrau; só onde o IGDB informa.`,
      `Board and rating: ${AGE_RATING_BOARDS.join(", ")}, a hyphen and the step (class_ind-12, pegi-16, esrb-t). Games rated by that board up to that step; only where IGDB says.`,
      `Organismo y clasificación: ${AGE_RATING_BOARDS.join(", ")}, un guion y el escalón (class_ind-12, pegi-16, esrb-t). Juegos clasificados por ese organismo hasta ese escalón; solo donde IGDB lo informa.`,
    ],
  },
  // ── Companies and series ──────────────────────────────────────────────
  {
    key: "publishers",
    kind: "ids",
    param: "publishers",
    group: "companies",
    label: ["Empresa", "Company", "Empresa"],
    api: IDS_NOTE(["empresas", "company", "empresas"]),
  },
  {
    key: "publisherRole",
    kind: "choice",
    param: "role",
    group: "companies",
    with: "publishers",
    label: ["Papel da empresa", "Company role", "Papel de la empresa"],
    values: [
      {
        value: "any",
        label: ["Qualquer papel", "Any role", "Cualquier papel"],
      },
      { value: "publisher", label: ["Publicadora", "Publisher", "Editora"] },
      {
        value: "developer",
        label: ["Desenvolvedora", "Developer", "Desarrolladora"],
      },
    ],
    fallback: "any",
    api: [
      "Com publishers: publisher ou developer. Padrão: qualquer um.",
      "With publishers: publisher or developer. Defaults to either.",
      "Con publishers: publisher o developer. Por defecto: cualquiera.",
    ],
  },
  {
    key: "engines",
    kind: "names",
    param: "engines",
    group: "companies",
    // "Engine" in Portuguese too, as the rest of the site and the page's own
    // heading say it.
    label: ["Engine", "Engine", "Motor"],
    api: [
      `Nomes de motores separados por vírgula, até ${CATALOG_FILTER_LIMIT}.`,
      `Comma-separated engine names, up to ${CATALOG_FILTER_LIMIT}.`,
      `Nombres de motores separados por coma, hasta ${CATALOG_FILTER_LIMIT}.`,
    ],
  },
  {
    key: "franchises",
    kind: "ids",
    param: "franchises",
    group: "companies",
    label: ["Franquias", "Franchises", "Franquicias"],
    api: IDS_NOTE(["franquias", "franchise", "franquicias"]),
  },
  {
    key: "collections",
    kind: "ids",
    param: "series",
    group: "companies",
    label: ["Séries", "Series", "Series"],
    api: IDS_NOTE([
      "séries (collections)",
      "series (collection)",
      "series (collections)",
    ]),
  },
  // ── Community ─────────────────────────────────────────────────────────
  {
    key: "ratedOnly",
    kind: "flag",
    param: "rated",
    group: "community",
    label: [
      "Só com nota no uloggd",
      "Rated on uloggd only",
      "Solo con nota en uloggd",
    ],
    api: [
      "1 para só jogos com nota no uloggd.",
      "1 for games rated on uloggd only.",
      "1 para solo juegos con nota en uloggd.",
    ],
  },
  {
    key: "reviewedOnly",
    kind: "flag",
    param: "reviewed",
    group: "community",
    label: [
      "Com análises no uloggd",
      "Reviewed on uloggd",
      "Con reseñas en uloggd",
    ],
    api: [
      "1 para só jogos com alguma análise no uloggd.",
      "1 for games with at least one review on uloggd.",
      "1 para solo juegos con alguna reseña en uloggd.",
    ],
  },
  {
    key: "anticipatedOnly",
    kind: "flag",
    param: "anticipated",
    group: "community",
    label: ["Só aguardados", "Anticipated only", "Solo esperados"],
    api: [
      "1 para só jogos ainda não lançados que alguém aguarda.",
      "1 for unreleased games somebody is waiting for.",
      "1 para solo juegos aún no lanzados que alguien espera.",
    ],
  },
  {
    key: "ratingMin",
    kind: "number",
    param: "rating",
    group: "community",
    min: 0,
    max: 100,
    label: [
      "Nota mínima no uloggd",
      "Minimum uloggd score",
      "Nota mínima en uloggd",
    ],
    api: [
      "Nota mínima no uloggd, de 0 a 100.",
      "Minimum uloggd score, 0 to 100.",
      "Nota mínima en uloggd, de 0 a 100.",
    ],
  },
  {
    key: "ratingCountMin",
    kind: "number",
    param: "votes",
    group: "community",
    min: 0,
    max: 10_000_000,
    label: [
      "Mínimo de notas no uloggd",
      "Minimum uloggd ratings",
      "Mínimo de notas en uloggd",
    ],
    api: [
      "Mínimo de notas no uloggd.",
      "Minimum number of uloggd ratings.",
      "Mínimo de notas en uloggd.",
    ],
  },
  {
    key: "libraryCountMin",
    kind: "number",
    param: "libraries",
    group: "community",
    min: 1,
    max: CATALOG_LIBRARIES_MAX,
    label: [
      "Em pelo menos N bibliotecas",
      "In at least N libraries",
      "En al menos N bibliotecas",
    ],
    api: [
      `Mínimo de pessoas com o jogo na biblioteca no uloggd, de 1 a ${CATALOG_LIBRARIES_MAX}.`,
      `Minimum number of people with the game in their uloggd library, 1 to ${CATALOG_LIBRARIES_MAX}.`,
      `Mínimo de personas con el juego en su biblioteca de uloggd, de 1 a ${CATALOG_LIBRARIES_MAX}.`,
    ],
  },
  // ── Advanced ──────────────────────────────────────────────────────────
  {
    key: "statuses",
    kind: "tokens",
    param: "status",
    group: "advanced",
    partial: true,
    source: "igdb",
    label: ["Estado do jogo", "Game status", "Estado del juego"],
    values: [
      {
        value: "early_access",
        label: ["Acesso antecipado", "Early access", "Acceso anticipado"],
      },
      { value: "beta", label: ["Beta", "Beta", "Beta"] },
      { value: "alpha", label: ["Alfa", "Alpha", "Alfa"] },
    ],
    api: [
      "early_access, beta ou alpha, separados por vírgula: qualquer um deles, como o IGDB informa.",
      "early_access, beta or alpha, comma-separated: any of them, as IGDB says.",
      "early_access, beta o alpha, separados por coma: cualquiera, como lo informa IGDB.",
    ],
  },
  {
    key: "hideCancelled",
    kind: "flag",
    param: "hideCancelled",
    group: "advanced",
    label: [
      "Ocultar cancelados e rumores",
      "Hide cancelled and rumored",
      "Ocultar cancelados y rumores",
    ],
    api: [
      "1 para deixar de fora jogos que o IGDB dá como cancelados ou rumores.",
      "1 to leave out games IGDB lists as cancelled or rumored.",
      "1 para dejar fuera juegos que IGDB da como cancelados o rumores.",
    ],
  },
  {
    key: "hoursMin",
    kind: "number",
    param: "hoursMin",
    group: "advanced",
    min: 1,
    max: CATALOG_HOURS_MAX,
    partial: true,
    source: "igdb",
    label: ["Campanha a partir de", "Main story from", "Campaña desde"],
    api: [
      `Horas da campanha segundo a estimativa do IGDB, no mínimo (1 a ${CATALOG_HOURS_MAX}). Só onde o IGDB informa.`,
      `IGDB's estimated main-story hours, at least (1 to ${CATALOG_HOURS_MAX}). Only where IGDB says.`,
      `Horas de campaña según la estimación de IGDB, como mínimo (1 a ${CATALOG_HOURS_MAX}). Solo donde IGDB lo informa.`,
    ],
  },
  {
    key: "hoursMax",
    kind: "number",
    param: "hoursMax",
    group: "advanced",
    min: 1,
    max: CATALOG_HOURS_MAX,
    partial: true,
    source: "igdb",
    label: ["Campanha até", "Main story up to", "Campaña hasta"],
    api: [
      `Horas da campanha segundo a estimativa do IGDB, no máximo (1 a ${CATALOG_HOURS_MAX}). Só onde o IGDB informa.`,
      `IGDB's estimated main-story hours, at most (1 to ${CATALOG_HOURS_MAX}). Only where IGDB says.`,
      `Horas de campaña según la estimación de IGDB, como máximo (1 a ${CATALOG_HOURS_MAX}). Solo donde IGDB lo informa.`,
    ],
  },
  {
    key: "includeObscure",
    kind: "flag",
    param: "obscure",
    group: "advanced",
    label: [
      "Incluir jogos pouco conhecidos",
      "Include lesser-known games",
      "Incluir juegos poco conocidos",
    ],
    api: [
      "1 para incluir jogos pouco conhecidos ao navegar sem busca.",
      "1 to include lesser-known games when browsing without a query.",
      "1 para incluir juegos poco conocidos al navegar sin búsqueda.",
    ],
  },
  // ── The viewer's own games ────────────────────────────────────────────
  {
    key: "played",
    kind: "flag",
    param: "played",
    group: "viewer",
    quick: true,
    viewer: true,
    label: ["Jogados", "Played", "Jugados"],
    api: VIEWER_NOTE([
      "só jogos que você jogou",
      "games you played only",
      "solo juegos que jugaste",
    ]),
  },
  {
    key: "inLibrary",
    kind: "flag",
    param: "library",
    group: "viewer",
    quick: true,
    viewer: true,
    label: ["Na biblioteca", "In my library", "En mi biblioteca"],
    api: VIEWER_NOTE([
      "só jogos na sua biblioteca",
      "games in your library only",
      "solo juegos en tu biblioteca",
    ]),
  },
  {
    key: "unplayed",
    kind: "flag",
    param: "unplayed",
    group: "viewer",
    quick: true,
    viewer: true,
    label: ["Não jogados", "Not played", "No jugados"],
    api: VIEWER_NOTE([
      "deixar de fora os jogos que você jogou",
      "leaving out the games you played",
      "dejar fuera los juegos que jugaste",
    ]),
  },
  {
    key: "wishlist",
    kind: "flag",
    param: "wishlist",
    group: "viewer",
    viewer: true,
    label: ["Na lista de desejos", "On my wishlist", "En mi lista de deseos"],
    api: VIEWER_NOTE([
      "só jogos na sua lista de desejos",
      "games on your wishlist only",
      "solo juegos en tu lista de deseos",
    ]),
  },
  {
    key: "hideIgnored",
    kind: "flag",
    param: "hideIgnored",
    group: "viewer",
    viewer: true,
    label: ["Ocultar ignorados", "Hide ignored", "Ocultar ignorados"],
    api: VIEWER_NOTE([
      "deixar de fora os jogos que você ignorou",
      "leaving out the games you ignored",
      "dejar fuera los juegos que ignoraste",
    ]),
  },
] as const satisfies readonly CatalogFilterDefinition[];

// Every filter field has exactly one definition: a field added to the type
// without one fails to compile here.
type Defined = (typeof CATALOG_FILTERS)[number]["key"];
type Undefined = Exclude<CatalogFilterKey, Defined>;
const everyFilterDefined: [Undefined] extends [never] ? true : Undefined = true;
void everyFilterDefined;

/** The drawer's sections, in order. */
export const CATALOG_FILTER_GROUPS: readonly {
  group: CatalogFilterGroup;
  label: Text;
}[] = [
  {
    group: "platform",
    label: [
      "Plataforma e lançamento",
      "Platform and release",
      "Plataforma y lanzamiento",
    ],
  },
  {
    group: "genre",
    label: ["Gênero e estilo", "Genre and style", "Género y estilo"],
  },
  {
    group: "language",
    label: [
      "Idioma e classificação",
      "Language and rating",
      "Idioma y clasificación",
    ],
  },
  {
    group: "companies",
    label: ["Empresas e séries", "Companies and series", "Empresas y series"],
  },
  { group: "community", label: ["Comunidade", "Community", "Comunidad"] },
  { group: "advanced", label: ["Avançado", "Advanced", "Avanzado"] },
  {
    group: "viewer",
    label: ["Sua biblioteca", "Your library", "Tu biblioteca"],
  },
];

/** Said beside IGDB's time to beat, which is IGDB's and not uloggd's. */
export const CATALOG_IGDB_ESTIMATE_NOTE: Text = [
  "estimativa do IGDB",
  "IGDB's estimate",
  "estimación de IGDB",
];

export const CATALOG_SORT_LABELS: Record<CatalogSort, Text> = {
  popular: ["Mais populares", "Most popular", "Más populares"],
  trending: ["Em alta", "Trending", "En tendencia"],
  rating: [
    "Melhor nota no uloggd",
    "Highest uloggd score",
    "Mejor nota en uloggd",
  ],
  votes: ["Mais avaliados", "Most rated", "Más valorados"],
  newest: ["Mais recentes", "Newest", "Más recientes"],
  oldest: ["Mais antigos", "Oldest", "Más antiguos"],
  hype: ["Mais aguardados", "Most anticipated", "Más esperados"],
  name: ["Nome A–Z", "Name A–Z", "Nombre A–Z"],
};

/**
 * The board whose scale the age filter offers first, by the reader's
 * language: Brazil's ClassInd for pt-BR, ESRB for English, PEGI for Spanish.
 * Any board can still be chosen; the locale only picks the first one shown.
 */
export const AGE_BOARD_BY_LANG: Record<UiLang, AgeRatingBoard> = {
  "pt-BR": "class_ind",
  en: "esrb",
  es: "pegi",
};

/** IGDB `game_status` ids behind each status the filter offers. */
export const GAME_STATUS_IDS: Record<GameStatusFilter, number> = {
  alpha: 2,
  beta: 3,
  early_access: 4,
};

// ── Values, as an address carries them ──────────────────────────────────

export type CatalogFilter = (typeof CATALOG_FILTERS)[number];
type Definition = CatalogFilter;

function numberList(value: string | null) {
  return [
    ...new Set(
      (value ?? "")
        .split(",")
        .map(Number)
        .filter((item) => Number.isSafeInteger(item) && item > 0),
    ),
  ].slice(0, CATALOG_FILTER_LIMIT);
}

function nameList(value: string | null) {
  return [
    ...new Set(
      (value ?? "")
        .split(",")
        .map((item) => item.normalize("NFKC").trim())
        .filter((item) => item.length > 0 && item.length <= 80),
    ),
  ].slice(0, CATALOG_FILTER_LIMIT);
}

function languageList(value: string | null) {
  return [
    ...new Set(
      (value ?? "")
        .split(",")
        .map((item) => languageTag(item))
        .filter((item): item is string => item !== null),
    ),
  ].slice(0, CATALOG_LANGUAGE_LIMIT);
}

/** A whole number within bounds, or null: never NaN, a fraction or Infinity. */
export function boundedNumber(
  value: string | null,
  minimum: number,
  maximum: number,
) {
  if (value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum
    ? parsed
    : null;
}

/** The number filters whose values are years. */
const YEAR_FILTERS: ReadonlySet<CatalogFilterKey> = new Set([
  "yearFrom",
  "yearTo",
]);

/**
 * A number filter's value as the interface writes it: a chip, the bounds of
 * a field. A year is written as a year, "2014", never grouped as a quantity
 * is: Portuguese grouped it "2.014" and English "2,014", which is how the
 * chips read "Lançado a partir de 2.014" (2026-10-23). Hours and counts keep
 * their grouping ("10.000 h").
 */
export function filterNumberText(
  key: CatalogFilterKey,
  value: number,
  lang: UiLang,
) {
  return YEAR_FILTERS.has(key) ? String(value) : value.toLocaleString(lang);
}

/** `class_ind-12` in an address, `CLASS_IND:12` in the filters. */
function readAge(value: string | null) {
  const match = /^([a-z_]{3,9})-([a-z0-9_]{1,6})$/.exec(
    (value ?? "").trim().toLowerCase(),
  );
  if (!match) return null;
  const [, board, rating] = match;
  // An own key only: `__proto__` fits the pattern, and on the plain object
  // it names Object.prototype, whose missing `includes` would throw out of
  // every reader of a shared link.
  return Object.hasOwn(AGE_RATING_SCALES, board) &&
    AGE_RATING_SCALES[board as AgeRatingBoard].includes(rating)
    ? `${board.toUpperCase()}:${rating.toUpperCase()}`
    : null;
}

export function writeAgeFilter(code: string) {
  const [board, rating] = code.toLowerCase().split(":");
  return `${board}-${rating}`;
}

/** One filter's value from its address parameter, bounded. */
export function readFilterValue(
  definition: Definition,
  value: string | null,
): unknown {
  switch (definition.kind) {
    case "ids":
      return numberList(value);
    case "names":
      return nameList(value);
    case "languages":
      return languageList(value);
    case "tokens": {
      const allowed = new Set<string>(
        definition.values.map((choice) => choice.value),
      );
      return [
        ...new Set((value ?? "").split(",").map((item) => item.trim())),
      ].filter((item) => allowed.has(item));
    }
    case "flag":
      return value === "1";
    case "choice":
      return definition.values.some((choice) => choice.value === value)
        ? value
        : definition.fallback;
    case "number":
      return boundedNumber(value, definition.min, definition.max);
    case "age":
      return readAge(value);
  }
}

/** The value a filter has when nobody chose it. */
export function defaultFilterValue(definition: Definition): unknown {
  switch (definition.kind) {
    case "ids":
    case "names":
    case "languages":
    case "tokens":
      return [];
    case "flag":
      return false;
    case "choice":
      return definition.fallback;
    case "number":
    case "age":
      return null;
  }
}

export function isDefaultFilterValue(definition: Definition, value: unknown) {
  return Array.isArray(value)
    ? value.length === 0
    : value === defaultFilterValue(definition);
}

/** A filter whose companion is empty means nothing, wherever it came from. */
export function filterCompanionMissing(
  definition: Definition,
  filters: Record<string, unknown>,
) {
  if (!("with" in definition)) return false;
  const companion = filters[definition.with];
  return !Array.isArray(companion) || companion.length === 0;
}

/** No filter at all: the whole catalogue, in the default order. */
export function emptyCatalogFilters(): CatalogSearchFilters {
  const filters: Record<string, unknown> = {
    query: "",
    sort: "popular",
    page: 1,
  };
  for (const definition of CATALOG_FILTERS)
    filters[definition.key] = defaultFilterValue(definition);
  return filters as CatalogSearchFilters;
}

/**
 * How many filters are on, as the "Filtros" button counts them: one per id,
 * name or language chosen, one per other filter away from its default. A
 * companion (the company's role, all-of for genres) counts only beside what
 * it qualifies.
 */
export function activeFilterCount(
  filters: CatalogSearchFilters,
  options: {
    groups?: readonly CatalogFilterGroup[];
    includeQuick?: boolean;
  } = {},
) {
  const values = filters as unknown as Record<string, unknown>;
  let count = 0;
  for (const definition of CATALOG_FILTERS) {
    if (options.groups && !options.groups.includes(definition.group)) continue;
    if (options.includeQuick === false && "quick" in definition) continue;
    const value = values[definition.key];
    if (
      isDefaultFilterValue(definition, value) ||
      filterCompanionMissing(definition, values)
    )
      continue;
    count += Array.isArray(value) ? value.length : 1;
  }
  return count;
}

/**
 * Whether a search keeps to a set somebody chose game by game: spawnd's
 * playable demos, or the viewer's played, library or wishlist games. Such a
 * set is small and deliberate: browsing shows it whatever the catalogue
 * thinks of each game, and a query searches inside it rather than inside the
 * first 2,400 candidates of the whole catalogue (see Qirvox's adapter).
 */
export function keepsToChosenSet(filters: CatalogSearchFilters) {
  return (
    filters.demo || filters.played || filters.inLibrary || filters.wishlist
  );
}

/** Whether a search asks about the viewer's own games. */
export function usesViewerFilters(filters: CatalogSearchFilters) {
  const values = filters as unknown as Record<string, unknown>;
  return CATALOG_FILTERS.some(
    (definition) => "viewer" in definition && values[definition.key] === true,
  );
}

/**
 * The API reference's rows for these filters, in the reference's own shape
 * (`Param` in `features/docs/api-reference.ts`), so the documentation lists
 * exactly what the reader accepts.
 */
export function catalogFilterParameters(): {
  name: string;
  type: "string" | "integer";
  note: Text;
}[] {
  return CATALOG_FILTERS.map((definition) => ({
    name: definition.param,
    type: definition.kind === "number" ? "integer" : "string",
    note: definition.api,
  }));
}
