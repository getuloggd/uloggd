import "server-only";
import { catalogPool } from "@/server/db/catalog-pool";
import { E2E_ENABLED } from "@/server/testing/e2e";
import { WEBSITE_TRACKING_POLICY } from "@/integrations/catalog-postgres/catalog-repository";
import {
  IGDB_OFFICIAL_WEBSITE_TYPE,
  isOfficialWebsiteTypeName,
  websiteRows,
} from "@/integrations/igdb/catalog-websites";

/**
 * A game's websites as the catalogue has seen them (`catalog.game_websites`,
 * see "Website types and first-seen dates" in
 * docs/architecture/catalog-and-community.md), for the Arcade's official-site
 * checks and the screens that explain them.
 *
 * Read only, from the catalog database: never IGDB, never Redis. A game whose
 * types the catalogue has not learned yet is fetched again by the worker
 * through `queueGameRefresh` (persistent-catalog.ts), out of the request.
 * Without a catalog database the readers answer `available: false`; under the
 * end-to-end harness the fixtures in igdb-e2e.ts answer.
 */

export type CatalogWebsite = {
  /** As catalog-websites.ts serialises it; unique per game. */
  url: string;
  /** Lowercase ASCII (an IDN as punycode), without the root dot. */
  host: string;
  igdbWebsiteId: number | null;
  /** A `website_types` id; null until the catalogue has learned it. */
  type: number | null;
  /** Type 1 under a `website_types` table that still calls 1 the official site. */
  official: boolean;
  trusted: boolean | null;
  firstSeenAt: string;
  firstSeenBasis: "stored_document" | "observed";
  /** When the current unbroken listing began. */
  presentSince: string;
  /**
   * Since when the link has been official: the observed start of its type,
   * never before `presentSince`, or `presentSince` itself when the type was
   * assumed (`officialSinceAssumed`). Null unless `official`.
   */
  officialSince: string | null;
  /**
   * The type came with the first document that could carry one, for a link
   * already listed before, and is assumed to date from `presentSince`. Display
   * only: a rule about how long a link has been official reads
   * `typeObservedAt` then.
   */
  officialSinceAssumed: boolean;
  /** When uloggd first wrote the current type. Never backdated. */
  typeObservedAt: string | null;
};

export type CatalogWebsitesGame = {
  id: number;
  slug: string;
  name: string;
  /** IGDB's `game_type` id: 0 a main game, 1 a DLC, 2 an expansion... */
  gameType: number | null;
  /** IGDB deleted it. Its links are not listed: none speaks for it now. */
  deleted: boolean;
  coverUrl: string;
  developers: string[];
  publishers: string[];
};

export type GameWebsites =
  | { available: false }
  | { available: true; game: null }
  | {
      available: true;
      game: CatalogWebsitesGame;
      /**
       * Every listed link carries IGDB's type. False for a game not yet
       * written under field policy 4, or one whose stored payload was
       * restamped without types (`catalog:backfill`); `queueGameRefresh`
       * fixes either. `official` does not depend on it.
       */
      typesKnown: boolean;
      /** `website_types` id 1 still names the official site. */
      typeTableVerified: boolean;
      /** Links listed now, oldest IGDB entry first. */
      websites: CatalogWebsite[];
    };

/** A game that lists a host as its official site today. */
export type OfficialGameOnHost = {
  id: number;
  slug: string;
  name: string;
  /**
   * Its official link on that host; when several, the one official longest
   * by trusted age (`typeObservedAt` for an assumed type). The dates below
   * are that link's.
   */
  url: string;
  presentSince: string;
  officialSince: string;
  officialSinceAssumed: boolean;
  typeObservedAt: string;
};

export type OfficialHostGames = { total: number; games: OfficialGameOnHost[] };

export type OfficialGamesByHost =
  | { available: false }
  | {
      available: true;
      /** False: nothing is official until `website_types` is checked again. */
      typeTableVerified: boolean;
      /** One entry per host asked for, keyed as asked. */
      byHost: Record<string, OfficialHostGames>;
    };

/** Most hosts one read answers for. */
export const MAX_OFFICIAL_HOSTS = 50;
/** Most games listed per host; `total` still counts them all. */
export const MAX_OFFICIAL_GAMES_PER_HOST = 50;

const catalogConfigured = () => Boolean(process.env.CATALOG_DATABASE_URL);

const NO_COVER =
  "https://images.igdb.com/igdb/image/upload/t_cover_big/nocover.png";
const coverUrl = (imageId: string | null) =>
  imageId && /^[A-Za-z0-9_-]{1,64}$/.test(imageId)
    ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${imageId}.jpg`
    : NO_COVER;

// PostgreSQL writes microseconds; JavaScript keeps milliseconds, cut rather
// than rounded, so the order between the dates survives.
const iso = (value: string) => new Date(value).toISOString();

/**
 * Since when a link has had its current type, as the readers state it. An
 * observed start is never before the listing it belongs to; an assumed one is
 * that listing's own start.
 */
const TYPED_SINCE = `case when w.type_since_basis = 'observed'
  then greatest(w.type_since, w.present_since) else w.present_since end`;

/**
 * Since when a link has had its type as far as anything may rank or cut by
 * it: the observed start as above, but for an assumed type the time uloggd
 * first wrote it, because the assumed date is display only (0007's column
 * comments). A fan site listed for years whose type turns official today is
 * official since today here.
 */
const TRUSTED_TYPED_SINCE = `case when w.type_since_basis = 'first_typed'
  then w.type_observed_at else greatest(w.type_since, w.present_since) end`;

let saidUnavailableAt = 0;
function unavailable(error: unknown) {
  // An unreachable catalogue is said once a minute, not once per read.
  if (Date.now() - saidUnavailableAt > 60_000) {
    saidUnavailableAt = Date.now();
    console.error(
      `[catalog] game websites unavailable: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return { available: false } as const;
}

type WebsiteRecord = {
  url: string;
  host: string;
  igdb_website_id: number | null;
  type: number | null;
  trusted: boolean | null;
  first_seen_at: string;
  first_seen_basis: CatalogWebsite["firstSeenBasis"];
  present_since: string;
  typed_since: string | null;
  type_since_basis: "first_typed" | "observed" | null;
  type_observed_at: string | null;
};

type GameRow = {
  id: string;
  slug: string;
  name: string;
  category: number | null;
  deleted: boolean;
  cover_image_id: string | null;
  companies: unknown;
  tracked: boolean;
  official_type_name: string | null;
  websites: WebsiteRecord[];
};

function website(record: WebsiteRecord, verified: boolean): CatalogWebsite {
  const official = verified && record.type === IGDB_OFFICIAL_WEBSITE_TYPE;
  return {
    url: record.url,
    host: record.host,
    igdbWebsiteId:
      record.igdb_website_id === null ? null : Number(record.igdb_website_id),
    type: record.type,
    official,
    trusted: record.trusted,
    firstSeenAt: iso(record.first_seen_at),
    firstSeenBasis: record.first_seen_basis,
    presentSince: iso(record.present_since),
    officialSince:
      official && record.typed_since ? iso(record.typed_since) : null,
    officialSinceAssumed: official && record.type_since_basis === "first_typed",
    typeObservedAt: record.type_observed_at
      ? iso(record.type_observed_at)
      : null,
  };
}

/** The names IGDB credits in a role, from the stored `involved_companies`. */
function credited(companies: unknown, role: "developer" | "publisher") {
  if (!Array.isArray(companies)) return [];
  const names = companies.flatMap((entry) => {
    const name = entry?.company?.name;
    return entry?.[role] === true && typeof name === "string" ? [name] : [];
  });
  return [...new Set(names)];
}

/**
 * One game and the links it lists today.
 *
 * The links come only from `catalog.game_websites`: a game stored before
 * field policy 4 has none there yet and answers `typesKnown: false`, rather
 * than links whose dates nobody recorded.
 */
export async function readGameWebsites(igdbId: number): Promise<GameWebsites> {
  if (E2E_ENABLED) {
    const { e2eGameWebsites } = await import("@/integrations/igdb/igdb-e2e");
    return e2eGameWebsites(igdbId);
  }
  if (!catalogConfigured()) return { available: false };
  if (!Number.isSafeInteger(igdbId) || igdbId <= 0)
    return { available: true, game: null };
  let row: GameRow | undefined;
  try {
    ({
      rows: [row],
    } = await catalogPool().query<GameRow>(
      `select g.id, g.slug, g.name, g.category, g.deleted_at is not null as deleted,
         g.cover_image_id, g.payload->'involved_companies' as companies,
         g.field_policy_version >= $2 and g.detail_complete as tracked,
         (select e.name from catalog.entities e
          where e.kind = 'website_types' and e.id = $3) as official_type_name,
         coalesce((
           select json_agg(json_build_object(
               'url', w.url, 'host', w.host, 'igdb_website_id', w.igdb_website_id,
               'type', w.type, 'trusted', w.trusted,
               'first_seen_at', w.first_seen_at, 'first_seen_basis', w.first_seen_basis,
               'present_since', w.present_since, 'typed_since', ${TYPED_SINCE},
               'type_since_basis', w.type_since_basis, 'type_observed_at', w.type_observed_at)
             order by w.igdb_website_id nulls last, w.url collate "C")
           from catalog.game_websites w
           where w.game_id = g.id and w.removed_at is null), '[]'::json) as websites
       from catalog.games g
       where g.id = $1`,
      [igdbId, WEBSITE_TRACKING_POLICY, IGDB_OFFICIAL_WEBSITE_TYPE],
    ));
  } catch (error) {
    return unavailable(error);
  }
  if (!row) return { available: true, game: null };
  const verified = isOfficialWebsiteTypeName(row.official_type_name);
  return {
    available: true,
    game: {
      id: Number(row.id),
      slug: row.slug,
      name: row.name,
      gameType: row.category,
      deleted: row.deleted,
      coverUrl: coverUrl(row.cover_image_id),
      developers: credited(row.companies, "developer"),
      publishers: credited(row.companies, "publisher"),
    },
    typesKnown:
      row.tracked && row.websites.every((record) => record.type !== null),
    typeTableVerified: verified,
    websites: row.deleted
      ? []
      : row.websites.map((record) => website(record, verified)),
  };
}

/**
 * A host as `catalog.game_websites` keeps it, through the same normaliser as
 * a link on it (catalog-websites.ts), so a host matches exactly when a link
 * on it would. Anything that is not a bare host name matches nothing.
 */
function catalogHost(value: string) {
  if (/[\s/\\@:?#%[\]]/.test(value)) return null;
  return websiteRows({ websites: [{ url: `https://${value}/` }] })[0]?.host;
}

async function officialOnHosts(hosts: string[]) {
  const db = catalogPool();
  const {
    rows: [type],
  } = await db.query<{ name: string | null }>(
    "select (select name from catalog.entities where kind = 'website_types' and id = $1) as name",
    [IGDB_OFFICIAL_WEBSITE_TYPE],
  );
  const verified = isOfficialWebsiteTypeName(type?.name);
  const byHost = new Map<string, OfficialHostGames>();
  if (!verified || !hosts.length) return { verified, byHost };
  // `type = 1` and `removed_at is null` written out, so the partial index
  // game_websites_official_host answers. A game listing several official
  // links on one host counts once, by the link official longest by trusted
  // age; games are ranked and cut to the limit by that age too, never by an
  // assumed `official_since`.
  const { rows } = await db.query<{
    host: string;
    id: string;
    slug: string;
    name: string;
    url: string;
    present_since: string;
    official_since: string;
    type_since_basis: string;
    type_observed_at: string;
    total: number;
  }>(
    `with listed as (
       select distinct on (w.host, w.game_id) w.host, w.game_id as id, g.slug, g.name, w.url,
         w.present_since, ${TYPED_SINCE} as official_since, ${TRUSTED_TYPED_SINCE} as trusted_since,
         w.type_since_basis, w.type_observed_at
       from catalog.game_websites w
       join catalog.games g on g.id = w.game_id and g.deleted_at is null
       where w.host = any($1::text[]) and w.type = ${IGDB_OFFICIAL_WEBSITE_TYPE} and w.removed_at is null
       order by w.host, w.game_id, ${TRUSTED_TYPED_SINCE}, w.url collate "C"
     ), ranked as (
       select listed.*, count(*) over (partition by host) as total,
         row_number() over (partition by host order by trusted_since, id) as position
       from listed
     )
     select host, id, slug, name, url,
       to_json(present_since)#>>'{}' as present_since,
       to_json(official_since)#>>'{}' as official_since,
       type_since_basis, to_json(type_observed_at)#>>'{}' as type_observed_at,
       total::int as total
     from ranked
     where position <= $2
     order by host, position`,
    [hosts, MAX_OFFICIAL_GAMES_PER_HOST],
  );
  for (const row of rows) {
    const entry = byHost.get(row.host) ?? { total: row.total, games: [] };
    entry.games.push({
      id: Number(row.id),
      slug: row.slug,
      name: row.name,
      url: row.url,
      presentSince: iso(row.present_since),
      officialSince: iso(row.official_since),
      officialSinceAssumed: row.type_since_basis === "first_typed",
      typeObservedAt: iso(row.type_observed_at),
    });
    byHost.set(row.host, entry);
  }
  return { verified, byHost };
}

/**
 * Which games list each host as their official site today, deleted games
 * left out: how many, and the first `MAX_OFFICIAL_GAMES_PER_HOST` by how long
 * they have, by trusted age: an assumed type counts from `typeObservedAt`,
 * not from its `officialSince`, so a listing typed late neither leads the
 * list nor pushes an observed game out of it. A host is matched as
 * catalog-websites.ts writes it (lowercase ASCII, punycode, no root dot); a
 * host asked for in another spelling is normalised first and still answered
 * under the key it was asked with.
 */
export async function readOfficialGamesByHost(
  hosts: readonly string[],
): Promise<OfficialGamesByHost> {
  if (hosts.length > MAX_OFFICIAL_HOSTS)
    throw new RangeError(
      `readOfficialGamesByHost answers at most ${MAX_OFFICIAL_HOSTS} hosts`,
    );
  const asked = new Map(hosts.map((host) => [host, catalogHost(host)]));
  const wanted = [
    ...new Set(
      [...asked.values()].filter((host): host is string => Boolean(host)),
    ),
  ];
  let found: { verified: boolean; byHost: Map<string, OfficialHostGames> };
  if (E2E_ENABLED) {
    const { e2eOfficialGamesByHost } =
      await import("@/integrations/igdb/igdb-e2e");
    found = e2eOfficialGamesByHost(wanted);
  } else if (!catalogConfigured()) return { available: false };
  else
    try {
      found = await officialOnHosts(wanted);
    } catch (error) {
      return unavailable(error);
    }
  return {
    available: true,
    typeTableVerified: found.verified,
    byHost: Object.fromEntries(
      [...asked].map(([key, host]) => [
        key,
        (host && found.byHost.get(host)) || { total: 0, games: [] },
      ]),
    ),
  };
}
