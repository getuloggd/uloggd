import "server-only";
import type { PoolClient } from "pg";
import type {
  DeveloperApp,
  DeveloperAppKey,
} from "@/features/developers/app-types";

/**
 * The developer portal's reads and writes (db/migrations/0114). Each runs as
 * the signed-in account, so the table's policies decide what is reachable:
 * another account's app is simply not there.
 */

// `arcade`: the app's game on Arcade in one line (0129), or null for an app
// without one. The function answers the owner alone and never refuses, so a
// list with one odd row still reads whole.
const APP_SHAPE = `a.id, a.name, a.description, a.icon_url, a.scopes,
  a.created_at, a.updated_at,
  (select count(*) from public.api_keys k
    where k.app_id = a.id and k.revoked_at is null)::int as active_keys,
  (select max(k.last_used_at) from public.api_keys k
    where k.app_id = a.id) as last_used_at,
  public.arcade_owner_summary(a.id) as arcade`;

const KEY_SHAPE = `id, name, prefix, scopes, last_used_at, expires_at,
  revoked_at, created_at`;

/** Most recently changed first: the order the portal's home reads them in. */
export async function listApps(client: PoolClient, profileId: string) {
  const { rows } = await client.query<DeveloperApp>(
    `select ${APP_SHAPE} from public.developer_apps a
      where a.profile_id = $1
      order by a.updated_at desc, a.created_at desc`,
    [profileId],
  );
  return rows;
}

export async function readApp(client: PoolClient, id: string) {
  const { rows } = await client.query<DeveloperApp>(
    `select ${APP_SHAPE} from public.developer_apps a where a.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function listAppKeys(client: PoolClient, appId: string) {
  const { rows } = await client.query<DeveloperAppKey>(
    `select ${KEY_SHAPE} from public.api_keys
      where app_id = $1
      order by revoked_at nulls first, created_at desc`,
    [appId],
  );
  return rows;
}

export async function createApp(
  client: PoolClient,
  name: string,
  description: string,
) {
  const { rows } = await client.query<{ id: string }>(
    `select id from public.create_developer_app(app_name => $1, app_description => $2)`,
    [name, description],
  );
  return rows[0]?.id ?? null;
}

/** Name and description; the row is only there if it is the caller's. */
export async function describeApp(
  client: PoolClient,
  id: string,
  fields: { name?: string; description?: string },
) {
  const { rows } = await client.query<{ id: string }>(
    `update public.developer_apps
        set name = coalesce($2, name),
            description = coalesce($3, description),
            updated_at = now()
      where id = $1
      returning id`,
    [id, fields.name ?? null, fields.description ?? null],
  );
  return rows.length > 0;
}

/** The app's permissions, copied onto its live keys in the same call. */
export async function setAppScopes(
  client: PoolClient,
  id: string,
  scopes: string[],
) {
  const { rows } = await client.query<{ done: boolean }>(
    "select public.set_developer_app_scopes($1, $2::text[]) as done",
    [id, scopes],
  );
  return rows[0]?.done ?? false;
}

export async function setAppIcon(
  client: PoolClient,
  id: string,
  iconUrl: string | null,
) {
  const { rows } = await client.query<{ id: string }>(
    `update public.developer_apps
        set icon_url = $2, updated_at = now()
      where id = $1
      returning id`,
    [id, iconUrl],
  );
  return rows.length > 0;
}

export async function deleteApp(client: PoolClient, id: string) {
  const { rows } = await client.query<{ id: string }>(
    "delete from public.developer_apps where id = $1 returning id",
    [id],
  );
  return rows.length > 0;
}

/** A key on one of the caller's apps, with the app's permissions. */
export async function createAppKey(
  client: PoolClient,
  appId: string,
  name: string,
  expiresInDays: number | null,
) {
  const { rows } = await client.query<{
    id: string;
    token: string;
    prefix: string;
    created_at: string;
  }>(
    `select id, token, prefix, created_at
       from public.create_app_key(
         target_app => $1, key_name => $2,
         key_expires => case when $3::numeric is null then null
                             else now() + ($3 || ' days')::interval end)`,
    [appId, name, expiresInDays],
  );
  return rows[0] ?? null;
}
