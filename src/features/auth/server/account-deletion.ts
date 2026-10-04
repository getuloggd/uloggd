import "server-only";
import { eq } from "drizzle-orm";
import {
  ownedDatabase,
  backendOwnedDatabase,
} from "@/server/db/owned-database";
import { profiles } from "@/server/db/schema/domain";
import { user as authUser } from "@/server/db/schema/auth";
import type { AuthUser } from "@/server/auth/session";

export function readDeletionConfirmation(owner: AuthUser) {
  return ownedDatabase(
    owner,
    async (db) =>
      (
        await db
          .select({ username: profiles.username })
          .from(profiles)
          .where(eq(profiles.id, owner.id))
          .limit(1)
      )[0] ?? null,
  );
}
export function deleteOwnAccount(owner: AuthUser) {
  return backendOwnedDatabase(owner, (db) =>
    db
      .delete(authUser)
      .where(eq(authUser.id, owner.id))
      .returning({ id: authUser.id }),
  );
}
