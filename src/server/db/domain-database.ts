import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PoolClient } from "pg";
import * as domainSchema from "./schema/domain";

/** Domain CRUD runs on the caller's already authorized transaction. */
export function domainDatabase(client: PoolClient) {
  return drizzle(client, { schema: domainSchema });
}

export type DomainDatabase = ReturnType<typeof domainDatabase>;
