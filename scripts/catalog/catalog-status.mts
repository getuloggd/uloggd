/** npm run catalog:status: the catalogue's state, as ops reads it. */
import nextEnv from "@next/env";
import { Pool } from "pg";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { catalogStatus } from "../../src/features/catalog/sync/catalog-status";

nextEnv.loadEnvConfig(process.cwd(), true);
const pool = new Pool({
  ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
  max: 2,
  connectionTimeoutMillis: 10000,
});
try {
  console.log(JSON.stringify(await catalogStatus(pool), null, 2));
} finally {
  await pool.end();
}
