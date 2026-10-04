import nextEnv from "@next/env";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { postgresCommand } from "./postgres-command.mts";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { Client } from "pg";

nextEnv.loadEnvConfig(process.cwd(), true);

const outputRoot = path.resolve(".migration-artifacts/backups");
const connectionName = process.env.SOURCE_DATABASE_URL
  ? "SOURCE_DATABASE_URL"
  : "DIRECT_URL";
const connection = postgresConnection(process.env, connectionName);
const command = (name: string, args: string[]) =>
  postgresCommand(name, args, connectionName, outputRoot);

async function main() {
  await mkdir(outputRoot, { recursive: true });
  const capturedAt = new Date().toISOString();
  const basename = `database-${capturedAt.replace(/[:.]/g, "-")}`;
  const archive = path.join(outputRoot, `${basename}.dump`);
  const client = new Client({ ...connection, connectionTimeoutMillis: 10000 });
  let version: string;
  try {
    await client.connect();
    version = (
      await client.query("select current_setting('server_version') as version")
    ).rows[0].version;
  } finally {
    await client.end();
  }
  const toolVersion = (await command("pg_dump", ["--version"])).trim();
  await command("pg_dump", [
    "--format=custom",
    "--no-owner",
    "--no-acl",
    "--file",
    archive,
  ]);
  const contents = await command("pg_restore", ["--list", archive]);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(archive)) hash.update(chunk);
  const manifest = {
    capturedAt,
    serverVersion: version,
    toolVersion,
    format: "PostgreSQL custom archive",
    scope:
      "full database (schema and data), without ownership and ACL restoration",
    archive: path.basename(archive),
    bytes: (await stat(archive)).size,
    sha256: hash.digest("hex"),
    archiveEntries: contents
      .split(/\r?\n/)
      .filter((line) => line && !line.startsWith(";")).length,
    verifiedBy: "pg_restore --list and SHA-256",
  };
  await writeFile(
    path.join(outputRoot, `${basename}.manifest.json`),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  console.log(JSON.stringify(manifest, null, 2));
}

await main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Database backup failed",
  );
  process.exitCode = 1;
});
