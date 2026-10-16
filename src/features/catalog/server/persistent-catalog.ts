import "server-only";
import { catalogPool } from "@/server/db/catalog-pool";
import { PostgresCatalogRepository } from "@/integrations/catalog-postgres/catalog-repository";
import { PostgresSearchProvider } from "@/integrations/catalog-postgres/search-provider";
import type { CatalogDocument } from "@/integrations/igdb/catalog-document";
import { CatalogIndex } from "@/integrations/qirvox/catalog-index";
import { PostgresCatalogSource } from "@/integrations/qirvox/catalog-source";
import { loadQirvox } from "@/integrations/qirvox/native";
import { QirvoxSearchProvider } from "@/integrations/qirvox/search-provider";
import { publicCatalogue } from "./catalog-runtime";
import { CatalogService } from "./catalog-service";
import {
  FallbackSearch,
  MeasuredSearch,
  SearchMetrics,
  searchEngineName,
  type CatalogSearch,
} from "./search-engine";
import { usesViewerFilters } from "@/features/catalog/catalog-filter-definitions";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { buildInfo, instanceFields } from "@/server/runtime/instance";
import { E2E_ENABLED } from "@/server/testing/e2e";
import { join } from "node:path";

/**
 * A game a page asked for that the catalogue does not hold yet, queued for
 * the worker. Deduplicated per id and hour, so a crawler hammering one dead
 * id writes one row an hour, not one per request.
 */
async function queueRepair(ids: number[]) {
  const hour = Math.floor(Date.now() / 3_600_000);
  await catalogPool().query(
    `insert into catalog.webhook_inbox(endpoint,operation,entity_id,fingerprint)
     select 'games','repair',id,'repair:games:'||id||':'||$2::bigint
     from unnest($1::bigint[]) id where id > 0
     on conflict(fingerprint) do nothing`,
    [ids.slice(0, 100), hour],
  );
}

/**
 * Asks the worker to fetch one stored game from IGDB again, through the same
 * repair queue and hourly fingerprint as a page's miss: for a game whose
 * links the catalogue has not typed yet (`typesKnown` in game-websites.ts),
 * so a newer field policy reaches it without waiting for a re-walk. Nothing
 * under the end-to-end harness or without a catalog database.
 */
export async function queueGameRefresh(igdbId: number) {
  if (E2E_ENABLED || !process.env.CATALOG_DATABASE_URL) return;
  if (!Number.isSafeInteger(igdbId) || igdbId <= 0) return;
  await queueRepair([igdbId]);
}

let service: CatalogService | undefined;
const repository = () => new PostgresCatalogRepository(catalogPool());
export const persistentCatalogue = {
  lookup(...args: Parameters<CatalogService["lookup"]>) {
    return (service ??= new CatalogService(
      repository(),
      publicCatalogue,
      queueRepair,
      (event) => {
        if (process.env.CATALOG_TIMINGS === "1")
          console.info("catalog.lookup", {
            ...event,
            latencyMs: Math.round(event.latencyMs),
          });
      },
    )).lookup(...args);
  },
};

/**
 * Catalogue search for this process, chosen once by SEARCH_ENGINE
 * (search-engine.ts): Qirvox with PostgreSQL as its fallback, or PostgreSQL
 * alone. The Qirvox index is this process's own, loaded in the background
 * (catalog-index.ts); until it is ready, PostgreSQL answers.
 */
/**
 * One per process, not per module instance: Next bundles the boot hook
 * (instrumentation.ts) and the routes separately, and each bundle would
 * otherwise build an index of its own, twice the memory, one never used.
 */
type SearchState = {
  search?: CatalogSearch;
  index?: CatalogIndex;
  metrics: SearchMetrics;
};
const state: SearchState = ((globalThis as Record<symbol, unknown>)[
  Symbol.for("uloggd.catalogSearch")
] ??= {
  // Every line says which replica and worker wrote it.
  metrics: new SearchMetrics((line) =>
    console.info("search.engine", { ...instanceFields(), ...line }),
  ),
}) as SearchState;

function catalogIndex() {
  return (state.index ??= new CatalogIndex({
    native: loadQirvox,
    source: new PostgresCatalogSource(catalogPool()),
    directory: process.env.QIRVOX_DIR || join(tmpdir(), "uloggd-qirvox"),
    engineVersion: buildInfo().qirvox,
    log: (event, data) => console.info(event, { ...instanceFields(), ...data }),
  }));
}

const provider = (): CatalogSearch => {
  if (state.search) return state.search;
  const postgres = new PostgresSearchProvider(catalogPool());
  state.search =
    searchEngineName() === "postgres"
      ? new MeasuredSearch(postgres, state.metrics)
      : new FallbackSearch(
          new QirvoxSearchProvider(catalogIndex(), postgres),
          postgres,
          state.metrics,
          { shadowSample: Number(process.env.SEARCH_SHADOW_SAMPLE) || 0 },
        );
  const summary = setInterval(
    () =>
      state.metrics.flush({
        engine: searchEngineName(),
        index: state.index?.status().state ?? null,
      }),
    300_000,
  );
  summary.unref?.();
  return state.search;
};

/** Starts loading the search index at boot rather than on the first search. */
export function warmCatalogSearch() {
  if (searchEngineName() === "qirvox") catalogIndex().start();
  provider();
}

/** This process's search engine, for /api/health/search: no queries, no people. */
export function catalogSearchStatus() {
  return {
    engine: searchEngineName(),
    index: state.index ? state.index.status() : null,
    ...state.metrics.snapshot(),
  };
}

export const localSearch = {
  async search(...args: Parameters<CatalogSearch["search"]>) {
    const key =
      "local-search:v2:" +
      createHash("sha256").update(JSON.stringify(args)).digest("hex");
    return (
      (
        await publicCatalogue.read<CatalogDocument>(
          [key],
          async () => new Map([[key, await provider().search(...args)]]),
          { ttlMs: 60000, staleMs: 60000 },
        )
      ).get(key) ?? []
    );
  },
  async browse(...args: Parameters<CatalogSearch["browse"]>) {
    // A search over the viewer's own games is theirs alone: it never enters
    // the shared cache, under any key.
    if (args[0].viewer || usesViewerFilters(args[0]))
      return provider().browse(...args);
    const key =
      "local-browse:v2:" +
      createHash("sha256").update(JSON.stringify(args)).digest("hex");
    const value = await publicCatalogue.read<{
      rows: CatalogDocument[];
      total: number;
    }>(
      [key],
      async () => new Map([[key, [await provider().browse(...args)]]]),
      { ttlMs: 60000, staleMs: 60000 },
    );
    return value.get(key)?.[0] ?? { rows: [], total: 0 };
  },
  /** A capped count of the games a query reaches, cached like a search. */
  async count(query: string, cap: number) {
    const key =
      "local-count:v1:" +
      createHash("sha256")
        .update(JSON.stringify([query, cap]))
        .digest("hex");
    const value = await publicCatalogue.read<number>(
      [key],
      async () => new Map([[key, [await provider().count(query, cap)]]]),
      { ttlMs: 60000, staleMs: 60000 },
    );
    return value.get(key)?.[0] ?? 0;
  },
};
