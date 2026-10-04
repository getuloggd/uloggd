import "server-only";
import { sql } from "drizzle-orm";
import { backendOwnedDatabase } from "@/server/db/owned-database";
import { settleDatabase } from "@/server/db/settle-database";
import type { AuthUser } from "@/server/auth/session";

/** Values come only from a verified provider callback, never the browser body. */
export function connectSteam(
  owner: AuthUser,
  steamId: string,
  persona: string | null,
) {
  return settleDatabase(
    backendOwnedDatabase(owner, (db) =>
      db.execute(
        sql`select public.connect_steam(target=>${owner.id}::uuid,steam_id=>${steamId},persona=>${persona})`,
      ),
    ),
  );
}
export function connectTwitch(
  owner: AuthUser,
  handle: string,
  channelId: string,
) {
  return settleDatabase(
    backendOwnedDatabase(owner, (db) =>
      db.execute(
        sql`select public.connect_twitch(target=>${owner.id}::uuid,handle=>${handle},channel_id=>${channelId})`,
      ),
    ),
  );
}
