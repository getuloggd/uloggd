import { createHash, randomUUID } from "node:crypto";
import type { Client } from "pg";
export const applicationSchemas = [
  "public",
  "private",
  "uloggd_auth",
  "uloggd_migrations",
];
const excluded = ["igdb_catalog_cache", "push_config"];

/** Definitions and counts only: no credentials, emails or row payloads leave SQL. */
export async function databaseIntegrity(client: Client) {
  await client.query("set time zone 'UTC'");
  const catalogs: Record<string, unknown[]> = {};
  const query = async (name: string, sql: string) => {
    catalogs[name] = (
      await client.query(
        sql,
        sql.includes("$2")
          ? [applicationSchemas, excluded]
          : [applicationSchemas],
      )
    ).rows;
  };
  await query(
    "constraints",
    `select n.nspname as schema,c.relname as table_name,p.conname,p.contype,p.convalidated,pg_get_constraintdef(p.oid) as definition from pg_constraint p join pg_class c on c.oid=p.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname=any($1) and c.relname<>all($2) order by 1,2,3`,
  );
  // Old PostgreSQL parse trees retain nested ANDs/array coercions that a restore
  // reparses canonically. Compare CHECKs after an actual SQL parser round trip,
  // never by stripping parentheses or weakening their expressions. TEMP only.
  const quote = (value: string) => '"' + value.replaceAll('"', '""') + '"';
  for (const row of catalogs.constraints as {
    schema: string;
    table_name: string;
    contype: string;
    definition: string;
  }[]) {
    if (row.contype !== "c") continue;
    const temporary = "integrity_" + randomUUID().replaceAll("-", "");
    await client.query(
      `create temporary table ${quote(temporary)} (like ${quote(row.schema)}.${quote(row.table_name)})`,
    );
    try {
      await client.query(
        `alter table ${quote(temporary)} add constraint integrity_check ${row.definition}`,
      );
      row.definition = (
        await client.query(
          "select pg_get_constraintdef(oid) as definition from pg_constraint where conrelid=$1::regclass and conname='integrity_check'",
          ["pg_temp." + temporary],
        )
      ).rows[0].definition;
    } finally {
      await client.query(`drop table pg_temp.${quote(temporary)}`);
    }
  }
  await query(
    "indexes",
    `select n.nspname as schema,c.relname as table_name,x.relname as name,i.indisvalid,i.indisready,pg_get_indexdef(i.indexrelid) as definition from pg_index i join pg_class c on c.oid=i.indrelid join pg_class x on x.oid=i.indexrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname=any($1) and c.relname<>all($2) order by 1,2,3`,
  );
  await query(
    "policies",
    `select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies where schemaname=any($1) and tablename<>all($2) order by 1,2,3`,
  );
  await query(
    "triggers",
    `select n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid) as definition from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname=any($1) and c.relname<>all($2) and not t.tgisinternal order by 1,2,3`,
  );
  await query(
    "functions",
    `select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as arguments,pg_get_functiondef(p.oid) as definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=any($1) and p.prokind='f' and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e') order by 1,2,3`,
  );
  await query(
    "rls",
    `select n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=any($1) and c.relkind in ('r','p') and c.relname<>all($2) order by 1,2`,
  );
  // Migration checksums protect against a schema restored without its ledger.
  catalogs.migrations = (
    await client.query(
      "select version,name,checksum from uloggd_migrations.schema_migrations order by version",
    )
  ).rows;
  const sequences = (
    await client.query(
      `select schemaname,sequencename,start_value,min_value,max_value,increment_by,cycle,cache_size,last_value from pg_sequences where schemaname=any($1) order by 1,2`,
      [applicationSchemas],
    )
  ).rows;
  catalogs.sequences = sequences;
  // Compare actual primary-key sets, not only the PK definitions and row counts.
  // Only a deterministic digest leaves PostgreSQL; no identities or row payloads.
  catalogs.primaryKeys = [];
  const primaryKeys = (
    await client.query<{
      schema: string;
      table_name: string;
      columns: string[];
    }>(
      `select n.nspname as schema,c.relname as table_name,array_agg(a.attname::text order by k.position) as columns from pg_constraint p join pg_class c on c.oid=p.conrelid join pg_namespace n on n.oid=c.relnamespace cross join lateral unnest(p.conkey) with ordinality k(attnum,position) join pg_attribute a on a.attrelid=c.oid and a.attnum=k.attnum where p.contype='p' and n.nspname=any($1) and c.relname<>all($2) group by n.nspname,c.relname order by 1,2`,
      [applicationSchemas, excluded],
    )
  ).rows;
  for (const key of primaryKeys) {
    const serialized = `jsonb_build_array(${key.columns.map(quote).join(",")})::text`;
    const {
      rows: [row],
    } = await client.query(
      `select md5(coalesce(string_agg(${serialized},E'\\n' order by ${serialized} collate "C"),'')) as digest from ${quote(key.schema)}.${quote(key.table_name)}`,
    );
    catalogs.primaryKeys.push({
      schema: key.schema,
      table_name: key.table_name,
      digest: row.digest,
    });
  }
  const invalid = (
    catalogs.indexes as { indisvalid: boolean; indisready: boolean }[]
  ).filter((row) => !row.indisvalid || !row.indisready).length;
  const unvalidated = (
    catalogs.constraints as { convalidated: boolean }[]
  ).filter((row) => !row.convalidated).length;
  return {
    fingerprint: createHash("sha256")
      .update(JSON.stringify(catalogs))
      .digest("hex"),
    invalidIndexes: invalid,
    unvalidatedConstraints: unvalidated,
    counts: Object.fromEntries(
      Object.entries(catalogs).map(([name, rows]) => [name, rows.length]),
    ),
    catalogs,
  };
}
