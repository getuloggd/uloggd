import { config } from "dotenv";
import { Client } from "pg";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";

config({ path: ".env.local", quiet: true });

async function check(
  name:
    | "DATABASE_URL"
    | "DIRECT_URL"
    | "CATALOG_DATABASE_URL"
    | "SOURCE_DATABASE_URL",
) {
  const connectionString = process.env[name];
  if (!connectionString) throw new Error(`${name} is not configured`);
  const client = new Client({
    ...postgresConnection(process.env, name),
    connectionTimeoutMillis: 10_000,
  });
  try {
    await client.connect();
    await client.query("select 1");
    console.log(
      `${name}: connected; verified TLS: ${Boolean((client as unknown as { connection: { stream: { encrypted?: boolean } } }).connection.stream.encrypted)}`,
    );
  } finally {
    await client.end();
  }
}

async function main() {
  await check("DATABASE_URL");
  for (const name of [
    "DIRECT_URL",
    "CATALOG_DATABASE_URL",
    "SOURCE_DATABASE_URL",
  ] as const)
    if (process.env[name]) await check(name);
}

main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "Database check failed",
  );
  process.exitCode = 1;
});
