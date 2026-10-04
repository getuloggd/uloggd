import "server-only";
import { eq, desc, sql } from "drizzle-orm";
import { ownedDatabase } from "@/server/db/owned-database";
import { gameLists } from "@/server/db/schema/domain";
import type { AuthUser } from "@/server/auth/session";

export function readOwnerListOptions(owner: AuthUser, gameId: number) {
  return ownedDatabase(owner, (db) =>
    db
      .select({
        id: gameLists.id,
        name: gameLists.name,
        containsGame: sql<boolean>`exists(select 1 from public.game_list_items item where item.list_id=${gameLists.id} and item.igdb_id=${gameId})`,
      })
      .from(gameLists)
      .where(eq(gameLists.profileId, owner.id))
      .orderBy(desc(gameLists.updatedAt)),
  );
}
