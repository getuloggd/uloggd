import "server-only";
import { after } from "next/server";
import { apiPool } from "@/server/db/pool";
import { removeImage } from "@/integrations/square/square-blob";
import { ownsMedia } from "@/features/media/media-url";

let flight: Promise<void> | undefined;
/** Failed deletes remain in the database queue, including cascaded account/content deletes. */
export function drainMediaCleanup() {
  return (flight ??= (async () => {
    const db = apiPool();
    const { rows } = await db.query<{
      storage_key: string;
      profile_id: string;
    }>(
      "select storage_key,profile_id from public.media_delete_queue order by created_at limit 16",
    );
    for (const row of rows) {
      try {
        const referenced = (
          await db.query<{ referenced: boolean }>(
            "select public.media_is_referenced($1) as referenced",
            [row.storage_key],
          )
        ).rows[0].referenced;
        if (!referenced) await removeImage(row.storage_key, row.profile_id);
        await db.query(
          "delete from public.media_delete_queue where storage_key=$1",
          [row.storage_key],
        );
      } catch {
        /* Retry on a later mutation or maintenance run. */
      }
    }
  })().finally(() => {
    flight = undefined;
  }));
}
export function scheduleMediaCleanup() {
  after(() => drainMediaCleanup().catch(() => {}));
}
/** Roll back an uncommitted upload; preserve a retry record if storage is unavailable. */
export async function rollbackMedia(key: string, owner: string) {
  if (!ownsMedia(key, owner)) throw new Error("invalid media owner");
  try {
    await removeImage(key, owner);
  } catch {
    try {
      await apiPool().query(
        "insert into public.media_delete_queue(storage_key,profile_id) values($1,$2) on conflict(storage_key) do nothing",
        [key, owner],
      );
    } catch {
      console.error("media.rollback.queue_failed", { key });
    }
  }
}
