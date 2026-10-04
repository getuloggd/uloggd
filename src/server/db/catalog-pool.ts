import "server-only";
import { Pool } from "pg";
import { postgresConnection } from "./postgres-tls";
declare global {
  var uloggdCatalogPool: Pool | undefined;
}

/** Independent physical database, connection budget and failure domain. */
export function catalogPool() {
  return (globalThis.uloggdCatalogPool ??= (() => {
    const pool = new Pool({
      ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
      max: Math.max(1, Math.min(8, Number(process.env.CATALOG_POOL_MAX) || 3)),
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 30000,
      onConnect: async (client) => {
        await client.query(
          "set role uloggd_catalog; set time zone 'UTC'; set statement_timeout='3s'; set lock_timeout='3s'",
        );
      },
    });
    pool.on("error", () => console.warn("[catalog] idle connection lost"));
    return pool;
  })());
}
