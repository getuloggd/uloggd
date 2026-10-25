/**
 * Runs once when a server process starts (Next's instrumentation hook).
 *
 * Starts loading the catalogue search index in the background, so the first
 * searches after a deploy or a recycled worker find it ready rather than
 * each waiting for it (they would fall back to PostgreSQL meanwhile, never
 * fail). Nothing here may stop a worker from starting: every error is
 * caught, and the index reports its own state at /api/health/search.
 *
 * Before that, sharp's settings, for every process: libvips' operation cache
 * off and its thread count set (`loadSharp`). Uploads applied them when they
 * first loaded sharp, but next/og loads sharp on its own to draw share
 * cards, so a worker that drew a card before any upload ran with libvips'
 * default cache, which holds decoded images in memory.
 *
 * The import must stay inside the `NEXT_RUNTIME === "nodejs"` block: Next
 * compiles this file for the Edge runtime too and replaces `NEXT_RUNTIME`
 * with a constant there, so only a positive check lets the bundler drop the
 * Node-only catalogue (Redis, pg) from the Edge bundle. An early return on
 * the opposite check does not, and `next dev --webpack` then fails on
 * `Can't resolve 'stream'`.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.NEXT_PHASE === "phase-production-build") return;
    try {
      const { loadSharp } = await import("@/server/media/image-processing");
      await loadSharp();
    } catch (error) {
      console.error("media.sharp", {
        event: "configure-failed",
        reason:
          error instanceof Error ? error.message.split("\n")[0] : "unknown",
      });
    }
    if (process.env.ULOGGD_E2E === "1" || !process.env.CATALOG_DATABASE_URL)
      return;
    try {
      const { warmCatalogSearch } =
        await import("@/features/catalog/server/persistent-catalog");
      warmCatalogSearch();
    } catch (error) {
      console.error("search.engine", {
        event: "warm-failed",
        reason:
          error instanceof Error ? error.message.split("\n")[0] : "unknown",
      });
    }
  }
}
