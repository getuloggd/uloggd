import type { Pool, PoolClient } from "pg";
import type { PostgresCatalogRepository } from "@/integrations/catalog-postgres/catalog-repository";
import type { CatalogDocument } from "@/integrations/igdb/catalog-document";

/**
 * The IGDB webhook inbox, drained out of any request.
 *
 * The route only records an event. This worker claims pending rows with
 * `FOR UPDATE SKIP LOCKED` (so two workers never take the same event), then:
 *
 * - create / update / repair: fetches the current document from IGDB under
 *   the field policy. The event body is a trigger, never the source: an
 *   out-of-order update cannot write stale data because what is written is
 *   always IGDB's current answer, and the repository refuses anything older
 *   than what is stored.
 * - delete: tombstones the row. It leaves search and discovery, and keeps
 *   resolving for the libraries and reviews that point at it.
 *
 * Then it invalidates exactly the cache keys of what changed. A failure
 * retries with backoff; after eight attempts the row is left for a person.
 */
export type InboxRow = {
  id: number;
  endpoint: "games" | "companies";
  operation: "create" | "update" | "delete" | "repair";
  entity_id: number;
  attempts: number;
};

export type InboxDependencies = {
  db: Pool;
  repository: PostgresCatalogRepository;
  fetchGames: (ids: number[]) => Promise<CatalogDocument[]>;
  fetchCompanies: (ids: number[]) => Promise<Record<string, unknown>[]>;
  /** Removes these keys from the shared cache (Redis). */
  invalidate: (keys: string[]) => Promise<void>;
  gameKeys: (game: { id: number; slug?: string | null }) => string[];
  limit?: number;
};

export type InboxReport = {
  claimed: number;
  processed: number;
  failed: number;
  fetched: number;
  tombstoned: number;
};

const MAX_ATTEMPTS = 8;

async function claim(db: Pool, limit: number) {
  const client = await db.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<InboxRow>(
      `select id,endpoint,operation,entity_id,attempts from catalog.webhook_inbox
       where processed_at is null and available_at <= now() and attempts < $2
       order by available_at, id limit $1 for update skip locked`,
      [limit, MAX_ATTEMPTS],
    );
    if (rows.length)
      await client.query(
        `update catalog.webhook_inbox set processing_started_at=now(),attempts=attempts+1,updated_at=now()
         where id=any($1::bigint[])`,
        [rows.map((row) => row.id)],
      );
    await client.query("commit");
    return rows.map((row) => ({
      ...row,
      id: Number(row.id),
      entity_id: Number(row.entity_id),
    }));
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function finish(db: Pool | PoolClient, ids: number[]) {
  if (!ids.length) return;
  await db.query(
    `update catalog.webhook_inbox set processed_at=now(),last_error=null,updated_at=now() where id=any($1::bigint[])`,
    [ids],
  );
}

async function fail(db: Pool, rows: InboxRow[], error: unknown) {
  if (!rows.length) return;
  // Only the message, shortened: never a body, a token or a query.
  const message =
    error instanceof Error ? error.message.slice(0, 200) : "processing failed";
  await db.query(
    `update catalog.webhook_inbox set last_error=$2,
       available_at=now()+make_interval(secs => least(3600, 30 * power(2, attempts))),
       processing_started_at=null,updated_at=now()
     where id=any($1::bigint[])`,
    [rows.map((row) => row.id), message],
  );
}

/** Slugs before the change, so a renamed game's old slug key is dropped too. */
async function knownSlugs(db: Pool, ids: number[]) {
  if (!ids.length) return new Map<number, string>();
  const { rows } = await db.query<{ id: string; slug: string }>(
    "select id,slug from catalog.games where id=any($1::bigint[])",
    [ids],
  );
  return new Map(rows.map((row) => [Number(row.id), row.slug]));
}

export async function drainInbox(
  deps: InboxDependencies,
): Promise<InboxReport> {
  const report: InboxReport = {
    claimed: 0,
    processed: 0,
    failed: 0,
    fetched: 0,
    tombstoned: 0,
  };
  const rows = await claim(deps.db, deps.limit ?? 100);
  report.claimed = rows.length;
  if (!rows.length) return report;
  for (const endpoint of ["games", "companies"] as const) {
    const mine = rows.filter((row) => row.endpoint === endpoint);
    const deletes = mine.filter((row) => row.operation === "delete");
    const fetches = mine.filter((row) => row.operation !== "delete");
    // A delete and a later create for the same id in one batch: the fetch
    // decides, since it reads IGDB's state now rather than the event order.
    const fetchIds = [...new Set(fetches.map((row) => row.entity_id))];
    const deleteIds = [...new Set(deletes.map((row) => row.entity_id))].filter(
      (id) => !fetchIds.includes(id),
    );
    try {
      const before =
        endpoint === "games"
          ? await knownSlugs(deps.db, [...fetchIds, ...deleteIds])
          : new Map<number, string>();
      if (deleteIds.length)
        report.tombstoned += await deps.repository.tombstone(
          endpoint,
          deleteIds,
        );
      if (fetchIds.length) {
        if (endpoint === "games") {
          const documents = await deps.fetchGames(fetchIds);
          report.fetched += documents.length;
          await deps.repository.upsert(documents, true);
          // An id IGDB no longer returns was deleted upstream.
          const returned = new Set(documents.map((row) => row.id));
          const gone = fetchIds.filter((id) => !returned.has(id));
          if (gone.length)
            report.tombstoned += await deps.repository.tombstone("games", gone);
          await deps.invalidate(
            [
              ...documents.flatMap((row) => deps.gameKeys(row)),
              ...[...before].flatMap(([id, slug]) =>
                deps.gameKeys({ id, slug }),
              ),
            ].filter((key, index, all) => all.indexOf(key) === index),
          );
        } else {
          const companies = await deps.fetchCompanies(fetchIds);
          report.fetched += companies.length;
          await deps.repository.upsertCompanies(companies);
          const returned = new Set(companies.map((row) => Number(row.id)));
          const gone = fetchIds.filter((id) => !returned.has(id));
          if (gone.length)
            report.tombstoned += await deps.repository.tombstone(
              "companies",
              gone,
            );
        }
      } else if (endpoint === "games" && deleteIds.length) {
        await deps.invalidate(
          [...before].flatMap(([id, slug]) => deps.gameKeys({ id, slug })),
        );
      }
      await finish(
        deps.db,
        mine.map((row) => row.id),
      );
      report.processed += mine.length;
    } catch (error) {
      await fail(deps.db, mine, error);
      report.failed += mine.length;
    }
  }
  return report;
}
