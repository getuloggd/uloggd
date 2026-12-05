import "server-only";
import type { PoolClient } from "pg";
import { sql } from "drizzle-orm";
import { backendOwnedDatabase } from "@/server/db/owned-database";
import { settleDatabase } from "@/server/db/settle-database";
import type { XboxPlayer } from "@/integrations/xbox/xbox-services";
import type { XboxConnection } from "../xbox-connection";

/**
 * The Xbox link's database calls. The writes run as `uloggd_backend` for the
 * account the session established, never one named by a request body, and
 * the functions check that again (0148).
 */
type Owner = { id: string; mfaVerified: boolean; passkeyVerified?: boolean };
type Sealed = { sealed: string; keyId: string } | null;

export function connectXbox(owner: Owner, player: XboxPlayer, token: Sealed) {
  return settleDatabase(
    backendOwnedDatabase(owner, (db) =>
      db.execute(
        sql`select public.connect_xbox(target=>${owner.id}::uuid,xuid=>${player.xuid},gamertag=>${player.gamertag},gamerpic_url=>${player.gamerpicUrl},sealed_token=>${token?.sealed ?? null},token_key=>${token?.keyId ?? null})`,
      ),
    ),
  );
}

/**
 * Takes the stored grant for one sync (claim_xbox_sync): `claimed` with the
 * sealed token, `busy` when another sync took it within the minute, or
 * `missing`. Atomic, so two replicas never redeem the same refresh token.
 */
export async function claimXboxSync(owner: Owner) {
  const rows = await backendOwnedDatabase(owner, (db) =>
    db.execute<{
      outcome: "claimed" | "busy" | "missing";
      xuid: string | null;
      sealed_token: string | null;
      token_key: string | null;
    }>(
      sql`select outcome, xuid, sealed_token, token_key from public.claim_xbox_sync(${owner.id}::uuid)`,
    ),
  );
  return (
    rows.rows[0] ?? {
      outcome: "missing" as const,
      xuid: null,
      sealed_token: null,
      token_key: null,
    }
  );
}

export function recordXboxSync(
  owner: Owner,
  player: XboxPlayer,
  token: Sealed,
) {
  return backendOwnedDatabase(owner, (db) =>
    db.execute(
      sql`select public.record_xbox_sync(target=>${owner.id}::uuid,xuid=>${player.xuid},gamertag=>${player.gamertag},gamerpic_url=>${player.gamerpicUrl},sealed_token=>${token?.sealed ?? null},token_key=>${token?.keyId ?? null})`,
    ),
  );
}

/** Drops the grant Microsoft refused (or none, with null) and asks for a reconnect. */
export function markXboxReconnect(owner: Owner, failedToken: string | null) {
  return backendOwnedDatabase(owner, (db) =>
    db.execute(
      sql`select public.mark_xbox_reconnect(${owner.id}::uuid, ${failedToken})`,
    ),
  );
}

/** The owner's own link, read as the owner: the row policy shows nobody else's. */
export async function readXboxConnection(
  client: PoolClient,
): Promise<XboxConnection | null> {
  const { rows } = await client.query<XboxConnection>(
    `select xuid, gamertag, gamerpic_url, status,
            to_char(linked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as linked_at,
            to_char(synced_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as synced_at
       from public.xbox_accounts
      where profile_id = private.current_profile_id()`,
  );
  return rows[0] ?? null;
}
