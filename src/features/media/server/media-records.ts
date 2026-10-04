import "server-only";
import { and, eq, gte, desc, asc, count, sql } from "drizzle-orm";
import {
  ownedDatabase,
  backendOwnedDatabase,
} from "@/server/db/owned-database";
import { settleDatabase } from "@/server/db/settle-database";
import {
  drafts,
  screenshots,
  diaryEntries,
  diaryEntryImages,
  profileImageHistory,
} from "@/server/db/schema/domain";
import type { AuthUser } from "@/server/auth/session";

export function readScreenshotDraft(
  owner: AuthUser,
  key: readonly ["id" | "public_id", string],
) {
  return ownedDatabase(
    owner,
    async (db) =>
      (
        await db
          .select({
            id: drafts.id,
            kind: drafts.kind,
            image_url: drafts.imageUrl,
            image_width: drafts.imageWidth,
            image_height: drafts.imageHeight,
            image_sensitive_detected: drafts.imageSensitiveDetected,
          })
          .from(drafts)
          .where(
            and(
              eq(key[0] === "id" ? drafts.id : drafts.publicId, key[1]),
              eq(drafts.profileId, owner.id),
            ),
          )
          .limit(1)
      )[0] ?? null,
  );
}
export function saveDraftImage(
  owner: AuthUser,
  id: string,
  values: Pick<
    typeof drafts.$inferInsert,
    "imageUrl" | "imageWidth" | "imageHeight" | "imageSensitiveDetected"
  >,
) {
  return settleDatabase(
    backendOwnedDatabase(
      owner,
      async (db) =>
        (
          await db
            .update(drafts)
            .set(values)
            .where(and(eq(drafts.id, id), eq(drafts.profileId, owner.id)))
            .returning({ id: drafts.id })
        )[0] ?? null,
    ),
  );
}
export function removePublishedDraft(owner: AuthUser, id: string) {
  return ownedDatabase(owner, (db) =>
    db
      .delete(drafts)
      .where(and(eq(drafts.id, id), eq(drafts.profileId, owner.id))),
  );
}
export function readDiaryImages(
  owner: AuthUser | null,
  entryId: string,
  limit: number,
) {
  return settleDatabase(
    ownedDatabase(owner, (db) =>
      db
        .select({
          id: diaryEntryImages.id,
          image_url: diaryEntryImages.imageUrl,
          caption: diaryEntryImages.caption,
          width: diaryEntryImages.width,
          height: diaryEntryImages.height,
          position: diaryEntryImages.position,
        })
        .from(diaryEntryImages)
        .where(eq(diaryEntryImages.entryId, entryId))
        .orderBy(asc(diaryEntryImages.position))
        .limit(limit),
    ),
  );
}
export function countScreenshots(owner: AuthUser, since: string) {
  return settleDatabase(
    ownedDatabase(
      owner,
      async (db) =>
        (
          await db
            .select({ count: count() })
            .from(screenshots)
            .where(
              and(
                eq(screenshots.profileId, owner.id),
                gte(screenshots.createdAt, since),
              ),
            )
        )[0].count,
    ),
  );
}
export function publishScreenshot(
  owner: Pick<AuthUser, "id" | "mfaVerified">,
  values: typeof screenshots.$inferInsert,
) {
  if (values.profileId !== owner.id) throw new Error("Invalid media owner");
  return settleDatabase(
    backendOwnedDatabase(
      owner,
      async (db) =>
        (
          await db.insert(screenshots).values(values).returning({
            id: screenshots.id,
            public_id: screenshots.publicId,
            igdb_id: screenshots.igdbId,
            game_slug: screenshots.gameSlug,
            image_url: screenshots.imageUrl,
            description: screenshots.description,
            contains_spoilers: screenshots.containsSpoilers,
            sensitive: screenshots.sensitive,
            visibility: screenshots.visibility,
            width: screenshots.width,
            height: screenshots.height,
            created_at: screenshots.createdAt,
          })
        )[0],
    ),
  );
}
export function readOwnScreenshot(owner: AuthUser, id: string) {
  return ownedDatabase(
    owner,
    async (db) =>
      (
        await db
          .select({
            id: screenshots.id,
            profile_id: screenshots.profileId,
            image_url: screenshots.imageUrl,
          })
          .from(screenshots)
          .where(
            and(eq(screenshots.id, id), eq(screenshots.profileId, owner.id)),
          )
          .limit(1)
      )[0] ?? null,
  );
}
export function deleteScreenshot(owner: AuthUser, id: string) {
  return settleDatabase(
    ownedDatabase(owner, (db) =>
      db
        .delete(screenshots)
        .where(and(eq(screenshots.id, id), eq(screenshots.profileId, owner.id)))
        .returning({ id: screenshots.id }),
    ),
  );
}
export function readOwnDiaryEntry(owner: AuthUser, id: string) {
  return ownedDatabase(
    owner,
    async (db) =>
      (
        await db
          .select({ id: diaryEntries.id, profile_id: diaryEntries.profileId })
          .from(diaryEntries)
          .where(
            and(eq(diaryEntries.id, id), eq(diaryEntries.profileId, owner.id)),
          )
          .limit(1)
      )[0] ?? null,
  );
}
export function readDiaryImagePositions(
  owner: AuthUser,
  entryId: string,
  limit: number,
) {
  return settleDatabase(
    ownedDatabase(owner, (db) =>
      db
        .select({ position: diaryEntryImages.position })
        .from(diaryEntryImages)
        .where(eq(diaryEntryImages.entryId, entryId))
        .orderBy(desc(diaryEntryImages.position))
        .limit(limit),
    ),
  );
}
export function markDiaryImageSensitive(owner: AuthUser, entryId: string) {
  return settleDatabase(
    ownedDatabase(owner, (db) =>
      db.execute(
        sql`select public.mark_diary_sensitive(entry=>${entryId}::uuid,value=>true,detected=>true)`,
      ),
    ),
  );
}
export function publishDiaryImage(
  owner: AuthUser,
  values: typeof diaryEntryImages.$inferInsert,
) {
  if (values.profileId !== owner.id) throw new Error("Invalid media owner");
  return settleDatabase(
    backendOwnedDatabase(
      owner,
      async (db) =>
        (
          await db
            .insert(diaryEntryImages)
            .values(values)
            .returning({ id: diaryEntryImages.id })
        )[0],
    ),
  );
}
export function readOwnDiaryImage(owner: AuthUser, id: string) {
  return ownedDatabase(
    owner,
    async (db) =>
      (
        await db
          .select({
            id: diaryEntryImages.id,
            profile_id: diaryEntryImages.profileId,
            image_url: diaryEntryImages.imageUrl,
          })
          .from(diaryEntryImages)
          .where(
            and(
              eq(diaryEntryImages.id, id),
              eq(diaryEntryImages.profileId, owner.id),
            ),
          )
          .limit(1)
      )[0] ?? null,
  );
}
export function deleteDiaryImage(owner: AuthUser, id: string) {
  return settleDatabase(
    ownedDatabase(owner, (db) =>
      db
        .delete(diaryEntryImages)
        .where(
          and(
            eq(diaryEntryImages.id, id),
            eq(diaryEntryImages.profileId, owner.id),
          ),
        ),
    ),
  );
}
export function claimProfileImageChange(
  owner: AuthUser,
  kind: "avatar" | "banner",
) {
  return settleDatabase(
    ownedDatabase(owner, async (db) =>
      Number(
        (
          await db.execute<{ wait: number }>(
            sql`select public.claim_profile_image_change(image_kind=>${kind === "avatar" ? "AVATAR" : "BANNER"}::text) as wait`,
          )
        ).rows[0].wait,
      ),
    ),
  );
}
export function replaceProfileMedia(
  owner: AuthUser,
  kind: "avatar" | "banner",
  key: string | null,
  reuse = false,
) {
  return settleDatabase(
    backendOwnedDatabase(owner, (db) =>
      db.execute(
        sql`select public.replace_profile_media(owner=>${owner.id}::uuid,kind=>${kind},key=>${key},reuse=>${reuse})`,
      ),
    ),
  );
}
export function readProfileImageHistory(
  owner: AuthUser,
  kind: "avatar" | "banner",
  reference: string,
) {
  return ownedDatabase(
    owner,
    async (db) =>
      (
        await db
          .select({
            id: profileImageHistory.id,
            image_url: profileImageHistory.imageUrl,
          })
          .from(profileImageHistory)
          .where(
            and(
              eq(profileImageHistory.profileId, owner.id),
              eq(
                profileImageHistory.kind,
                kind === "avatar" ? "AVATAR" : "BANNER",
              ),
              eq(profileImageHistory.imageUrl, reference),
            ),
          )
          .limit(1)
      )[0] ?? null,
  );
}
