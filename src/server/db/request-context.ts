import "server-only";
import type { PoolClient } from "pg";
import { apiPool } from "@/server/db/pool";
import {
  identityTransactionSql,
  type DatabaseIdentity,
} from "./transaction-context";

/** The request's role and identity expire on commit or rollback, before pool reuse. */
export async function withRequestDatabase<T>(
  identity: DatabaseIdentity,
  run: (client: PoolClient) => Promise<T>,
  backend = false,
): Promise<T> {
  const client = await apiPool().connect();
  try {
    await client.query(identityTransactionSql(identity, backend));
    const value = await run(client);
    await client.query("commit");
    return value;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
