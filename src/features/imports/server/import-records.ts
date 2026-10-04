import "server-only";
import { and, eq, gte, lt, count, sql } from "drizzle-orm";
import {
  ownedDatabase,
  backendOwnedDatabase,
} from "@/server/db/owned-database";
import { backloggdImports, userGames } from "@/server/db/schema/domain";
import { settleDatabase } from "@/server/db/settle-database";
import type { AuthUser } from "@/server/auth/session";

/** Reserve the attempt atomically so concurrent previews share the same ceiling. */
export function reserveBackloggdImport(
  owner: AuthUser,
  importId: string,
  username: string,
  now: number,
) {
  return settleDatabase(
    backendOwnedDatabase(owner, async (db) => {
      await db.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${owner.id}, 77101))`,
      );
      await db
        .delete(backloggdImports)
        .where(
          and(
            eq(backloggdImports.profileId, owner.id),
            lt(
              backloggdImports.createdAt,
              new Date(now - 86_400_000).toISOString(),
            ),
          ),
        );
      const attempts = (
        await db
          .select({ count: count() })
          .from(backloggdImports)
          .where(
            and(
              eq(backloggdImports.profileId, owner.id),
              gte(
                backloggdImports.createdAt,
                new Date(now - 600_000).toISOString(),
              ),
            ),
          )
      )[0].count;
      if (attempts >= 3) return false;
      await db.insert(backloggdImports).values({
        id: importId,
        profileId: owner.id,
        sourceUsername: username,
        status: "FETCHING",
      });
      return true;
    }),
  );
}
export function existingImportedGameIds(owner: AuthUser, ids: number[]) {
  if (!ids.length) return Promise.resolve(new Set<number>());
  return ownedDatabase(
    owner,
    async (db) =>
      new Set(
        (
          await db
            .select({ id: userGames.igdbId })
            .from(userGames)
            .where(
              and(
                eq(userGames.profileId, owner.id),
                sql`${userGames.igdbId}=any(${sql.param(ids)}::int[])`,
              ),
            )
        ).map((row) => row.id),
      ),
  );
}
export function updateBackloggdImport(
  owner: AuthUser,
  importId: string,
  values: Partial<
    Pick<
      typeof backloggdImports.$inferInsert,
      | "status"
      | "sourceCount"
      | "validatedCount"
      | "items"
      | "errorCode"
      | "expiresAt"
    >
  >,
) {
  return settleDatabase(
    backendOwnedDatabase(owner, (db) =>
      db
        .update(backloggdImports)
        .set(values)
        .where(
          and(
            eq(backloggdImports.id, importId),
            eq(backloggdImports.profileId, owner.id),
          ),
        ),
    ),
  );
}
export function commitBackloggdImport(owner: AuthUser, importId: string) {
  return settleDatabase(
    ownedDatabase(
      owner,
      async (db) =>
        (
          await db.execute<{ result: unknown }>(
            sql`select public.commit_backloggd_import(import_id=>${importId}::uuid) as result`,
          )
        ).rows[0].result,
    ),
  );
}
