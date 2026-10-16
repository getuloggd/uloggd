import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { apiPool } from "@/server/db/pool";
import { downloadUserMedia } from "@/server/media/media-download";
import { rollbackMedia } from "@/server/media/media-cleanup";
import {
  backfillScreenshotThumbnails,
  type ScreenshotThumbnailBackfillOptions,
} from "@/server/media/screenshot-thumbnail-backfill";
import {
  squareBlobConfigured,
  uploadImage,
} from "@/integrations/square/square-blob";

/**
 * Makes the thumbnails of captures published before the upload made them
 * (migration 0133). The owner runs it once, after 0133 is applied and the
 * build that makes thumbnails at upload is live; running it again later only
 * picks up what is still missing. See docs/operations/square-blob-media.md.
 *
 *   npm run media:screenshot-thumbnails -- --dry-run
 *   npm run media:screenshot-thumbnails -- --limit 20
 *   npm run media:screenshot-thumbnails
 *
 * Ctrl+C finishes the capture in hand, gives the rest of the batch back and
 * stops; running it again resumes. One capture at a time, so it stays light
 * on the machine it runs on.
 */
class UsageError extends Error {}

async function main() {
  const args = process.argv.slice(2);
  const option = (name: string) => args[args.indexOf(name) + 1];
  const dryRun = args.includes("--dry-run");
  const batch = args.includes("--batch") ? Number(option("--batch")) : 16;
  const limit = args.includes("--limit")
    ? Number(option("--limit"))
    : Number.POSITIVE_INFINITY;
  if (
    !Number.isInteger(batch) ||
    batch < 1 ||
    batch > 100 ||
    !(limit > 0) ||
    (Number.isFinite(limit) && !Number.isInteger(limit))
  )
    throw new UsageError(
      "--batch takes 1 to 100 and --limit a whole number above 0",
    );
  if (!dryRun && !squareBlobConfigured())
    throw new UsageError("Square Blob is not configured");

  let stop = false;
  process.once("SIGINT", () => {
    stop = true;
    console.info("media.thumbnail.backfill.stopping", {
      message: "finishing the capture in hand; Ctrl+C again ends at once",
    });
  });
  const options: ScreenshotThumbnailBackfillOptions = {
    dryRun,
    batch,
    limit,
    stopRequested: () => stop,
  };
  const db = apiPool();
  try {
    const summary = await backfillScreenshotThumbnails(
      {
        db,
        download: downloadUserMedia,
        upload: (image, owner) => uploadImage(image, owner, "screenshot"),
        remove: rollbackMedia,
      },
      options,
    );
    console.info("media.thumbnail.backfill.summary", summary);
    if (summary.failed) process.exitCode = 1;
  } finally {
    await db.end();
  }
}

void main().catch((error) => {
  // Names and verdicts only: a driver error can carry the connection string.
  const code = (error as { code?: string }).code;
  console.error("media.thumbnail.backfill.failed", {
    message:
      error instanceof UsageError
        ? error.message
        : code === "42883"
          ? "the backfill functions are missing: apply migration 0133 first"
          : "the backfill could not run",
    ...(code && !(error instanceof UsageError) ? { code } : {}),
  });
  process.exitCode = 1;
});
