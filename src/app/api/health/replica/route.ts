import { catalogSearchStatus } from "@/features/catalog/server/persistent-catalog";
import { loadMediaNative } from "@/integrations/media-native/native";
import { catalogRedis } from "@/integrations/redis/catalog-redis-client";
import {
  HEALTH_HEADERS,
  HEALTH_TIMEOUT_MS,
} from "@/server/health/health-check";
import {
  appliedMigrations,
  authDatabaseAnswers,
  catalogAnswers,
  catalogSchemaAnswers,
  databaseSchemaAnswers,
} from "@/server/health/health-probes";
import { classifyReplica } from "@/server/health/replica-health";
import { buildInfo, instanceInfo } from "@/server/runtime/instance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function answers(probe: () => Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      probe().then(
        (value) => value !== false,
        () => false,
      ),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), HEALTH_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** The ledger's versions, or null when the database does not say in time. */
async function ledger() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      appliedMigrations().catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), HEALTH_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * This replica's health, build and identity (replica-health.ts): read by
 * the rolling deploy on each application's own address, and by operators.
 * Cheap: one indexed read per database, the migration ledger's versions
 * (read by the next deploy, never a check), a Redis lookup and, until each
 * database has what this build needs, one system catalogue read on it, all
 * with a deadline; no IGDB, no warm cache needed. The first answer also
 * loads the uloggd-media module, whose self test decodes two built-in clips
 * in a few milliseconds; later ones reuse the result. 503 only when the
 * replica cannot serve, or runs a build a product or catalogue migration
 * has not reached.
 */
export async function GET() {
  const search = catalogSearchStatus();
  const [
    database,
    databaseSchema,
    catalog,
    catalogSchema,
    redis,
    clips,
    migrations,
  ] = await Promise.all([
    answers(authDatabaseAnswers),
    answers(databaseSchemaAnswers),
    answers(catalogAnswers),
    answers(catalogSchemaAnswers),
    process.env.REDIS_URL
      ? answers(() => catalogRedis().hmGet("{uloggd:health}:probe", ["x"]))
      : Promise.resolve(null),
    answers(() => loadMediaNative()),
    ledger(),
  ]);
  const checks = {
    database,
    databaseSchema,
    catalog,
    catalogSchema,
    redis,
    search: { engine: search.engine, index: search.index?.state ?? null },
    clips,
  };
  const status = classifyReplica(checks);
  const instance = instanceInfo();
  const build = buildInfo();
  return new Response(
    JSON.stringify({
      status,
      checks,
      search: search.index
        ? {
            documents: search.index.documents,
            indexVersion: search.index.indexVersion,
            sourceVersion: search.index.sourceVersion,
            syncedAt: search.index.syncedAt,
          }
        : null,
      build,
      // Read by the next deploy before it uploads (replicas.mjs): never a
      // check, so a ledger that does not answer leaves the status alone.
      migrations,
      instance: { id: instance.id, cluster: instance.cluster },
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    }),
    { status: status === "down" ? 503 : 200, headers: HEALTH_HEADERS },
  );
}
