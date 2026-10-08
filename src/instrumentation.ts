/**
 * Runs once when a server process starts (Next's instrumentation hook).
 *
 * Starts loading the catalogue search index in the background, so the first
 * searches after a deploy or a recycled worker find it ready rather than
 * each waiting for it (they would fall back to PostgreSQL meanwhile, never
 * fail). Nothing here may stop a worker from starting: every error is
 * caught, and the index reports its own state at /api/health/search.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.ULOGGD_E2E === "1" || !process.env.CATALOG_DATABASE_URL)
    return;
  try {
    const { warmCatalogSearch } =
      await import("@/features/catalog/server/persistent-catalog");
    warmCatalogSearch();
  } catch (error) {
    console.error("search.engine", {
      event: "warm-failed",
      reason: error instanceof Error ? error.message.split("\n")[0] : "unknown",
    });
  }
}
