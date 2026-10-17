import type { CatalogDocument } from "@/integrations/igdb/catalog-document";
import type { CatalogSearchFilters } from "@/integrations/igdb/igdb";
import { keepsToChosenSet } from "@/features/catalog/catalog-filter-definitions";
import {
  CATALOG_MAX_PAGE,
  CATALOG_PAGE_SIZE,
} from "@/features/catalog/catalog-policy";
import type { QirvoxEngine } from "./native";

/**
 * Catalogue search answered by Qirvox: the engine finds and ranks the games,
 * PostgreSQL (the source of truth) returns their rows and applies the
 * product's filters to them. The text search is not run again.
 *
 *   search   Qirvox's ids, a few spare, hydrated in that order.
 *   browse   a query: up to every reachable page of candidates from Qirvox
 *            (100 pages of 24), filtered and sorted by PostgreSQL over those
 *            ids only, then paginated. The same candidates for every page,
 *            so pages never overlap or skip. Without a query there is
 *            nothing to match, and the catalogue's own browse answers; it
 *            answers too for a query inside a set chosen game by game
 *            (spawnd's demos, the viewer's games), which the first 2,400
 *            candidates of the whole catalogue could miss.
 *   count    the engine's count of matches, capped.
 *
 * Throws `QirvoxUnavailable` when the index is not ready; the caller falls
 * back to PostgreSQL.
 */
export class QirvoxUnavailable extends Error {
  constructor(readonly reason: string) {
    super(`qirvox unavailable: ${reason}`);
    this.name = "QirvoxUnavailable";
  }
}

export type IndexHandle = {
  ready(): QirvoxEngine | null;
  unavailableReason(): string;
};

/** What this provider needs from the catalogue database. */
export type CatalogRows = {
  hydrate(ids: number[]): Promise<CatalogDocument[]>;
  browseCandidates(
    ids: number[],
    filters: CatalogSearchFilters,
  ): Promise<{ rows: CatalogDocument[]; total: number }>;
  browse(
    filters: CatalogSearchFilters,
  ): Promise<{ rows: CatalogDocument[]; total: number }>;
  count(query: string, cap: number): Promise<number>;
};

/** Candidates for a filtered page: every page the catalogue lets you reach. */
const CANDIDATES = CATALOG_MAX_PAGE * CATALOG_PAGE_SIZE;
/** Spare results for a plain search, in case the catalogue removed some. */
const SPARE = 8;

const clean = (query: string) => query.trim().replace(/\s+/g, " ").slice(0, 80);

export class QirvoxSearchProvider {
  constructor(
    private readonly index: IndexHandle,
    private readonly rows: CatalogRows,
  ) {}

  private engine() {
    const engine = this.index.ready();
    if (!engine) throw new QirvoxUnavailable(this.index.unavailableReason());
    return engine;
  }

  private ids(query: string, limit: number, page?: number) {
    return this.engine()
      .search(query, { limit, page })
      .hits.map((hit) => Number(hit.id))
      .filter((id) => Number.isSafeInteger(id) && id > 0);
  }

  async search(query: string, limit = 12) {
    const term = clean(query);
    if (term.length < 2) return [];
    const size = Math.max(1, Math.min(24, limit));
    const rows = await this.rows.hydrate(this.ids(term, size + SPARE));
    return rows.slice(0, size);
  }

  async browse(filters: CatalogSearchFilters) {
    const term = clean(filters.query);
    if (term.length < 2) return this.rows.browse(filters);
    // A set chosen game by game (spawnd's demos, the viewer's games) is
    // searched inside, by the catalogue, which filters before it ranks.
    // Qirvox ranks the whole catalogue and hands over its first 2,400: for
    // "the", 38,152 matches, and none of the ten demos with "the" in their
    // name was among them (docs/qirvox/production.md, Limitations).
    if (keepsToChosenSet(filters))
      return this.rows.browse({ ...filters, query: term });
    // Every reachable page's ids, decided as one page is (what joins when
    // the complete matches run short), so the first page is the search box's.
    return this.rows.browseCandidates(
      this.ids(term, CANDIDATES, CATALOG_PAGE_SIZE),
      {
        ...filters,
        query: term,
      },
    );
  }

  async count(query: string, cap = 1000) {
    const term = clean(query);
    if (term.length < 2) return this.rows.count(query, cap);
    return Math.min(cap, this.engine().search(term, { limit: 1 }).total);
  }
}
