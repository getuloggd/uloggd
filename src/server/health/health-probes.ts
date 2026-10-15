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
 * probe) on the pool the real feature uses, under the role the real feature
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
const CATALOG_TABLES = ["catalog.game_websites"];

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
