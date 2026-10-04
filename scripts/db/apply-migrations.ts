import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { config } from "dotenv";
import { Client } from "pg";
import { applyMigrations, readMigrations } from "./migration-runner";

config({ path: ".env.local", quiet: true });

async function main() {
  if (!process.env.DIRECT_URL && !process.env.DATABASE_URL)
    throw new Error("DIRECT_URL is not configured");
  const db = new Client({
    ...postgresConnection(process.env, "DIRECT_URL"),
    connectionTimeoutMillis: 10_000,
  });
  await db.connect();
  try {
    const hasDomain = (
      await db.query(
        "select to_regclass('public.profiles') is not null as present",
      )
    ).rows[0].present;
    if (!hasDomain) {
      // The baseline includes native auth, domain tables, functions, grants and RLS.
      await applyMigrations(db, await readMigrations("db/baseline"));
    }
    await applyMigrations(db, await readMigrations("db/drizzle"));
    await applyMigrations(db, await readMigrations("db/migrations"));
  } finally {
    await db.end();
  }
}
void main().catch(() => {
  console.error(
    "Database migration failed; inspect the private database diagnostics.",
  );
  process.exitCode = 1;
});
