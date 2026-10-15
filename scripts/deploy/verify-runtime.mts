import { Client } from "pg";
import sharp from "sharp";
import { availableParallelism } from "node:os";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import {
  ARGON2_POLICY,
  hashPassword,
  verifyPassword,
} from "../../src/integrations/better-auth/password";
import { screenProfileImage } from "../../src/server/media/server-image-screening";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { randomUUID } from "node:crypto";
import bcrypt from "bcrypt";
import * as schema from "../../src/server/db/schema/auth";
import { createUloggdAuth } from "../../src/integrations/better-auth/config";
import { readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";
import { PostgresSearchProvider } from "../../src/integrations/catalog-postgres/search-provider";
import {
  catalogRedisOptions,
  createCatalogRedisClient,
} from "../../src/integrations/redis/catalog-redis-client";

const stats = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  return {
    p50Ms: Math.round(sorted[Math.floor(sorted.length * 0.5)]),
    p95Ms: Math.round(
      sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],
    ),
  };
};
const connections = ["DATABASE_URL", "CATALOG_DATABASE_URL"] as const;
const databases = connections.map(
  (name) => new URL(postgresConnection(process.env, name).connectionString!),
);
if (
  databases[0].hostname === databases[1].hostname &&
  databases[0].pathname === databases[1].pathname
)
  throw new Error("Runtime databases must be independent");
for (const name of connections) {
  const client = new Client({
    ...postgresConnection(process.env, name),
    connectionTimeoutMillis: 10000,
  });
  try {
    await client.connect();
    const ssl = (
      await client.query(
        "select ssl from pg_stat_ssl where pid=pg_backend_pid()",
      )
    ).rows[0]?.ssl;
    if (!ssl) throw new Error("Runtime database TLS missing");
    await client.query(
      name === "DATABASE_URL"
        ? 'set role uloggd_backend; select count(*) from uloggd_auth."user"'
        : "set role uloggd_catalog; select count(*) from catalog.games",
    );
    if (
      name === "DATABASE_URL" &&
      !(
        await client.query(
          "select to_regprocedure('public.commit_profile_media(uuid,text,text,boolean,text,text)') is not null as migrated",
        )
      ).rows[0].migrated
    )
      throw new Error("Runtime media migration missing");
    // From field policy 4 the games upsert writes catalog.game_websites in
    // every transaction, so this build fails every catalogue write until
    // catalogue migration 0007 has run. Asked as uloggd_catalog, the role
    // that writes it; the migration creates the table and its grant together.
    if (
      name === "CATALOG_DATABASE_URL" &&
      !(
        await client.query(
          "select to_regclass('catalog.game_websites') is not null as migrated",
        )
      ).rows[0].migrated
    )
      throw new Error("Catalogue migration 0007 missing");
    console.info("runtime.database.verified", {
      database: name,
      tlsVerified: true,
    });
  } finally {
    await client.end();
  }
}
const catalog = new Pool({
  ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
  max: 1,
});
const cache = createCatalogRedisClient(catalogRedisOptions());
try {
  const repository = new PostgresCatalogRepository(catalog);
  const ids = (
    await catalog.query(
      "select id from catalog.games where detail_complete order by id limit 5",
    )
  ).rows.map((row) => Number(row.id));
  if (ids.length !== 5) throw new Error("Runtime catalog documents missing");
  const lookupTimes: number[] = [],
    searchTimes: number[] = [],
    redisTimes: number[] = [];
  const search = new PostgresSearchProvider(catalog);
  let cacheHits = 0;
  for (let index = 0; index < 12; index++) {
    let started = performance.now();
    if ((await repository.byIds(ids, true)).length !== ids.length)
      throw new Error("Runtime catalog lookup incomplete");
    lookupTimes.push(performance.now() - started);
    started = performance.now();
    await search.search("pokemon");
    searchTimes.push(performance.now() - started);
    started = performance.now();
    const cached = await cache.hmGet(
      "{uloggd:igdb:v1}:data",
      ids.map((id) => "document:v2:detail:id:" + id),
    );
    redisTimes.push(performance.now() - started);
    cacheHits += cached.filter(Boolean).length;
  }
  console.info("runtime.catalog.benchmark", {
    platform: process.platform,
    lookup: stats(lookupTimes),
    search: stats(searchTimes),
    redisRead: stats(redisTimes),
    cacheHits,
    igdbRequests: 0,
  });
} finally {
  cache.close();
  await catalog.end();
}
const hashTimes: number[] = [],
  verifyTimes: number[] = [];
for (let index = 0; index < 12; index++) {
  const password = "RuntimeProbeOnly123!" + index;
  let started = performance.now();
  const value = await hashPassword(password);
  hashTimes.push(performance.now() - started);
  started = performance.now();
  if (!(await verifyPassword({ hash: value, password })))
    throw new Error("Runtime Argon2 verification failed");
  verifyTimes.push(performance.now() - started);
}
console.info("runtime.argon2.benchmark", {
  platform: process.platform,
  runtime: process.version,
  cores: availableParallelism(),
  policy: ARGON2_POLICY,
  hash: stats(hashTimes),
  verify: stats(verifyTimes),
  peakRssBytes: process.resourceUsage().maxRSS * 1024,
});
const pixels = Buffer.alloc(96 * 96 * 4 * 10, 255);
for (let frame = 0; frame < 10; frame++)
  for (let y = 20; y < 60; y++)
    for (let x = 20; x < 60; x++) {
      const offset = ((frame * 96 + y) * 96 + x) * 4;
      pixels[offset] = 30;
      pixels[offset + 1] = 110;
      pixels[offset + 2] = 175;
    }
const animated = await sharp(pixels, {
  animated: true,
  raw: { width: 96, height: 960, channels: 4, pageHeight: 96 },
})
  .gif({ delay: Array(10).fill(80), loop: 2, keepDuplicateFrames: true })
  .toBuffer();
const times: number[] = [];
const privateFixture = join(
  process.cwd(),
  "src/server/runtime/runtime-media-probe.gif",
);
const supplied = await readFile(privateFixture).catch((error) => {
  if (error.code === "ENOENT") return null;
  throw error;
});
const benchmarkInput = supplied ?? animated;
const originalMeta = await sharp(benchmarkInput, { animated: true }).metadata();
const loopLag = monitorEventLoopDelay({ resolution: 20 });
loopLag.enable();
try {
  for (let index = 0; index < 3; index++) {
    const started = performance.now();
    const result = await screenProfileImage(
      benchmarkInput,
      "avatar",
      "image/gif",
      { forceScreening: true },
    );
    const meta = await sharp(result.processed).metadata();
    if (
      meta.pages !== originalMeta.pages ||
      (meta.loop ?? 0) !== (originalMeta.loop ?? 0) ||
      JSON.stringify(meta.delay) !== JSON.stringify(originalMeta.delay) ||
      result.verdict.sensitive
    )
      throw new Error("Runtime animation/screening validation failed");
    times.push(performance.now() - started);
    console.info("runtime.media.sample", {
      index,
      frames: meta.pages,
      inputBytes: benchmarkInput.length,
      outputBytes: result.image.optimizedBytes,
      ...result.image.timings,
      ...result.screening,
    });
  }
  console.info("runtime.media.benchmark", {
    platform: process.platform,
    samples: 3,
    ...stats(times),
    eventLoopP95Ms: Math.round(loopLag.percentile(95) / 1e6),
    processingConcurrency:
      Number(process.env.IMAGE_PROCESSING_CONCURRENCY) || 1,
    peakRssBytes: process.resourceUsage().maxRSS * 1024,
  });
} finally {
  loopLag.disable();
  if (supplied) await unlink(privateFixture);
}

// Official server API: no HTTP captcha bypass or public fixture endpoint.
// Verified synthetic credentials are isolated, never mailed, and always removed.
const fixtureId = randomUUID(),
  email = "runtime-" + fixtureId + "@example.test";
const admin = new Client(postgresConnection(process.env));
let connected = false;
const authPool = new Pool({
  ...postgresConnection(process.env),
  max: 2,
  onConnect: async (client) => {
    await client.query("set role uloggd_backend");
  },
});
try {
  await admin.connect();
  connected = true;
  const password = "RuntimeFixtureOnly123!";
  await admin.query(
    'insert into uloggd_auth."user"(id,name,email,email_verified) values($1,$2,$3,true)',
    [fixtureId, "Runtime fixture", email],
  );
  await admin.query(
    "insert into uloggd_auth.account(id,user_id,account_id,provider_id,password,created_at,updated_at) values($1,$2::uuid,$2::text,'credential',$3,now(),now())",
    [randomUUID(), fixtureId, await bcrypt.hash(password, 4)],
  );
  const auth = createUloggdAuth(drizzle(authPool, { schema }), {
    send: async () => {
      throw new Error("Runtime fixtures must not send email");
    },
  });
  const response = await auth.api.signInEmail({
    body: { email, password },
    asResponse: true,
  });
  if (response.status !== 200) throw new Error("Runtime native login failed");
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const session = await auth.api.getSession({
    headers: new Headers({ cookie }),
  });
  if (session?.user.id !== fixtureId)
    throw new Error("Runtime native session failed");
  const promoted = (
    await admin.query(
      "select password from uloggd_auth.account where user_id=$1 and provider_id='credential'",
      [fixtureId],
    )
  ).rows[0].password;
  if (!promoted.startsWith("$argon2id$"))
    throw new Error("Runtime password promotion failed");
  await auth.api.signOut({ headers: new Headers({ cookie }) });
  if (await auth.api.getSession({ headers: new Headers({ cookie }) }))
    throw new Error("Runtime logout failed");
  console.info("runtime.auth.verified", {
    login: true,
    session: true,
    logout: true,
    legacyPromotion: true,
  });
} finally {
  if (connected)
    await admin.query('delete from uloggd_auth."user" where id=$1', [
      fixtureId,
    ]);
  await admin.end();
  await authPool.end();
}
