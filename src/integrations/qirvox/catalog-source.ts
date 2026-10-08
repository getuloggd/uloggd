import type { CatalogGameRow } from "./game-documents";

/**
 * What the in-process indexer reads from the catalogue (PostgreSQL, the
 * source of truth): the games page by page for a build, and what changed
 * since a cursor for the updates after it. Reads only.
 *
 * Every write to catalog.games sets updated_at (the IGDB upsert, tombstones,
 * the relevance rebuild), so it is the change feed; deletions arrive as rows
 * with `deleted` set. uloggd's popularity, which feeds the prior, changes in
 * catalog.community_signals and is followed by its computed_at.
 */
export type SourceRow = CatalogGameRow & {
  popularity: number;
  updated_at: string;
};

export type ChangeCursor = { at: string; id: string };

export interface CatalogSource {
  /** Games with id above `after`, by id, with their popularity. */
  games(after: string, limit: number): Promise<SourceRow[]>;
  /** Games changed after `cursor`, oldest change first. */
  changed(cursor: ChangeCursor, limit: number): Promise<SourceRow[]>;
  /** Games whose popularity was recomputed after `since`, and the newest such time. */
  repopularised(since: string): Promise<{ rows: SourceRow[]; latest: string }>;
  /** The database's clock, minus `marginSeconds`: where a sync starts. */
  clock(marginSeconds: number): Promise<string>;
}

type Queryable = {
  query<R>(sql: string, values?: unknown[]): Promise<{ rows: R[] }>;
};

const COLUMNS = `g.id::text as id,g.name,g.aliases,g.catalog_relevance_tier as tier,
  g.catalog_relevance_score as relevance,g.cover_image_id,g.deleted_at is not null as deleted,
  coalesce(s.popularity_score,0) as popularity,
  to_char(g.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at`;

export class PostgresCatalogSource implements CatalogSource {
  constructor(private readonly pool: Queryable) {}

  async games(after: string, limit: number) {
    const { rows } = await this.pool.query<SourceRow>(
      `select ${COLUMNS} from catalog.games g
         left join catalog.community_signals s on s.game_id = g.id
       where g.id > $1::bigint order by g.id limit $2`,
      [after, limit],
    );
    return rows;
  }

  async changed(cursor: ChangeCursor, limit: number) {
    const { rows } = await this.pool.query<SourceRow>(
      `select ${COLUMNS} from catalog.games g
         left join catalog.community_signals s on s.game_id = g.id
       where (g.updated_at, g.id) > ($1::timestamptz, $2::bigint)
       order by g.updated_at, g.id limit $3`,
      [cursor.at, cursor.id, limit],
    );
    return rows;
  }

  async repopularised(since: string) {
    const { rows } = await this.pool.query<SourceRow & { computed_at: string }>(
      `select ${COLUMNS},
         to_char(s.computed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as computed_at
       from catalog.community_signals s join catalog.games g on g.id = s.game_id
       where s.computed_at > $1::timestamptz
       order by s.computed_at limit 5000`,
      [since],
    );
    return {
      rows,
      latest: rows.length ? rows[rows.length - 1].computed_at : since,
    };
  }

  async clock(marginSeconds: number) {
    const { rows } = await this.pool.query<{ at: string }>(
      `select to_char((now() - make_interval(secs => $1)) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at`,
      [marginSeconds],
    );
    return rows[0].at;
  }
}
