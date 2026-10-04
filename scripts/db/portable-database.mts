import nextEnv from "@next/env";
import { Client } from "pg";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

nextEnv.loadEnvConfig(process.cwd(), true);
const directory = path.resolve(
  process.env.PORTABLE_DATABASE_DIR ?? ".migration-artifacts/portable-database",
);
const tools = path.resolve(
  process.env.POSTGRES_TOOLS_DIR ?? ".migration-artifacts/tools/pgsql/bin",
);
const schemas = ["public", "private", "uloggd_auth", "uloggd_migrations"];
const identifier = (value: string) => '"' + value.replaceAll('"', '""') + '"';
const roles = ["uloggd_anon", "uloggd_authenticated", "uloggd_backend"];
const archive = path.join(directory, "database.dump");

async function command(name: string, args: string[], url: string) {
  const connection = new URL(url);
  return new Promise<void>((resolve, reject) => {
    const child = spawn(
      path.join(tools, name + (process.platform === "win32" ? ".exe" : "")),
      args,
      {
        windowsHide: true,
        env: {
          ...process.env,
          PGHOST: connection.hostname,
          PGPORT: connection.port || "5432",
          PGDATABASE: decodeURIComponent(connection.pathname.slice(1)),
          PGUSER: decodeURIComponent(connection.username),
          PGPASSWORD: decodeURIComponent(connection.password),
          PGSSLMODE:
            connection.searchParams.get("sslmode") ??
            (connection.hostname === "127.0.0.1" ||
            connection.hostname === "localhost"
              ? "disable"
              : "require"),
        },
      },
    );
    let diagnostics = "";
    child.stdout.resume();
    child.stderr.on("data", (value) => {
      diagnostics += value;
    });
    child.once("error", () =>
      reject(new Error("PostgreSQL executable unavailable")),
    );
    child.once("close", async (code) => {
      await writeFile(path.join(directory, name + ".private.log"), diagnostics);
      if (code === 0) resolve();
      else
        reject(
          new Error(
            `Portable ${name} failed (${code}); inspect private diagnostics`,
          ),
        );
    });
  });
}

const prepare = `DO $roles$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='uloggd_anon') THEN CREATE ROLE uloggd_anon NOLOGIN NOINHERIT NOBYPASSRLS; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='uloggd_authenticated') THEN CREATE ROLE uloggd_authenticated NOLOGIN NOINHERIT NOBYPASSRLS; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='uloggd_backend') THEN CREATE ROLE uloggd_backend NOLOGIN NOINHERIT NOBYPASSRLS; END IF;
  EXECUTE format('GRANT uloggd_anon,uloggd_authenticated TO uloggd_backend');
  EXECUTE format('GRANT uloggd_backend TO %I',current_user);
END $roles$;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
`;

async function counts(client: Client) {
  const result: Record<string, number> = {};
  const tables = (
    await client.query<{ schema: string; name: string }>(
      "select schemaname as schema,tablename as name from pg_tables where schemaname=any($1) and tablename not in ('igdb_catalog_cache','push_config') order by schemaname,tablename",
      [schemas],
    )
  ).rows;
  for (const table of tables)
    result[`${table.schema}.${table.name}`] = Number(
      (
        await client.query(
          `select count(*) from ${identifier(table.schema)}.${identifier(table.name)}`,
        )
      ).rows[0].count,
    );
  return result;
}

async function main() {
  const restore = process.argv.includes("restore");
  const url = restore
    ? process.env.TARGET_DATABASE_URL
    : process.env.DIRECT_URL;
  if (!url)
    throw new Error(
      restore ? "TARGET_DATABASE_URL is required" : "DIRECT_URL is required",
    );
  await mkdir(directory, { recursive: true });
  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: 10000,
  });
  await client.connect();
  try {
    if (restore) {
      const manifest = JSON.parse(
        await readFile(path.join(directory, "manifest.json"), "utf8"),
      ) as {
        sha256: string;
        grantsSha256: string;
        counts: Record<string, number>;
      };
      const bytes = await readFile(archive);
      const grants = await readFile(path.join(directory, "grants.sql"), "utf8");
      if (
        createHash("sha256").update(bytes).digest("hex") !== manifest.sha256 ||
        createHash("sha256").update(grants).digest("hex") !==
          manifest.grantsSha256
      )
        throw new Error("Portable archive checksum mismatch");
      const present = Number(
        (
          await client.query(
            "select count(*) from pg_tables where schemaname=any($1)",
            [schemas],
          )
        ).rows[0].count,
      );
      if (present !== 0)
        throw new Error(
          "Restore target must be empty; existing tables are never overwritten",
        );
      await client.query(prepare);
      await command(
        "pg_restore",
        [
          "--exit-on-error",
          "--no-owner",
          "--no-acl",
          "--dbname",
          new URL(url).pathname.slice(1),
          archive,
        ],
        url,
      );
      await client.query("begin");
      try {
        await client.query(grants);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
      const restored = await counts(client);
      if (JSON.stringify(restored) !== JSON.stringify(manifest.counts))
        throw new Error("Restored row counts differ; keep the target offline");
      const dependency = (
        await client.query(
          "select to_regnamespace('auth') is not null as legacy_auth, to_regnamespace('net') is not null as network_extension, to_regclass('private.igdb_catalog_cache') is not null as sql_cache",
        )
      ).rows[0];
      if (Object.values(dependency).some(Boolean))
        throw new Error("Unexpected provider schema in restore target");
      console.log(
        JSON.stringify({
          restored: true,
          tables: Object.keys(restored).length,
          users: restored["uloggd_auth.user"],
          profiles: restored["public.profiles"],
          countsMatch: true,
          providerSchemas: false,
        }),
      );
      return;
    }
    if (
      !(
        await client.query(
          "select to_regclass('uloggd_auth.user') is not null as ready",
        )
      ).rows[0].ready
    )
      throw new Error(
        "Native authentication must be installed before a portable export",
      );
    await client.query("begin isolation level repeatable read read only");
    const snapshot = (
      await client.query("select pg_export_snapshot() as snapshot")
    ).rows[0].snapshot;
    const tableCounts = await counts(client);
    const privileges = (
      await client.query<{ sql: string }>(
        `select format('GRANT %s ON %s %I.%I TO %I;',a.privilege_type,case when c.relkind='S' then 'SEQUENCE' else 'TABLE' end,n.nspname,c.relname,r.rolname) as sql
      from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee
      where n.nspname=any($1) and r.rolname=any($2) and c.relkind in ('r','p','v','m','S') and c.relname not in ('igdb_catalog_cache','push_config')
      union all select format('GRANT %s (%I) ON TABLE %I.%I TO %I;',a.privilege_type,col.attname,n.nspname,c.relname,r.rolname)
      from pg_attribute col join pg_class c on c.oid=col.attrelid join pg_namespace n on n.oid=c.relnamespace cross join lateral aclexplode(col.attacl) a join pg_roles r on r.oid=a.grantee
      where n.nspname=any($1) and r.rolname=any($2)
      union all select format('GRANT EXECUTE ON FUNCTION %I.%I(%s) TO %I;',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),r.rolname)
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace cross join lateral aclexplode(p.proacl) a join pg_roles r on r.oid=a.grantee
      where n.nspname=any($1) and r.rolname=any($2) and p.prokind='f' order by sql`,
        [schemas, roles],
      )
    ).rows;
    const indexes = (
      await client.query<{ indexdef: string }>(
        "select indexdef from pg_indexes where schemaname='public' order by indexname",
      )
    ).rows;
    const grants =
      `REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA private,uloggd_auth,uloggd_migrations FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public,private,uloggd_auth FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public,private,uloggd_auth FROM PUBLIC;
GRANT USAGE ON SCHEMA public,private,extensions TO uloggd_anon,uloggd_authenticated,uloggd_backend;
GRANT USAGE ON SCHEMA uloggd_auth TO uloggd_backend;
ALTER DEFAULT PRIVILEGES IN SCHEMA uloggd_auth GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO uloggd_backend;
` +
      privileges.map((row) => row.sql).join("\n") +
      "\n" +
      indexes
        .map(
          (row) =>
            row.indexdef.replace(
              /^CREATE (UNIQUE )?INDEX /,
              "CREATE $1INDEX IF NOT EXISTS ",
            ) + ";",
        )
        .join("\n") +
      "\n";
    await writeFile(path.join(directory, "grants.sql"), grants);
    await command(
      "pg_dump",
      [
        "--format=custom",
        "--no-owner",
        "--no-acl",
        `--snapshot=${snapshot}`,
        ...schemas.map((schema) => `--schema=${schema}`),
        "--exclude-table=private.igdb_catalog_cache",
        "--exclude-table=private.push_config",
        "--file",
        archive,
      ],
      url,
    );
    await client.query("commit");
    const sha256 = createHash("sha256")
      .update(await readFile(archive))
      .digest("hex");
    await writeFile(
      path.join(directory, "manifest.json"),
      JSON.stringify(
        {
          capturedAt: new Date().toISOString(),
          sha256,
          grantsSha256: createHash("sha256").update(grants).digest("hex"),
          counts: tableCounts,
        },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({
        exported: true,
        tables: Object.keys(tableCounts).length,
        users: tableCounts["uloggd_auth.user"],
        profiles: tableCounts["public.profiles"],
        snapshotConsistent: true,
      }),
    );
  } finally {
    await client.query("rollback").catch(() => {});
    await client.end();
  }
}
void main().catch((error) => {
  console.error(
    error instanceof Error
      ? error.message
      : "Portable database operation failed",
  );
  process.exitCode = 1;
});
