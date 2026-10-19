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
/**
 * A database refusal as an upload route reads it. Drizzle throws its own
 * error and keeps the driver's as `cause`, and the clip quotas say what was
 * hit in the code, the message, the detail and the hint together (migration
 * 0136), so all four are kept, from whichever of the two carries them.
 */
export type DatabaseRefusal = {
  code: string | null;
  message: string;
  detail: string | null;
  hint: string | null;
};
type DriverError = {
  code?: unknown;
  message?: unknown;
  detail?: unknown;
  hint?: unknown;
};
export function databaseRefusal(error: unknown): DatabaseRefusal {
  const outer = (error ?? {}) as DriverError & { cause?: DriverError };
  const source =
    typeof outer.code !== "string" && outer.cause ? outer.cause : outer;
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  return {
    code: text(source.code),
    message: text(source.message) ?? "Database operation failed",
    detail: text(source.detail),
    hint: text(source.hint),
  };
}
async function settleRefusal<T>(
  work: Promise<T>,
): Promise<{ data: T; error: null } | { data: null; error: DatabaseRefusal }> {
  try {
    return { data: await work, error: null };
  } catch (error) {
    return { data: null, error: databaseRefusal(error) };
  }
}

export function publishScreenshot(
  owner: Pick<AuthUser, "id" | "mfaVerified">,
  values: typeof screenshots.$inferInsert,
) {
  if (values.profileId !== owner.id) throw new Error("Invalid media owner");
  return settleRefusal(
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
            thumbnail_url: screenshots.thumbnailUrl,
            thumbnail_width: screenshots.thumbnailWidth,
            thumbnail_height: screenshots.thumbnailHeight,
            description: screenshots.description,
            contains_spoilers: screenshots.containsSpoilers,
            sensitive: screenshots.sensitive,
            visibility: screenshots.visibility,
            width: screenshots.width,
            height: screenshots.height,
            created_at: screenshots.createdAt,
            // Shot or clip, and a clip's video (screenshot-kind.ts).
            media_kind: screenshots.mediaKind,
            video_url: screenshots.videoUrl,
            video_container: screenshots.videoContainer,
            video_codec: screenshots.videoCodec,
            audio_codec: screenshots.audioCodec,
            duration_ms: screenshots.durationMs,
            frame_rate: screenshots.frameRate,
            video_bytes: screenshots.videoBytes,
          })
        )[0],
    ),
  );
}

/** An account's clip numbers and their limits, as `public.clip_quota()` reads them. */
export type ClipQuota = {
  today: number;
  today_limit: number;
  /** Seconds until the next clip may be published, when today is full. */
  retry_after: number | null;
  clips: number;
  clips_limit: number;
  bytes: number;
  bytes_limit: number;
};
/**
 * The caller's clip quota (migration 0136), read before a clip is decoded so
 * that a full account is refused without the work. The insert counts again,
 * under the account's lock, whatever this said.
 */
export function readClipQuota(owner: Pick<AuthUser, "id" | "mfaVerified">) {
  return settleRefusal(
    ownedDatabase(owner, async (db): Promise<ClipQuota> => {
      const row = (
        await db.execute<Record<keyof ClipQuota, string | number | null>>(
          sql`select today, today_limit, retry_after, clips, clips_limit, bytes, bytes_limit from public.clip_quota()`,
        )
      ).rows[0];
      return {
        today: Number(row.today),
        today_limit: Number(row.today_limit),
        retry_after: row.retry_after === null ? null : Number(row.retry_after),
        clips: Number(row.clips),
        clips_limit: Number(row.clips_limit),
        // bigint, which the driver hands over as text.
        bytes: Number(row.bytes),
        bytes_limit: Number(row.bytes_limit),
      };
    }),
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
  if (kind !== "avatar" && kind !== "banner")
    throw new Error("Invalid image kind");
  return settleDatabase(
    backendOwnedDatabase(owner, async (db) =>
      Number(
        (
          await db.execute<{ wait: number }>(
            sql`select public.claim_profile_image_attempt() as wait`,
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
  verification?: { digest: string; policyVersion: string },
) {
  return settleDatabase(
    backendOwnedDatabase(owner, async (db) =>
      Number(
        (
          await db.execute<{ wait: number }>(
            sql`select public.commit_profile_media(owner=>${owner.id}::uuid,kind=>${kind},key=>${key},reuse=>${reuse},digest=>${verification?.digest ?? null},policy_version=>${verification?.policyVersion ?? null}) as wait`,
          )
        ).rows[0].wait,
      ),
    ),
  );
}

export function verifiedProfileMedia(
  owner: AuthUser,
  kind: "avatar" | "banner",
  key: string,
  version: string,
) {
  return backendOwnedDatabase(
    owner,
    async (db) =>
      (
        await db.execute(
          sql`select digest from private.verified_profile_media where storage_key=${key} and profile_id=${owner.id}::uuid and kind=${kind} and policy_version=${version}`,
        )
      ).rows[0] ?? null,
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
