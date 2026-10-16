import { InvalidUserImageError } from "./user-image";
import {
  makeScreenshotThumbnail,
  type ScreenshotThumbnail,
} from "./screenshot-thumbnail";

/**
 * The one-off backfill of capture thumbnails (`npm run
 * media:screenshot-thumbnails`, docs/operations/square-blob-media.md) for
 * the captures published before the upload made them.
 *
 * Each capture is leased in PostgreSQL (private.claim_screenshot_thumbnails,
 * migration 0133), so two runs at once, or a run started on another machine,
 * never work on the same capture, and a run stopped anywhere is resumed by
 * running it again: what it stored is kept, its leases run out, and nothing
 * with a thumbnail is ever claimed again. The thumbnail is stored only while
 * the capture still has none and the same picture; otherwise the file just
 * uploaded is removed, so no run leaves a file nothing points at.
 *
 * The edges (database, download, storage) are passed in, so the job runs in
 * tests without either; the script wires the real ones.
 */
type Queryable = {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
};

export type ScreenshotThumbnailBackfillEdges = {
  /** uloggd_backend: the four functions are granted to it alone. */
  db: Queryable;
  /** The capture's picture: an owned key or a legacy ImgChest address. */
  download: (reference: string) => Promise<Buffer>;
  /** Stores under the owner's screenshots/ prefix, as at upload. */
  upload: (
    image: ScreenshotThumbnail,
    owner: string,
  ) => Promise<{ key: string }>;
  /** Removes an upload no row will point at (rollbackMedia). */
  remove: (key: string, owner: string) => Promise<void>;
  make?: (source: Buffer) => Promise<ScreenshotThumbnail>;
  log?: (event: string, fields: Record<string, unknown>) => void;
};

export type ScreenshotThumbnailBackfillOptions = {
  /** Reads what is left and writes nothing. */
  dryRun?: boolean;
  /** Captures leased per claim, 1 to 100. */
  batch?: number;
  /** Captures this run claims at most. */
  limit?: number;
  /** How long a claim holds its captures, 30 to 3600 seconds. */
  leaseSeconds?: number;
  /** Checked between captures: true finishes the current one and stops. */
  stopRequested?: () => boolean;
};

export type ScreenshotThumbnailBacklog = {
  missing: number;
  held: number;
  givenUp: number;
};

export type ScreenshotThumbnailBackfillSummary = {
  dryRun: boolean;
  claimed: number;
  stored: number;
  skipped: number;
  failed: number;
  stopped: boolean;
  backlog: ScreenshotThumbnailBacklog | null;
};

type Claimed = {
  screenshot_id: string;
  profile_id: string;
  image_url: string;
  lease_token: string;
  attempts: number;
};

type Outcome = "stored" | "skipped" | "failed";

const clamp = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(high, Math.trunc(value)));

export async function readScreenshotThumbnailBacklog(
  db: Queryable,
): Promise<ScreenshotThumbnailBacklog> {
  const { rows } = (await db.query(
    "select missing, held, given_up from private.screenshot_thumbnail_backlog()",
  )) as { rows: { missing: string; held: string; given_up: string }[] };
  return {
    missing: Number(rows[0]?.missing ?? 0),
    held: Number(rows[0]?.held ?? 0),
    givenUp: Number(rows[0]?.given_up ?? 0),
  };
}

export async function backfillScreenshotThumbnails(
  edges: ScreenshotThumbnailBackfillEdges,
  options: ScreenshotThumbnailBackfillOptions = {},
): Promise<ScreenshotThumbnailBackfillSummary> {
  const { db } = edges;
  const log =
    edges.log ??
    ((event: string, fields: Record<string, unknown>) =>
      console.info(event, fields));
  const make = edges.make ?? makeScreenshotThumbnail;
  const stopRequested = options.stopRequested ?? (() => false);
  const summary: ScreenshotThumbnailBackfillSummary = {
    dryRun: Boolean(options.dryRun),
    claimed: 0,
    stored: 0,
    skipped: 0,
    failed: 0,
    stopped: false,
    backlog: null,
  };
  if (options.dryRun) {
    summary.backlog = await readScreenshotThumbnailBacklog(db);
    return summary;
  }
  const batch = clamp(options.batch ?? 16, 1, 100);
  const limit = options.limit ?? Number.POSITIVE_INFINITY;
  const leaseSeconds = clamp(options.leaseSeconds ?? 300, 30, 3600);

  // Gives a lease back. The capture waits five minutes before a claim takes
  // it again; `permanent` leaves it alone until its job row is deleted.
  const fail = async (row: Claimed, code: string, permanent = false) => {
    await db.query(
      "select private.fail_screenshot_thumbnail($1, $2, $3, $4) as ok",
      [row.screenshot_id, row.lease_token, code, permanent],
    );
    return code;
  };

  const thumbnailOne = async (
    row: Claimed,
  ): Promise<{ outcome: Outcome; code?: string }> => {
    let source: Buffer;
    try {
      source = await edges.download(row.image_url);
    } catch {
      // Unreachable now is not unreachable for good: the attempt cap ends it.
      return { outcome: "failed", code: await fail(row, "download_failed") };
    }
    let thumbnail: ScreenshotThumbnail;
    try {
      thumbnail = await make(source);
    } catch (error) {
      // The same bytes will not decode next time either.
      if (error instanceof InvalidUserImageError)
        return {
          outcome: "failed",
          code: await fail(row, "undecodable", true),
        };
      return { outcome: "failed", code: await fail(row, "process_failed") };
    }
    let key: string;
    try {
      ({ key } = await edges.upload(thumbnail, row.profile_id));
    } catch {
      return { outcome: "failed", code: await fail(row, "upload_failed") };
    }
    let stored: boolean;
    try {
      const { rows } = (await db.query(
        "select private.complete_screenshot_thumbnail($1, $2, $3, $4, $5, $6) as ok",
        [
          row.screenshot_id,
          row.lease_token,
          row.image_url,
          key,
          thumbnail.width,
          thumbnail.height,
        ],
      )) as { rows: { ok: boolean }[] };
      stored = rows[0]?.ok === true;
    } catch (error) {
      await edges.remove(key, row.profile_id);
      // 23514: the key is not under the owner's prefix. The lease stays
      // with this run until it is given back here.
      const code =
        (error as { code?: string }).code === "23514"
          ? "invalid_key"
          : "store_failed";
      return { outcome: "failed", code: await fail(row, code) };
    }
    if (stored) return { outcome: "stored" };
    // The lease ran out and another run holds it, or the capture changed
    // since the claim: what was uploaded here is nobody's.
    await edges.remove(key, row.profile_id);
    return { outcome: "skipped" };
  };

  while (summary.claimed < limit && !stopRequested()) {
    const { rows } = (await db.query(
      `select screenshot_id, profile_id, image_url, lease_token, attempts
         from private.claim_screenshot_thumbnails($1, $2)`,
      [Math.min(batch, limit - summary.claimed), leaseSeconds],
    )) as { rows: Claimed[] };
    if (!rows.length) break;
    summary.claimed += rows.length;
    for (const [index, row] of rows.entries()) {
      if (stopRequested()) {
        // The rest of the batch goes back now rather than when its lease
        // runs out; each claim already counted as an attempt.
        for (const rest of rows.slice(index)) await fail(rest, "stopped");
        break;
      }
      const { outcome, code } = await thumbnailOne(row);
      summary[outcome] += 1;
      log("media.thumbnail.backfill.item", {
        screenshotId: row.screenshot_id,
        attempt: Number(row.attempts),
        outcome,
        ...(code ? { code } : {}),
      });
    }
  }
  summary.stopped = stopRequested();
  summary.backlog = await readScreenshotThumbnailBacklog(db);
  return summary;
}
