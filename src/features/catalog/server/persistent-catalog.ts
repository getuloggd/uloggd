import "server-only";
import { catalogPool } from "@/server/db/catalog-pool";
import { PostgresCatalogRepository } from "@/integrations/catalog-postgres/catalog-repository";
import { PostgresSearchProvider } from "@/integrations/catalog-postgres/search-provider";
import type { CatalogDocument } from "@/integrations/igdb/catalog-document";
import { IGDB_CATALOG_FIELDS } from "@/integrations/igdb/catalog-fields";
import { publicCatalogue } from "./catalog-runtime";
import { CatalogService, type IgdbProvider } from "./catalog-service";
import { createHash } from "node:crypto";
import { documentQueries } from "@/integrations/igdb/document-queries";

export const igdbCatalogProvider: IgdbProvider = {
  async byIds(ids) {
    return fetchDocuments(ids);
  },
  async bySlugs(slugs) {
    return fetchDocuments(slugs);
  },
};
async function fetchDocuments(values: (number | string)[]) {
  const { fetchMultiquery } = await import("@/integrations/igdb/transport");
  const numeric = typeof values[0] === "number";
  const safe = numeric
    ? values.filter(
        (value) =>
          typeof value === "number" && Number.isSafeInteger(value) && value > 0,
      )
    : values.filter(
        (value) =>
          typeof value === "string" && /^[a-z0-9-]{1,255}$/.test(value),
      );
  // Complete documents carry more fields than cards. Keep each request bounded,
  // including long slugs, rather than packing ten large queries into one body.
  const rows: CatalogDocument[] = [];
  for (const body of documentQueries(safe, numeric, IGDB_CATALOG_FIELDS))
    rows.push(
      ...(
        await fetchMultiquery<CatalogDocument>([{ endpoint: "games", body }])
      ).flat(),
    );
  return rows;
}
let service: CatalogService | undefined;
let search: PostgresSearchProvider | undefined;
const repository = () => new PostgresCatalogRepository(catalogPool());
export const persistentCatalogue = {
  lookup(...args: Parameters<CatalogService["lookup"]>) {
    return (service ??= new CatalogService(
      repository(),
      publicCatalogue,
      igdbCatalogProvider,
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
export const localSearch = {
  async search(...args: Parameters<PostgresSearchProvider["search"]>) {
    const key =
      "local-search:v1:" +
      createHash("sha256").update(JSON.stringify(args)).digest("hex");
    return (
      (
        await publicCatalogue.read<CatalogDocument>(
          [key],
          async () =>
            new Map([
              [
                key,
                await (search ??= new PostgresSearchProvider(
                  catalogPool(),
                )).search(...args),
              ],
            ]),
          { ttlMs: 60000, staleMs: 60000 },
        )
      ).get(key) ?? []
    );
  },
  async browse(...args: Parameters<PostgresSearchProvider["browse"]>) {
    const key =
      "local-browse:v1:" +
      createHash("sha256").update(JSON.stringify(args)).digest("hex");
    const value = await publicCatalogue.read<{
      rows: CatalogDocument[];
      total: number;
    }>(
      [key],
      async () =>
        new Map([
          [
            key,
            [
              await (search ??= new PostgresSearchProvider(
                catalogPool(),
              )).browse(...args),
            ],
          ],
        ]),
      { ttlMs: 60000, staleMs: 60000 },
    );
    return value.get(key)?.[0] ?? { rows: [], total: 0 };
  },
};
