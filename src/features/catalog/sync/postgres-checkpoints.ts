import type { Pool, PoolClient } from "pg";
import type { CheckpointState, CheckpointStore } from "./keyset-sync";

/** `catalog.sync_checkpoints`, one row per job ("bootstrap:games", ...). */
export class PostgresCheckpoints implements CheckpointStore {
  constructor(readonly db: Pool | PoolClient) {}

  async load(name: string): Promise<CheckpointState | null> {
    const { rows } = await this.db.query<{
      cursor_id: string;
      records_processed: string;
      status: string;
    }>(
      "select cursor_id,records_processed,status from catalog.sync_checkpoints where name=$1",
      [name],
    );
    return rows[0]
      ? {
          cursorId: Number(rows[0].cursor_id),
          recordsProcessed: Number(rows[0].records_processed),
          status: rows[0].status,
        }
      : null;
  }

  async advance(name: string, cursorId: number, recordsProcessed: number) {
    await this.db.query(
      `insert into catalog.sync_checkpoints(name,cursor_id,records_processed,status,started_at,updated_at)
       values($1,$2,$3,'running',now(),now())
       on conflict(name) do update set cursor_id=$2,records_processed=$3,updated_at=now()`,
      [name, cursorId, recordsProcessed],
    );
  }

  async mark(
    name: string,
    status: "running" | "completed" | "storage_guard" | "failed" | "paused",
    detail: Record<string, unknown> = {},
  ) {
    await this.db.query(
      `insert into catalog.sync_checkpoints(name,status,started_at,detail,completed_at,updated_at)
       values($1,$2,now(),$3::jsonb,case when $2='completed' then now() end,now())
       on conflict(name) do update set status=$2,
         started_at=case when $2='running' and catalog.sync_checkpoints.status<>'running' then now() else catalog.sync_checkpoints.started_at end,
         completed_at=case when $2='completed' then now() else catalog.sync_checkpoints.completed_at end,
         detail=catalog.sync_checkpoints.detail||$3::jsonb,updated_at=now()`,
      [name, status, JSON.stringify(detail)],
    );
  }
}
