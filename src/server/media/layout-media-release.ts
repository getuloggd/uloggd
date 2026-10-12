/**
 * Layout media nobody placed: a row in profile_layout_media older than seven
 * days whose id is named neither by the draft nor by the published layout.
 * public.release_stale_layout_media() (backend only) deletes those rows; the
 * table's trigger queues each key in media_delete_queue, and the usual
 * cleanup drain removes the objects. Shared by the catalogue worker's daily
 * turn and by `npm run media:cleanup`, so it carries no server-only marker.
 */
type Queryable = {
  query(text: string): Promise<{ rows: { released?: unknown }[] }>;
};

/** Rows released, or null when the function is not installed yet. */
export async function releaseStaleLayoutMedia(
  db: Queryable,
): Promise<number | null> {
  try {
    const { rows } = await db.query(
      "select public.release_stale_layout_media() as released",
    );
    const released = Number(rows[0]?.released ?? 0);
    console.info("media.layout.released", { released });
    return released;
  } catch (error) {
    // A replica may run this build before the migration is applied. That is
    // a skipped turn, not a failed worker: the next turn finds the function.
    if ((error as { code?: string }).code === "42883") {
      console.warn("media.layout.release_skipped", {
        reason: "release_stale_layout_media is not installed",
      });
      return null;
    }
    throw error;
  }
}
