import type { CatalogRepository } from "@/integrations/catalog-postgres/catalog-repository";
import type { CatalogDocument } from "@/integrations/igdb/catalog-document";
import { createHash } from "node:crypto";

export interface CatalogCache {
  read<T>(
    keys: string[],
    load: (keys: string[]) => Promise<Map<string, T[]>>,
    options: { ttlMs: number; staleMs?: number },
  ): Promise<Map<string, T[]>>;
}

/**
 * Asks for a game the catalogue does not have to be fetched later, by the
 * worker, out of any request. Best effort: losing one is harmless, since the
 * next read asks again and reconciliation would find it anyway.
 */
export type RepairQueue = (ids: number[]) => Promise<void>;

export type LookupEvent = {
  source: "postgres";
  keys: number;
  missing: number;
  latencyMs: number;
};

/**
 * Game documents by id or slug: the shared cache (local LRU, then Redis), then
 * PostgreSQL. Never IGDB: a request does not wait on, or spend, the IGDB
 * budget. A miss is queued for repair and answered as not found.
 */
export class CatalogService {
  constructor(
    readonly repository: CatalogRepository,
    readonly cache: CatalogCache,
    readonly repair: RepairQueue = async () => {},
    readonly report: (event: LookupEvent) => void = () => {},
  ) {}

  async lookup(values: (number | string)[], by: "id" | "slug", detail = false) {
    if (!values.length) return [];
    const prefix = `document:v3:${detail ? "detail" : "card"}:${by}:`;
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
        const missing = selected.filter((value) => !found.has(value));
        this.report({
          source: "postgres",
          keys: stored.length,
          missing: missing.length,
          latencyMs: performance.now() - started,
        });
        if (missing.length && by === "id")
          void this.repair(missing.map(Number)).catch(() => {});
        return new Map(
          keys.map((key, index) => [
            key,
            found.has(selected[index]) ? [found.get(selected[index])!] : [],
          ]),
        );
      },
      // Sixty seconds fresh: a webhook update reaches readers within a minute
      // even if its targeted invalidation was lost.
      { ttlMs: 60000, staleMs: 60000 },
    );
    return values.flatMap((value) => answers.get(keyFor(value)) ?? []);
  }
}

/** The cache keys a game's documents live under, for targeted invalidation. */
export function documentCacheKeys(game: { id: number; slug?: string | null }) {
  const keys: string[] = [];
  for (const detail of ["detail", "card"]) {
    keys.push(`document:v3:${detail}:id:${game.id}`);
    if (game.slug)
      keys.push(
        `document:v3:${detail}:slug:${createHash("sha256").update(game.slug).digest("hex")}`,
      );
  }
  return keys;
}
