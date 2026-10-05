import "server-only";
import type { Pool } from "pg";
import { apiPool } from "@/server/db/pool";
import { catalogPool } from "@/server/db/catalog-pool";
import { HEALTH_TIMEOUT_MS } from "./health-check";

/**
 * The two dependency probes behind /api/health/auth and /api/health/catalog.
 *
 * Each is one primary-key lookup on the pool the real feature uses, under the
 * role the real feature uses, so "ok" means what a sign-in or a game page
 * needs actually works: a connection, the role switch, the schema and the
 * read privilege. Nothing is written, no row content is read, and the query
 * carries its own timeout so a stuck one is cancelled by the server.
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
