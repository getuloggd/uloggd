import nextEnv from "@next/env";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { Client } from "pg";

nextEnv.loadEnvConfig(process.cwd(), true);

const outputRoot = path.resolve(".migration-artifacts/backups");
const toolsRoot =
  process.env.POSTGRES_TOOLS_DIR ??
  path.resolve(".migration-artifacts/tools/pgsql/bin");
const connectionString = process.env.DIRECT_URL;
if (!connectionString)
  throw new Error("DIRECT_URL is required for a database backup");
const connection = new URL(connectionString);
const environment = {
  ...process.env,
  PGHOST: connection.hostname,
  PGPORT: connection.port || "5432",
  PGDATABASE: decodeURIComponent(connection.pathname.slice(1)),
  PGUSER: decodeURIComponent(connection.username),
  PGPASSWORD: decodeURIComponent(connection.password),
  PGSSLMODE: connection.searchParams.get("sslmode") || "require",
};

async function command(executable: string, args: string[]) {
  return new Promise<string>((resolve, reject) => {
    const process = spawn(path.join(toolsRoot, executable), args, {
      env: environment,
      windowsHide: true,
    });
    let output = "";
    let diagnostics = "";
    process.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    process.stderr.on("data", (chunk: Buffer) => {
      diagnostics += chunk.toString();
    });
    process.once("error", () =>
      reject(new Error("PostgreSQL backup executable unavailable")),
    );
    process.once("close", (code) => {
      if (code === 0) resolve(output);
      // Database diagnostics can include provider details. Keep them out of logs.
      else
        reject(
          new Error(
            `PostgreSQL backup command failed (exit ${code}, diagnostic length ${diagnostics.length})`,
          ),
        );
    });
  });
}

async function main() {
  await mkdir(outputRoot, { recursive: true });
  const capturedAt = new Date().toISOString();
  const basename = `database-${capturedAt.replace(/[:.]/g, "-")}`;
  const archive = path.join(outputRoot, `${basename}.dump`);
  const client = new Client({ connectionString });
  let version: string;
  try {
    await client.connect();
    version = (
      await client.query("select current_setting('server_version') as version")
    ).rows[0].version;
  } finally {
    await client.end();
  }
  const toolVersion = (await command("pg_dump.exe", ["--version"])).trim();
  await command("pg_dump.exe", [
    "--format=custom",
    "--no-owner",
    "--no-acl",
    "--file",
    archive,
  ]);
  const contents = await command("pg_restore.exe", ["--list", archive]);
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
