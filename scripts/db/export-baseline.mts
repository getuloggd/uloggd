import {
  loopbackPostgres,
  postgresConnection,
} from "../../src/server/db/postgres-tls.js";
import nextEnv from "@next/env";
import { Client } from "pg";
import { spawn } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { readMigrations } from "./migration-runner";
nextEnv.loadEnvConfig(process.cwd(), true);
const baselinePath = "db/baseline/0200_postgresql_baseline.sql";
const baselineExists = await access(baselinePath).then(
  () => true,
  () => false,
);
if (baselineExists && !process.argv.includes("--replace"))
  throw new Error(
    "Baseline exists; use --replace only before its first deployment. Applied baselines are immutable.",
  );

const localUrl = process.env.BASELINE_DATABASE_URL;
// Every host pg could take from the URL, a `host` parameter included.
if (!localUrl || !loopbackPostgres(new URL(localUrl)))
  throw new Error(
    "Baseline export requires an explicit local restored database",
  );
const connection = new URL(localUrl);
const local = new Client({ connectionString: localUrl });
await local.connect();
try {
  // A restored provider dump can omit extension indexes. Bring every public
  // index into the fixture before generating the complete portable baseline.
  if (process.env.DIRECT_URL && process.env.DIRECT_URL !== localUrl) {
    const source = new Client({
      ...postgresConnection(process.env, "DIRECT_URL"),
      connectionTimeoutMillis: 10_000,
    });
    await source.connect();
    try {
      await source.query("begin read only");
      const { rows } = await source.query<{
        indexname: string;
        indexdef: string;
      }>("select indexname,indexdef from pg_indexes where schemaname='public'");
      const existing = new Set(
        (
          await local.query<{ indexname: string }>(
            "select indexname from pg_indexes where schemaname='public'",
          )
        ).rows.map((row) => row.indexname),
      );
      let restored = 0;
      for (const index of rows)
        if (!existing.has(index.indexname)) {
          await local.query(index.indexdef);
          restored++;
        }
      console.log(`Restored missing public indexes: ${restored}`);
      await source.query("rollback");
    } finally {
      await source.end();
    }
  }
  const {
    rows: [dependencies],
  } = await local.query(
    `select count(*)::int as count from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f' and pg_get_functiondef(p.oid) ~ '(^|[^a-z_])(auth[.]|request[.]jwt|net[.]|vault[.]|storage[.])[a-z_]'`,
  );
  if (dependencies.count)
    throw new Error(
      "Portable baseline still has provider function dependencies",
    );
  const tool = path.join(
    process.env.POSTGRES_TOOLS_DIR ?? ".migration-artifacts/tools/pgsql/bin",
    process.platform === "win32" ? "pg_dump.exe" : "pg_dump",
  );
  const sql = await new Promise<string>((resolve, reject) => {
    const child = spawn(
      tool,
      [
        "--schema-only",
        "--no-owner",
        "--schema=public",
        "--schema=private",
        "--schema=uloggd_auth",
        "--exclude-table=private.igdb_catalog_cache",
        "--exclude-table=private.push_config",
      ],
      {
        windowsHide: true,
        env: {
          ...process.env,
          PGHOST: connection.hostname,
          PGPORT: connection.port || "5432",
          PGDATABASE: connection.pathname.slice(1),
          PGUSER: decodeURIComponent(connection.username),
          PGPASSWORD: decodeURIComponent(connection.password),
          PGSSLMODE: "disable",
        },
      },
    );
    let output = "";
    child.stdout.on("data", (value: Buffer) => {
      output += value.toString();
    });
    child.stderr.resume();
    child.once("error", () =>
      reject(new Error("PostgreSQL schema export unavailable")),
    );
    child.once("close", (code) =>
      code === 0
        ? resolve(output)
        : reject(new Error("PostgreSQL schema export failed")),
    );
  });
  const header = `-- Portable PostgreSQL 17 baseline. No provider auth, SQL IGDB cache or database HTTP.\n-- Generated from the verified migrated fixture; preserves domain constraints, RLS and grants.\nDO $roles$ BEGIN\n  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='uloggd_anon') THEN CREATE ROLE uloggd_anon NOLOGIN NOINHERIT NOBYPASSRLS; END IF;\n  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='uloggd_authenticated') THEN CREATE ROLE uloggd_authenticated NOLOGIN NOINHERIT NOBYPASSRLS; END IF;\n  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='uloggd_backend') THEN CREATE ROLE uloggd_backend NOLOGIN NOINHERIT NOBYPASSRLS; END IF;\n  EXECUTE format('GRANT uloggd_anon,uloggd_authenticated TO uloggd_backend');\n  EXECUTE format('GRANT uloggd_backend TO %I',current_user);\nEND $roles$;\nCREATE SCHEMA IF NOT EXISTS extensions;\nCREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;\nCREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;\n`;
  const lines = sql
    .split(/\r?\n/)
    .filter(
      (line) =>
        !line.startsWith("\\") &&
        !/^CREATE SCHEMA public;/.test(line) &&
        !/^(GRANT|REVOKE|ALTER DEFAULT PRIVILEGES).*\b(anon|authenticated|service_role|supabase_[a-z_]+|uloggd_test)\b/.test(
          line,
        ),
    )
    .map((line) =>
      line === "SET row_security = off;" ? "SET row_security = on;" : line,
    );
  const covered = [
    ...(await readMigrations("db/drizzle")),
    ...(await readMigrations("db/migrations")),
  ];
  const ledger = covered
    .map(
      (migration) =>
        `INSERT INTO uloggd_migrations.schema_migrations(version,name,checksum) VALUES('${migration.version}','${migration.name}','${migration.checksum}');`,
    )
    .join("\n");
  const baseline =
    header +
    "GRANT USAGE ON SCHEMA extensions TO uloggd_anon,uloggd_authenticated,uloggd_backend;\n" +
    lines.join("\n") +
    "\n-- The baseline already includes these checked migrations.\n" +
    ledger +
    "\n";
  if (
    /\b(auth\.users|auth\.uid|auth\.jwt|request\.jwt|net\.http|supabase_admin)\b/.test(
      baseline,
    )
  )
    throw new Error("Provider dependency in baseline");
  await mkdir("db/baseline", { recursive: true });
  await writeFile(baselinePath, baseline);
  console.log(
    `Portable baseline exported (${Buffer.byteLength(baseline)} bytes)`,
  );
} finally {
  await local.end();
}
