import "server-only";
import type { Pool } from "pg";
import { apiPool } from "@/server/db/pool";
import { catalogPool } from "@/server/db/catalog-pool";
import { HEALTH_TIMEOUT_MS } from "./health-check";

/**
 * The dependency probes behind /api/health/auth, /api/health/catalog and
 * /api/health/replica.
 *
 * Each is one lookup (a primary key, or the system catalogue for the schema
 * probes) on the pool the real feature uses, under the role the real feature
 * uses, so "ok" means what a sign-in or a game page needs actually works: a
 * connection, the role switch, the schema and the read privilege. Nothing is
 * written, no row content is read, and the query carries its own timeout so
 * a stuck one is cancelled by the server.
 */

const NO_ID = "00000000-0000-0000-0000-000000000000";

/**
 * One read under a statement timeout local to its own transaction, so the
 * pooled connection goes back exactly as it was. A connection that failed is
 * destroyed rather than returned.
 */
async function readWithDeadline(pool: Pool, text: string, values: unknown[]) {
  const client = await pool.connect();
  let failure: Error | undefined;
  try {
    await client.query("begin read only");
    await client.query(
      `set local statement_timeout = ${Number(HEALTH_TIMEOUT_MS)}`,
    );
    const { rows } = await client.query(text, values);
    await client.query("commit");
    return rows;
  } catch (error) {
    failure = error as Error;
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release(failure);
  }
}

/**
 * Authentication: Better Auth reads sessions and users through the API pool
 * as `uloggd_backend`. Looking up an id that cannot exist touches both tables
 * by index and returns no data.
 */
export async function authDatabaseAnswers() {
  const rows = await readWithDeadline(
    apiPool(),
    `select
      exists(select 1 from uloggd_auth.session where id = $1::uuid) as session,
      exists(select 1 from uloggd_auth."user" where id = $1::uuid) as account`,
    [NO_ID],
  );
  return rows.length === 1;
}

/**
 * Game catalog: the local PostgreSQL catalogue game pages read from. The
 * first game by primary key, one index entry, and only whether it exists.
 * An empty catalogue cannot serve a page, so it is not healthy either.
 */
export async function catalogAnswers() {
  const rows = await readWithDeadline(
    catalogPool(),
    "select 1 as present from catalog.games order by id limit 1",
    [],
  );
  return rows.length === 1;
}

/**
 * The catalogue tables this build writes that a catalogue migration added
 * after the build before it. From field policy 4 the games upsert writes
 * catalog.game_websites (catalogue migration 0007) in every transaction, so
 * a build that goes out before that migration fails every games write
 * (webhooks, reconciliation, the bootstrap) while pages and search still
 * answer. A build that comes to depend on a newer catalogue table adds it
 * here, with its migration.
 */
const CATALOG_TABLES = [
  "catalog.game_websites",
  // Catalogue 0008: the games upsert writes the filter columns and the
  // search filters read them. to_regclass answers for an index as for a
  // table, and this one exists only once 0008 has run.
  "catalog.games_steam_app_id",
];

/** Kept once true: a migration is never undone under a running build. */
let catalogSchemaPresent = false;

/**
 * Whether the catalogue has every table in CATALOG_TABLES, asked as
 * `uloggd_catalog`, the role that writes them. The replica health reports a
 * replica without them as down, so a rolling deploy that ships this build
 * before its catalogue migration stops at the first replica instead of
 * moving on to the rest. Until it is true it costs one catalogue read per
 * health request; after that, none.
 */
export async function catalogSchemaAnswers() {
  if (catalogSchemaPresent) return true;
  const rows = await readWithDeadline(
    catalogPool(),
    `select bool_and(to_regclass(relation) is not null) as present
     from unnest($1::text[]) as wanted(relation)`,
    [CATALOG_TABLES],
  );
  catalogSchemaPresent = rows[0]?.present === true;
  return catalogSchemaPresent;
}

/**
 * One object per product database migration this build needs, which that
 * migration creates and this build calls: a function by its signature
 * (to_regprocedure) or a table (to_regclass). Migrations come first
 * (docs/operations/local-ci-and-deploy.md), but nothing else checks the
 * order on a deploy: the runtime verifier runs only on a replica that sets
 * ULOGGD_RUNTIME_VERIFY=1, which production does not. A build that comes to
 * need a newer migration adds its object here in the same change, and one
 * that drops or renames an object listed here replaces it.
 */
export const PRODUCT_SCHEMA: readonly ({ migration: string } & (
  { function: string } | { table: string }
))[] = [
  // Capture thumbnails: the columns the galleries read, and the backfill.
  {
    migration: "0133",
    function: "private.claim_screenshot_thumbnails(integer,integer)",
  },
  // A comment's author's spoiler mark, kept apart from staff's.
  { migration: "0134", function: "private.derive_comment_spoilers()" },
  // A comment's GIF: the rule behind the `gif` column the threads read and
  // the write functions' `gif` and `keep_gif`, all from the same file.
  { migration: "0140", function: "private.comment_gif_valid(jsonb)" },
  // Pyramids and bingo cards: every list read asks for the `tier_shape`,
  // `cell` and `from_catalog` columns created in the same file.
  { migration: "0142", function: "public.set_bingo_marks(uuid,uuid[])" },
  // Duplicating a list: the copy's `duplicated_from` column, read with the
  // rest of a list, comes from the same file.
  { migration: "0143", function: "public.duplicate_game_list(uuid,text)" },
  // Mineral transfers: the send dialog reads mineral_transfer_allowance and
  // the send calls transfer_minerals, both from the same file.
  { migration: "0146", function: "public.mineral_transfer_allowance(uuid)" },
  // Badges: the badge route claims the anniversaries due before reading
  // public.profile_badges, all from the same file.
  { migration: "0147", function: "public.claim_time_badges(uuid)" },
  // Xbox: a sync claims the stored grant through claim_xbox_sync, and the
  // connection routes read public.xbox_accounts, all from the same file.
  { migration: "0148", function: "public.claim_xbox_sync(uuid)" },
  // A tierlist pool: every editor read asks for the games its editor took
  // out of the pool.
  { migration: "0149", table: "public.tierlist_pool_hidden" },
  // The profile's Xbox link: every profile read asks for xbox_gamertag,
  // which the trigger from the same file keeps.
  { migration: "0150", function: "private.mirror_xbox_gamertag()" },
  // The community's time to finish: the game page and /games/stats read
  // public.game_completion_times, which the community rebuild fills.
  { migration: "0151", table: "public.game_completion_times" },
  // Release notices: the catalogue worker calls notify_wishlist_releases,
  // and the inbox reads the notice's game column, both from the same file.
  { migration: "0152", function: "private.notify_wishlist_releases(jsonb)" },
  // Xbox presence: every profile read asks for xbox_playing_visible, and
  // Privacidade sets it through the function from the same file.
  { migration: "0153", function: "public.set_xbox_playing_visible(boolean)" },
  // The migration lock: this route reports the ledger through
  // applied_migrations, which the next deploy reads before uploading.
  { migration: "0154", function: "private.applied_migrations()" },
  // List invitations: inviting calls invite_list_collaborator, and the list
  // and inbox reads ask for public.list_invitations, all from the same file.
  { migration: "0155", function: "public.invite_list_collaborator(uuid,text)" },
  // Missões: the missions route settles the day through settle_my_missions
  // before reading public.mission_days, all from the same file.
  { migration: "0156", function: "public.settle_my_missions()" },
  // A board's revision: the tier list editor saves through save_tierlist_at,
  // and every board read asks for game_lists.board_revision, from one file.
  {
    migration: "0157",
    function: "public.save_tierlist_at(uuid,jsonb,jsonb,bigint)",
  },
  // Missões' challenges and rewards: the missions route reads
  // my_mission_challenges and the claim route pays through
  // claim_mission_rewards, from the same file.
  { migration: "0158", function: "public.claim_mission_rewards()" },
  // List roles: the owner sets one through set_list_collaborator_role and
  // invites with one through invite_list_collaborator_as, and every list read
  // asks for list_collaborators.role, all from the same file.
  {
    migration: "0159",
    function: "public.set_list_collaborator_role(uuid,uuid,text)",
  },
  // Missões' notices: the inbox and its preferences read
  // notification_preferences.missions_enabled, and the worker calls
  // notify_mission_rewards, from the same file.
  { migration: "0160", function: "private.notify_mission_rewards()" },
  // Missões among the people one follows: the missions page reads
  // mission_following_ranking, and every profile read asks for
  // profile_mission_streak, from the same file.
  { migration: "0161", function: "public.mission_following_ranking()" },
  // More badges: the build's catalogue names the slugs and families 0162
  // seeds, awarded by the triggers it creates, such as this one.
  { migration: "0162", function: "private.badges_after_collaboration()" },
  // The shop: every purchase goes through buy_shop_item, and the missions
  // page reads my_mission_plan and my_mission_streak_extras, all from the
  // same file.
  {
    migration: "0163",
    function: "public.buy_shop_item(text,uuid,text,integer)",
  },
  // Avatar frames: every profile and comment read asks for avatar_frame,
  // which only set_avatar_frame writes, from the same file.
  { migration: "0164", function: "public.set_avatar_frame(text)" },
  // Held swaps and repairs: /missions spends one through
  // use_held_shop_item and the shop buys through buy_shop_item_kept, from
  // the same file.
  {
    migration: "0165",
    function: "public.use_held_shop_item(text,text,integer)",
  },
  // The secret badges found in the browser are claimed through
  // claim_discovery, from the file of the new badge families.
  { migration: "0166", function: "public.claim_discovery(text)" },
  // The bell reads notification_preferences.badges_enabled and draws
  // badge_earned, both from the file of this trigger function.
  { migration: "0167", function: "private.notify_badges_earned()" },
];

/** Kept once true, as the catalogue's: a cache of this process only. */
let databaseSchemaPresent = false;

/**
 * Whether the product database has every object in PRODUCT_SCHEMA, asked
 * through the API pool as `uloggd_backend`, the role the routes and the
 * workers call them as. The replica health reports a replica without them
 * as down, so a rolling deploy that ships this build before `db:apply`
 * stops at the first replica instead of moving on to the rest. Until it is
 * true it costs one system catalogue read per health request; after that,
 * none.
 */
export async function databaseSchemaAnswers() {
  if (databaseSchemaPresent) return true;
  const rows = await readWithDeadline(
    apiPool(),
    `select coalesce(bool_and(
       case when kind = 'function' then to_regprocedure(name) is not null
            else to_regclass(name) is not null end
     ), true) as present
     from unnest($1::text[], $2::text[]) as wanted(kind, name)`,
    [
      PRODUCT_SCHEMA.map((entry) =>
        "function" in entry ? "function" : "table",
      ),
      PRODUCT_SCHEMA.map((entry) =>
        "function" in entry ? entry.function : entry.table,
      ),
    ],
  );
  databaseSchemaPresent = rows[0]?.present === true;
  return databaseSchemaPresent;
}

/**
 * The versions in the product database's migration ledger, through the API
 * pool as `uloggd_backend` (private.applied_migrations, migration 0154). The
 * rolling deploy reads them from the replicas still serving and refuses to
 * upload a commit whose db/migrations has a version missing here. Not
 * cached: `db:apply` adds to it while the build runs.
 */
export async function appliedMigrations() {
  const rows = await readWithDeadline(
    apiPool(),
    "select private.applied_migrations() as versions",
    [],
  );
  const versions: unknown = rows[0]?.versions;
  if (!Array.isArray(versions)) throw new Error("no migration ledger");
  return versions.map(String);
}
