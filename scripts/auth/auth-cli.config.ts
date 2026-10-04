import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { loadEnvConfig } from "@next/env";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { createUloggdAuth } from "../../src/integrations/better-auth/config";
import { createResendAuthMailer } from "../../src/integrations/resend/auth-mailer";
import * as schema from "../../src/server/db/schema/auth";

loadEnvConfig(process.cwd(), true);
// The CLI owns its process and pool; application code always reuses apiPool.
export const auth = createUloggdAuth(
  drizzle(new Pool({ ...postgresConnection() }), { schema }),
  createResendAuthMailer(
    process.env.RESEND_API_KEY!,
    process.env.AUTH_FROM_EMAIL!,
  ),
);
