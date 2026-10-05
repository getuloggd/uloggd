import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import {
  applyMigrations,
  readMigrations,
} from "../../scripts/db/migration-runner";
import { DATABASE_URL } from "./harness.mts";

test(
  "the complete baseline bootstraps a blank vanilla PostgreSQL database",
  {
    skip:
      !DATABASE_URL ||
      !["localhost", "127.0.0.1"].includes(new URL(DATABASE_URL).hostname),
    timeout: 30000,
  },
  async () => {
    const root = new Client({ connectionString: DATABASE_URL });
    await root.connect();
    const name = "baseline_" + randomUUID().replaceAll("-", "");
    const url = new URL(DATABASE_URL);
    url.pathname = "/" + name;
    const target = new Client({ connectionString: url.toString() });
    try {
      await root.query(`create database ${name}`);
      await target.connect();
      await applyMigrations(target, await readMigrations("db/baseline"));
      await applyMigrations(target, await readMigrations("db/drizzle"));
      await applyMigrations(target, await readMigrations("db/migrations"));
      const {
        rows: [state],
      } =
        await target.query(`select (select count(*)::int from pg_tables where schemaname='public') as tables,
      (select count(*)::int from pg_policies where schemaname in ('public','private')) as policies,
      to_regnamespace('auth') is null as no_legacy_auth,
      to_regnamespace('net') is null as no_network_extension,
      to_regclass('private.igdb_catalog_cache') is null as no_sql_catalog,
      to_regclass('uloggd_auth.session') is not null as native_sessions`);
      assert.ok(state.tables >= 42);
      assert.ok(state.policies >= 92);
      assert.equal(state.no_legacy_auth, true);
      assert.equal(state.no_network_extension, true);
      assert.equal(state.no_sql_catalog, true);
      assert.equal(state.native_sessions, true);
      const id = randomUUID();
      await target.query(
        'insert into uloggd_auth."user"(id,name,email,email_verified) values($1,$2,$3,true)',
        [id, "Provider name must stay private", "fixture@baseline.test"],
      );
      const {
        rows: [profile],
      } = await target.query(
        "select id,username,display_name,avatar_url from public.profiles where id=$1",
        [id],
      );
      assert.equal(profile.id, id);
      assert.equal(profile.username, null);
      assert.equal(profile.display_name, null);
      assert.equal(profile.avatar_url, null);
      await target.query("set role uloggd_anon");
      await assert.rejects(
        target.query('select email from uloggd_auth."user"'),
        { code: "42501" },
      );
      await assert.rejects(
        target.query("select birth_date from public.profiles"),
        { code: "42501" },
      );
      await target.query("select id,username from public.profiles");
    } finally {
      await target.end().catch(() => {});
      await root.query(`drop database if exists ${name} with (force)`);
      await root.end();
    }
  },
);
