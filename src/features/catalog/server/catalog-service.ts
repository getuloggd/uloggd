import type { CatalogRepository } from "@/integrations/catalog-postgres/catalog-repository";
import type { CatalogDocument } from "@/integrations/igdb/catalog-document";
import { createHash } from "node:crypto";
export interface IgdbProvider {
  byIds(ids: number[]): Promise<CatalogDocument[]>;
  bySlugs(slugs: string[]): Promise<CatalogDocument[]>;
}
export interface CatalogCache {
  read<T>(
    keys: string[],
    load: (keys: string[]) => Promise<Map<string, T[]>>,
    options: { ttlMs: number; staleMs?: number },
  ): Promise<Map<string, T[]>>;
}

/** Redis owns shared miss leases. PostgreSQL owns durable public documents. */
export class CatalogService {
  constructor(
    readonly repository: CatalogRepository,
    readonly cache: CatalogCache,
    readonly provider: IgdbProvider,
    readonly report: (event: {
      source: "postgres" | "igdb";
      keys: number;
      latencyMs: number;
    }) => void = () => {},
  ) {}
  async lookup(values: (number | string)[], by: "id" | "slug", detail = false) {
    if (!values.length) return [];
    const prefix = `document:v2:${detail ? "detail" : "card"}:${by}:`;
    const keyFor = (value: number | string) =>
      prefix +
      (by === "slug"
        ? createHash("sha256").update(String(value)).digest("hex")
        : value);
    const originals = new Map(
      values.map((value) => [keyFor(value), String(value)]),
    );
    const answers = await this.cache.read<CatalogDocument>(
      values.map(keyFor),
      async (keys) => {
        const selected = keys.map((key) => originals.get(key)!);
        const started = performance.now();
        const stored =
          by === "id"
            ? await this.repository.byIds(selected.map(Number), detail)
            : await this.repository.bySlugs(selected, detail);
        const found = new Map(
          stored.map((row) => [String(by === "id" ? row.id : row.slug), row]),
        );
        this.report({
          source: "postgres",
          keys: stored.length,
          latencyMs: performance.now() - started,
        });
        const missing = selected.filter((value) => !found.has(value));
        if (missing.length) {
          const fetchStart = performance.now();
          const loaded =
            by === "id"
              ? await this.provider.byIds(missing.map(Number))
              : await this.provider.bySlugs(missing);
          await this.repository.upsert(loaded, true);
          loaded.forEach((row) =>
            found.set(String(by === "id" ? row.id : row.slug), row),
          );
          this.report({
            source: "igdb",
            keys: loaded.length,
            latencyMs: performance.now() - fetchStart,
          });
        }
        return new Map(
          keys.map((key, index) => [
            key,
            found.has(selected[index]) ? [found.get(selected[index])!] : [],
          ]),
        );
        // Revalidate against durable storage within two minutes of a sync update.
        // The stale window keeps readers responsive while one shared lease refreshes.
      },
      { ttlMs: 60000, staleMs: 60000 },
    );
    return values.flatMap((value) => answers.get(keyFor(value)) ?? []);
  }
}
