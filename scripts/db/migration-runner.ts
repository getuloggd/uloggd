import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Client } from "pg";

export type Migration = {
  version: string;
  name: string;
  sql: string;
  checksum: string;
};

export async function readMigrations(root: string): Promise<Migration[]> {
  const names = (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && /^\d+_.+\.sql$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const migrations = await Promise.all(
    names.map(async (name) => {
      const sql = await readFile(path.join(root, name), "utf8");
      return {
        name,
        version: name.split("_", 1)[0],
        sql,
        checksum: createHash("sha256").update(sql).digest("hex"),
      };
    }),
  );
  if (
    new Set(migrations.map((migration) => migration.version)).size !==
    migrations.length
  )
    throw new Error("Duplicate migration version");
  return migrations;
}

/** A locked, checksummed ledger that uses only standard PostgreSQL. */
export async function applyMigrations(client: Client, migrations: Migration[]) {
  await client.query("select pg_advisory_lock(72707370)");
  try {
    await client.query(`create schema if not exists uloggd_migrations;
      revoke all on schema uloggd_migrations from public;
      create table if not exists uloggd_migrations.schema_migrations (
        version text primary key, name text not null, checksum text not null,
        applied_at timestamptz not null default now()
      )`);
    for (const migration of migrations) {
      const existing = (
        await client.query<{ checksum: string }>(
          "select checksum from uloggd_migrations.schema_migrations where version=$1",
          [migration.version],
        )
      ).rows[0];
      if (existing) {
        if (existing.checksum !== migration.checksum)
          throw new Error(`Applied migration was changed: ${migration.name}`);
        console.log(`${migration.name}: already applied`);
        continue;
      }
      await client.query("begin");
      try {
        await client.query(
          "set local lock_timeout='8s'; set local statement_timeout='120s'",
        );
        await client.query(migration.sql);
        await client.query(
          "insert into uloggd_migrations.schema_migrations(version,name,checksum) values($1,$2,$3)",
          [migration.version, migration.name, migration.checksum],
        );
        await client.query("commit");
        console.log(`${migration.name}: applied`);
      } catch (error) {
        await client.query("rollback").catch(() => {});
        throw error;
      }
    }
  } finally {
    await client.query("select pg_advisory_unlock(72707370)").catch(() => {});
  }
}
