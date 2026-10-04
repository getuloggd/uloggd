import "server-only";
import { createCatalogBackgroundQueue } from "@/server/cache/catalog-background";
import { createPublicCatalogCache } from "@/server/cache/public-catalog-cache";
import { catalogRedis } from "@/integrations/redis/catalog-redis-client";
import { createRedisCatalogStore } from "@/integrations/redis/redis-catalog-store";

declare global {
  var uloggdCatalogueCli: boolean | undefined;
  var uloggdPublicCatalogue:
    ReturnType<typeof createPublicCatalogCache> | undefined;
}
let warnedAt = 0;
let redisWarnedAt = 0;
// after() marks a rendering request as closed. An aborted game-page render can
// still resume a shared catalogue promise and then read cookies in that phase.
// Public cache work belongs to the persistent worker, rather than that request.
const deferCatalogue = createCatalogBackgroundQueue();
const store = createRedisCatalogStore(
  {
    hmGet: (key, fields) => catalogRedis().hmGet(key, fields),
    eval: (script, options) => catalogRedis().eval(script, options),
  },
  {
    onError: () => {
      if (Date.now() - redisWarnedAt < 60_000) return;
      redisWarnedAt = Date.now();
      console.warn(
        "[igdb] Redis unavailable; using the bounded local catalogue cache",
      );
    },
    defer: globalThis.uloggdCatalogueCli ? undefined : deferCatalogue,
  },
);

/** Backend storage of public IGDB responses. This boundary never reads user tables. */
export const publicCatalogue = (globalThis.uloggdPublicCatalogue ??=
  createPublicCatalogCache({
    store,
    // Each worker's first stop before Redis. Games are cached one apiece
    // now, a couple of kilobytes each, so this holds a working set of a few
    // thousand games and the answers around them without a network hop.
    maxBytes: 64 * 1024 * 1024,
    maxEntries: 30_000,
    defer: deferCatalogue,
    onRead: (event) => {
      if (process.env.CATALOG_TIMINGS === "1")
        console.info("catalog.lookup", {
          ...event,
          latencyMs: Math.round(event.latencyMs),
        });
    },
    onRefreshError: () => {
      if (Date.now() - warnedAt < 60_000) return;
      warnedAt = Date.now();
      console.warn(
        "[igdb] serving a complete previous catalogue; background refresh unavailable",
      );
    },
  }));
