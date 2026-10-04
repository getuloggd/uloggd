import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { apiPool } from "@/server/db/pool";
import * as authSchema from "@/server/db/schema/auth";

/** Drizzle and raw domain SQL share the same bounded PostgreSQL pool. */
export function database() {
  return drizzle(apiPool(), { schema: authSchema });
}
