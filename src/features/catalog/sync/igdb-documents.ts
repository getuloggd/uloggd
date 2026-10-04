import {
  IGDB_GAME_CATALOG_FIELDS,
  IGDB_COMPANY_CATALOG_FIELDS,
} from "@/integrations/igdb/catalog-field-policy";
import { igdbFetch } from "@/integrations/igdb/transport";
import type { CatalogDocument } from "@/integrations/igdb/catalog-document";

/**
 * Fetches current documents from IGDB by id, under the field policy.
 * Jobs only (webhook worker, repair, reconciliation): never imported by a
 * page or route, which `tests/unit/features/catalog/zero-igdb.test.mts`
 * checks.
 */
export async function fetchGamesByIds(ids: number[]) {
  const safe = [...new Set(ids)].filter(
    (id) => Number.isSafeInteger(id) && id > 0,
  );
  const rows: CatalogDocument[] = [];
  for (let index = 0; index < safe.length; index += 200) {
    const batch = safe.slice(index, index + 200);
    rows.push(
      ...(await igdbFetch<CatalogDocument>(
        "games",
        `${IGDB_GAME_CATALOG_FIELDS} where id = (${batch.join(",")}); limit ${batch.length};`,
      )),
    );
  }
  return rows;
}

export async function fetchCompaniesByIds(ids: number[]) {
  const safe = [...new Set(ids)].filter(
    (id) => Number.isSafeInteger(id) && id > 0,
  );
  const rows: Record<string, unknown>[] = [];
  for (let index = 0; index < safe.length; index += 200) {
    const batch = safe.slice(index, index + 200);
    rows.push(
      ...(await igdbFetch<Record<string, unknown>>(
        "companies",
        `${IGDB_COMPANY_CATALOG_FIELDS} where id = (${batch.join(",")}); limit ${batch.length};`,
      )),
    );
  }
  return rows;
}
