import nextEnv from "@next/env";
import { Client } from "pg";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
nextEnv.loadEnvConfig(process.cwd(), true);
const client = new Client({
  ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
  connectionTimeoutMillis: 10000,
});
try {
  await client.connect();
  await client.query("set role uloggd_catalog");
  const result = (
    await client.query(`select count(*)::int as games,
    count(*) filter(where id<>(payload->>'id')::bigint or slug is distinct from payload->>'slug' or name is distinct from payload->>'name')::int as invalid_documents,
    pg_database_size(current_database()) as database_bytes,pg_indexes_size('catalog.games') as index_bytes,
    (select count(*) from pg_index i join pg_class c on c.oid=i.indrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='catalog' and not i.indisvalid)::int as invalid_indexes,
    to_regclass('public.profiles') is not null as has_product_tables,
    to_regnamespace('uloggd_auth') is not null as has_auth_schema
    from catalog.games`)
  ).rows[0];
  if (
    result.invalid_documents ||
    result.invalid_indexes ||
    result.has_product_tables ||
    result.has_auth_schema ||
    Number(result.database_bytes) >= 8 * 1024 ** 3
  )
    throw new Error("Catalog validation failed");
  console.log(JSON.stringify({ valid: true, ...result }));
} finally {
  await client.end();
}
