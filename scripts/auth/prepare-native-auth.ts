import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { config } from "dotenv";
import { Client } from "pg";
import { applyMigrations, readMigrations } from "../db/migration-runner";

config({ path: ".env.local", quiet: true });

/** Offline preparation only: does not switch domain ownership or legacy auth. */
async function main() {
  if (!process.env.DIRECT_URL && !process.env.DATABASE_URL)
    throw new Error("DIRECT_URL is required");
  const client = new Client({
    ...postgresConnection(process.env, "DIRECT_URL"),
    connectionTimeoutMillis: 10000,
  });
  await client.connect();
  try {
    await applyMigrations(client, await readMigrations("db/drizzle"));
  } finally {
    await client.end();
  }
}
void main().catch(() => {
  console.error(
    "Native authentication preparation failed; no domain cutover was requested.",
  );
  process.exitCode = 1;
});
