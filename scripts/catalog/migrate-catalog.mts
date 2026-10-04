import nextEnv from "@next/env";
import { Client } from "pg";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { applyMigrations, readMigrations } from "../db/migration-runner";
nextEnv.loadEnvConfig(process.cwd(), true);
const client = new Client({
  ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
  connectionTimeoutMillis: 10000,
});
try {
  await client.connect();
  if (
    (
      await client.query(
        "select to_regclass('public.profiles') is not null as product",
      )
    ).rows[0].product
  )
    throw new Error("Catalog migrations refuse the product database");
  await applyMigrations(client, await readMigrations("db/catalog"));
} catch {
  console.error("Catalog migration failed; inspect private diagnostics");
  process.exitCode = 1;
} finally {
  await client.end();
}
