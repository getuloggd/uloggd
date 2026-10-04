import "server-only";
import { and, eq, ilike, isNotNull, or, inArray, desc } from "drizzle-orm";
import { ownedDatabase } from "@/server/db/owned-database";
import { profiles, userGames } from "@/server/db/schema/domain";
import type { AuthUser } from "@/server/auth/session";

export function searchCatalogPeople(query: string) {
  const pattern = `%${query.replace(/[\\%_]/g, (character) => "\\" + character)}%`;
  return ownedDatabase(null, (db) =>
    db
      .select({
        id: profiles.id,
        username: profiles.username,
        display_name: profiles.displayName,
        avatar_url: profiles.avatarUrl,
        verified: profiles.verified,
      })
      .from(profiles)
      .where(
        and(
          isNotNull(profiles.username),
          or(
            ilike(profiles.username, pattern),
            ilike(profiles.displayName, pattern),
          ),
        ),
      )
      .orderBy(desc(profiles.verified))
      .limit(4),
  );
}
export function readCustomCoverScope(viewer: AuthUser) {
  return ownedDatabase(
    viewer,
    async (db) =>
      (
        await db
          .select({ custom_cover_scope: profiles.customCoverScope })
          .from(profiles)
          .where(eq(profiles.id, viewer.id))
          .limit(1)
      )[0] ?? null,
  );
}
export function readSavedCatalogCovers(
  viewer: AuthUser | null,
  ownerId: string,
  ids: number[],
) {
  if (!ids.length) return Promise.resolve([]);
  return ownedDatabase(viewer, (db) =>
    db
      .select({
        igdb_id: userGames.igdbId,
        custom_cover_url: userGames.customCoverUrl,
      })
      .from(userGames)
      .where(
        and(eq(userGames.profileId, ownerId), inArray(userGames.igdbId, ids)),
      ),
  );
}
