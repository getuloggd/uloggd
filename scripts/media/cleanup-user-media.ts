import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { apiPool } from "@/server/db/pool";
import { drainMediaCleanup } from "@/server/media/media-cleanup";
import { releaseStaleLayoutMedia } from "@/server/media/layout-media-release";
// Release first so the keys it queues are drained in this same run.
void releaseStaleLayoutMedia(apiPool())
  .catch(() => {
    console.error("media.layout.release_failed", {
      message: "stale layout media could not be released",
    });
    process.exitCode = 1;
  })
  .then(() => drainMediaCleanup())
  .catch(() => {
    console.error("media.delete.failed", {
      message: "cleanup queue unavailable",
    });
    process.exitCode = 1;
  });
