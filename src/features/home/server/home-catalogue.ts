import "server-only";
import { catalogPool } from "@/server/db/catalog-pool";
import { publicCatalogue } from "@/features/catalog/server/catalog-runtime";
import { getGamesByIds, type Game } from "@/integrations/igdb/igdb";
import { E2E_ENABLED } from "@/server/testing/e2e";

/**
 * The two home lanes the catalogue's discovery shelves do not draw: what the
 * community has been playing this week, and what came out in the last two
 * months.
 *
 * Both read signals the site already keeps. "This week" is
 * `community_signals.trending_score` (`game_community_stats`, migration
 * 0110: active players over the last day and week, weighted by growth), and a
 * recent release is a release date in the catalogue, ordered by uloggd's own
 * popularity. Neither asks IGDB anything.
 *
 * Only the ids are cached here, for a quarter of an hour as the discovery
 * shelves are; the cards come from `getGamesByIds`, whose games are cached one
 * apiece and are mostly warm from the other shelves on the same page.
 */

/** What a shelf may show: the discovery shelves' rule (`catalog-readers.ts`). */
const SHELF = `g.deleted_at is null and g.cover_image_id is not null
  and g.catalog_relevance_tier >= 2 and coalesce(g.category,0) = any('{0,8,9}'::integer[])`;

const DAY = 86_400;
const RECENT_WINDOW = 60 * DAY;
const LIMIT = 12;

const today = () => Math.floor(Date.now() / (DAY * 1000)) * DAY;

async function cachedIds(key: string, load: () => Promise<number[]>) {
  const answer = await publicCatalogue.read<number[]>(
    [key],
    async () => new Map([[key, [await load()]]]),
    { ttlMs: 15 * 60_000, staleMs: 15 * 60_000 },
  );
  return answer.get(key)![0];
}

async function ids(sql: string, values: unknown[]) {
  const { rows } = await catalogPool().query<{ id: string | number }>(
    sql,
    values,
  );
  return rows.map((row) => Number(row.id));
}

/** The cards for `wanted`, in its order; a game the lookup lost is skipped. */
async function cards(wanted: number[]) {
  if (!wanted.length) return [];
  const byId = new Map(
    (await getGamesByIds(wanted)).map((game) => [game.id, game]),
  );
  return wanted.flatMap((id) => byId.get(id) ?? []);
}

/**
 * A lane that cannot be read is an empty lane, which the page leaves out: the
 * rest of the home must not fail with it. The test stack's fixed catalogue
 * has no signals to rank, so it has neither lane.
 */
function lane(name: string, load: () => Promise<number[]>): Promise<Game[]> {
  if (E2E_ENABLED || !process.env.CATALOG_DATABASE_URL)
    return Promise.resolve([]);
  return cachedIds(`home-lane:v1:${name}`, load)
    .then(cards)
    .catch((error) => {
      console.warn(`home lane ${name} unavailable`, error);
      return [] as Game[];
    });
}

/** What uloggd people have been playing over the last few days. */
export function getTrendingGames() {
  return lane("trending", () =>
    ids(
      `select g.id from catalog.community_signals s join catalog.games g on g.id = s.game_id
       where ${SHELF} and s.trending_score > 0
       order by s.trending_score desc, s.popularity_score desc, g.id limit ${LIMIT}`,
      [],
    ),
  );
}

/** Released in the last two months, what people here engage with first. */
export function getRecentReleases() {
  return lane("recent", () =>
    ids(
      `select g.id from catalog.games g
       left join catalog.community_signals s on s.game_id = g.id
       where ${SHELF} and g.first_release_date between $1 - ${RECENT_WINDOW} and $1
       order by coalesce(s.popularity_score,0) desc, g.catalog_relevance_tier desc,
         g.first_release_date desc, g.id
       limit ${LIMIT}`,
      [today()],
    ),
  );
}
