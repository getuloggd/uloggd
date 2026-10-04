import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { config } from "dotenv";
import { Client } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../../src/server/db/schema/auth";
import {
  migrateCredentialRecord,
  migrateIdentityRecord,
  migrateUserRecord,
  type LegacyIdentity,
  type LegacyUser,
} from "./legacy-user-records";

config({ path: ".env.local", quiet: true });

/** Offline cutover tooling only. Application modules never import this file. */
async function main() {
  const apply = process.argv.includes("--apply");
  const client = new Client({
    ...postgresConnection(process.env, "DIRECT_URL"),
  });
  await client.connect();
  const database = drizzle(client, { schema });
  const summary = {
    dryRun: !apply,
    sourceUsers: 0,
    sourcePasswords: 0,
    sourceOAuthIdentities: 0,
    insertedUsers: 0,
    insertedAccounts: 0,
    mfaReenrollment: 0,
    passkeyReenrollment: 0,
    batches: 0,
  };
  try {
    if (apply) await client.query("select pg_advisory_lock(72707371)");
    const {
      rows: [invalid],
    } = await client.query(`select
      (select count(*)::int from (select lower(btrim(email)) from auth.users group by lower(btrim(email)) having count(*)>1) d) as duplicate_emails,
      (select count(*)::int from auth.users where email is null or btrim(email)='') as missing_emails,
      (select count(*)::int from auth.identities i left join auth.users u on u.id=i.user_id where u.id is null) as orphan_identities,
      (select count(*)::int from auth.users s join uloggd_auth."user" n on lower(n.email)=lower(btrim(s.email)) where n.id<>s.id) as email_ownership_collisions,
      (select count(*)::int from auth.identities i join uloggd_auth.account a on a.provider_id=i.provider and a.account_id=i.provider_id where a.user_id<>i.user_id) as provider_ownership_collisions,
      (select count(*)::int from auth.users u join uloggd_auth.account a on a.provider_id='credential' and a.account_id=u.id::text where a.user_id<>u.id) as credential_ownership_collisions`);
    if (Object.values(invalid).some((count) => count !== 0))
      throw new Error("Legacy identity collision preflight failed");
    let cursor: string | null = null;
    for (;;) {
      await client.query(apply ? "begin" : "begin read only");
      try {
        await client.query(
          "set local statement_timeout='30s'; set local lock_timeout='8s'",
        );
        const users: LegacyUser[] = (
          await client.query<LegacyUser>(
            `select u.id,u.email,u.encrypted_password,u.email_confirmed_at,u.created_at,u.updated_at,u.last_sign_in_at,
          exists(select 1 from auth.mfa_factors f where f.user_id=u.id and f.status='verified') as has_mfa,
          exists(select 1 from auth.webauthn_credentials p where p.user_id=u.id) as has_passkey
          from auth.users u where ($1::uuid is null or u.id>$1::uuid) order by u.id limit 200`,
            [cursor],
          )
        ).rows;
        if (!users.length) {
          await client.query("commit");
          break;
        }
        const identities = (
          await client.query<LegacyIdentity>(
            `select id,user_id,provider,provider_id,email,identity_data,created_at,updated_at,last_sign_in_at
          from auth.identities where user_id=any($1::uuid[]) order by id`,
            [users.map((user) => user.id)],
          )
        ).rows;
        const userRecords = users.map(migrateUserRecord);
        const credentialRecords = users.flatMap((user) => {
          const value = migrateCredentialRecord(user);
          return value ? [value] : [];
        });
        const identityRecords = identities.flatMap((identity) => {
          const value = migrateIdentityRecord(identity);
          return value ? [value] : [];
        });
        summary.sourceUsers += users.length;
        summary.sourcePasswords += credentialRecords.length;
        summary.sourceOAuthIdentities += identityRecords.length;
        summary.mfaReenrollment += users.filter((user) => user.has_mfa).length;
        summary.passkeyReenrollment += users.filter(
          (user) => user.has_passkey,
        ).length;
        if (apply) {
          summary.insertedUsers += (
            await database
              .insert(schema.user)
              .values(userRecords)
              .onConflictDoNothing({ target: schema.user.id })
              .returning({ id: schema.user.id })
          ).length;
          const accounts = [...credentialRecords, ...identityRecords];
          if (accounts.length)
            summary.insertedAccounts += (
              await database
                .insert(schema.account)
                .values(accounts)
                .onConflictDoNothing({
                  target: [schema.account.providerId, schema.account.accountId],
                })
                .returning({ id: schema.account.id })
            ).length;
          // A conflicting provider identity must never silently become another person's login.
          const mismatches = (
            await client.query(
              `select count(*)::int as count from auth.identities i
            join uloggd_auth.account a on a.provider_id=i.provider and a.account_id=i.provider_id
            where i.user_id=any($1::uuid[]) and a.user_id<>i.user_id`,
              [users.map((user) => user.id)],
            )
          ).rows[0].count;
          if (mismatches !== 0)
            throw new Error("Provider identity ownership mismatch");
        }
        await client.query("commit");
        summary.batches++;
        cursor = users[users.length - 1].id;
      } catch (error) {
        await client.query("rollback").catch(() => {});
        throw error;
      }
    }
    if (apply) {
      const counts = (
        await client.query(`select
        (select count(*)::int from auth.users u left join uloggd_auth."user" n on n.id=u.id where n.id is null) as missing_users,
        (select count(*)::int from auth.users u left join uloggd_auth.account a on a.user_id=u.id and a.provider_id='credential' where u.encrypted_password<>'' and a.id is null) as missing_passwords,
        (select count(*)::int from public.profiles p left join uloggd_auth."user" u on u.id=p.id where u.id is null) as orphan_profiles`)
      ).rows[0];
      if (Object.values(counts).some((count) => count !== 0))
        throw new Error("Migration completeness validation failed");
    }
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    if (apply)
      await client.query("select pg_advisory_unlock(72707371)").catch(() => {});
    await client.end();
  }
}

void main().catch((error: unknown) => {
  // Driver errors may contain an email or password parameter. Report only a safe category.
  console.error(
    "User migration failed",
    error instanceof Error ? error.name : "unknown_error",
  );
  process.exitCode = 1;
});
