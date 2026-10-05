import { loadTestEnvironment } from "../testing/load-test-environment";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { config } from "dotenv";
import { Client } from "pg";
// Test tooling: refused against anything that could be production, and the
// local test environment wins over .env.local.
loadTestEnvironment({ requireFlag: true });
config({ path: ".env.local", quiet: true });

/** Reserved fixture emails only; moderation of real accounts aborts cleanup. */
async function main() {
  const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DIRECT_URL is required");
  const db = new Client({
    ...postgresConnection(process.env, "DIRECT_URL"),
    connectionTimeoutMillis: 10_000,
  });
  await db.connect();
  try {
    await db.query("begin");
    await db.query("select pg_advisory_xact_lock(72707372)");
    const targets = `select id from uloggd_auth."user" where email like '%@uloggd-e2e.test'`;
    const {
      rows: [reach],
    } = await db.query(
      `select count(*)::int as count from public.moderation_actions a left join public.reports r on r.id=a.report_id where a.moderator_id in (${targets}) and ((a.target_profile_id is not null and a.target_profile_id not in (${targets})) or (r.reporter_id is not null and r.reporter_id not in (${targets})))`,
    );
    if (reach.count)
      throw new Error(
        "Fixture moderation reaches real accounts; cleanup refused",
      );
    const {
      rows: [count],
    } = await db.query(
      `select count(*)::int as count from uloggd_auth."user" where id in (${targets})`,
    );
    console.log(`Fixture accounts: ${count.count}`);
    if (!process.argv.includes("--delete")) {
      await db.query("rollback");
      console.log("Dry run; pass --delete to apply");
      return;
    }
    await db.query(
      `delete from public.moderation_actions where moderator_id in (${targets})`,
    );
    const deleted = await db.query(
      `delete from uloggd_auth."user" where id in (${targets})`,
    );
    await db.query("commit");
    console.log(`Removed fixture accounts: ${deleted.rowCount}`);
  } finally {
    await db.query("rollback").catch(() => {});
    await db.end();
  }
}
void main().catch(() => {
  console.error("Fixture cleanup failed");
  process.exitCode = 1;
});
