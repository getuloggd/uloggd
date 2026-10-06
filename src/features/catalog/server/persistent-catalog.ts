import "server-only";
import { catalogPool } from "@/server/db/catalog-pool";
import { PostgresCatalogRepository } from "@/integrations/catalog-postgres/catalog-repository";
import { PostgresSearchProvider } from "@/integrations/catalog-postgres/search-provider";
import type { CatalogDocument } from "@/integrations/igdb/catalog-document";
import { publicCatalogue } from "./catalog-runtime";
import { CatalogService } from "./catalog-service";
import { createHash } from "node:crypto";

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

let service: CatalogService | undefined;
let search: PostgresSearchProvider | undefined;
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

const provider = () => (search ??= new PostgresSearchProvider(catalogPool()));

export const localSearch = {
  async search(...args: Parameters<PostgresSearchProvider["search"]>) {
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
  async browse(...args: Parameters<PostgresSearchProvider["browse"]>) {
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
