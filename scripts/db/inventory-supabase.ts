import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { loadEnvConfig } from "@next/env";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";

loadEnvConfig(process.cwd(), true);

const client = new Client({ ...postgresConnection(process.env, "DIRECT_URL") });
const output = path.resolve(".migration-artifacts/inventory.json");

async function rows(sql: string) {
  return (await client.query(sql)).rows;
}

async function main() {
  try {
    await client.connect();
    await client.query("begin read only; set local statement_timeout='30s'");
    const server = await rows(
      "select current_setting('server_version') as version, current_user as database_role",
    );
    const functions = await rows(`select n.nspname as schema, p.proname as name,
    pg_get_function_identity_arguments(p.oid) as arguments,
    pg_get_functiondef(p.oid) as definition, p.prosecdef as security_definer,
    p.proacl::text as grants
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','private') and p.prokind in ('f','p')
    and not exists(select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')
    order by n.nspname,p.proname,p.oid`);
    const policies = await rows(
      "select * from pg_policies where schemaname in ('public','private') order by schemaname,tablename,policyname",
    );
    const constraints =
      await rows(`select n.nspname as schema,c.relname as table_name,
    co.conname as name,pg_get_constraintdef(co.oid) as definition,
    nr.nspname as referenced_schema,cr.relname as referenced_table
    from pg_constraint co join pg_class c on c.oid=co.conrelid
    join pg_namespace n on n.oid=c.relnamespace
    left join pg_class cr on cr.oid=co.confrelid
    left join pg_namespace nr on nr.oid=cr.relnamespace
    where n.nspname in ('public','private') order by n.nspname,c.relname,co.conname`);
    const triggers =
      await rows(`select n.nspname as schema,c.relname as table_name,
    t.tgname as name,pg_get_triggerdef(t.oid) as definition
    from pg_trigger t join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','private','auth') and not t.tgisinternal
    order by n.nspname,c.relname,t.tgname`);
    const grants = await rows(
      "select * from information_schema.role_table_grants where table_schema in ('public','private') order by table_schema,table_name,grantee,privilege_type",
    );
    const columnGrants = await rows(
      "select * from information_schema.column_privileges where table_schema in ('public','private') order by table_schema,table_name,column_name,grantee,privilege_type",
    );
    const roles = await rows(
      "select rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolbypassrls from pg_roles order by rolname",
    );
    const extensions = await rows(
      "select e.extname,e.extversion,n.nspname as schema from pg_extension e join pg_namespace n on n.oid=e.extnamespace order by e.extname",
    );
    const relations =
      await rows(`select n.nspname as schema,c.relname as name,c.relkind,c.relrowsecurity,c.relforcerowsecurity,
    pg_total_relation_size(c.oid)::text as bytes,c.relacl::text as grants
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','private','auth','uloggd_auth') and c.relkind in ('r','p','v','m') order by n.nspname,c.relname`);
    const columns =
      await rows(`select table_schema,table_name,column_name,ordinal_position,data_type,udt_schema,udt_name,is_nullable,column_default
    from information_schema.columns where table_schema in ('public','private','auth') order by table_schema,table_name,ordinal_position`);
    const counts = (
      await rows(`select
    (select count(*)::int from auth.users) as users,
    (select count(*)::int from public.profiles) as profiles,
    (select count(*)::int from auth.identities) as identities,
    (select count(*)::int from auth.users where encrypted_password is not null and encrypted_password<>'') as passwords,
    (select count(*)::int from auth.users where email_confirmed_at is not null) as confirmed_emails,
    (select count(*)::int from auth.users where email is null or email='') as missing_emails,
    (select count(*)::int from (select lower(email) from auth.users where email is not null and email<>'' group by lower(email) having count(*)>1) d) as duplicate_emails,
    (select count(*)::int from public.profiles p left join auth.users u on u.id=p.id where u.id is null) as orphan_profiles,
    (select count(*)::int from auth.users u left join public.profiles p on p.id=u.id where p.id is null) as users_without_profiles`)
    )[0];
    const identities = await rows(
      "select provider,count(*)::int as count from auth.identities group by provider order by provider",
    );
    const factors = await rows(
      "select factor_type,status,count(*)::int as count from auth.mfa_factors group by factor_type,status order by factor_type,status",
    );
    await client.query("commit");
    const dependencyPattern =
      /auth\.(?:uid|jwt|users|identities|sessions)|request\.jwt\.claims|net\.|vault\.|storage\.|realtime\./i;
    const dependentFunctions = functions.filter((row) =>
      dependencyPattern.test(row.definition),
    );
    const dependentPolicies = policies.filter((row) =>
      dependencyPattern.test(`${row.qual} ${row.with_check}`),
    );
    const inventory = {
      capturedAt: new Date().toISOString(),
      server,
      counts,
      identities,
      factors,
      functions,
      policies,
      constraints,
      triggers,
      grants,
      columnGrants,
      roles,
      extensions,
      relations,
      columns,
    };
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify(inventory, null, 2));
    console.log(
      JSON.stringify(
        {
          capturedAt: inventory.capturedAt,
          counts,
          identities,
          factors,
          functions: functions.length,
          dependentFunctions: dependentFunctions.map(
            (row) => `${row.schema}.${row.name}`,
          ),
          policies: policies.length,
          dependentPolicies: dependentPolicies.length,
          foreignKeysToAuth: constraints
            .filter((row) => row.referenced_schema === "auth")
            .map((row) => `${row.schema}.${row.table_name}.${row.name}`),
          authTriggers: triggers
            .filter((row) => row.schema === "auth")
            .map((row) => row.name),
          extensions: extensions.map((row) => row.extname),
          output,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    await client.query("rollback").catch(() => {});
    console.error(
      "Database inventory failed",
      error instanceof Error ? error.name : "unknown_error",
    );
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

void main();
