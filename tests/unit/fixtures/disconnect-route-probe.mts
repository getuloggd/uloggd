import { mock } from "node:test";

/**
 * Runs `DELETE /api/v1/account/connections/[service]` against a database that
 * only records what it is asked and a Redis that only records what it is told
 * to forget, and prints each answer. Run in a child process by
 * `tests/unit/features/connections/disconnect-route.test.mts`, as
 * `api-route-probe.mts` is: module mocks have to be in place before the route
 * is imported, and `server-only` needs the react-server condition.
 *
 * Only the edges are replaced: who is asking, the rate counter, the
 * transaction, the media queue and the shared Redis client. `apiRoute`, the
 * handler and `forgetXboxPresence` are the real ones.
 */

// The Xbox modules reach the site config, which reads the site's origin
// from the environment the server runs in.
process.env.NEXT_PUBLIC_SITE_URL ??= "https://uloggd.com";

const VIEWER = "00000000-0000-4000-8000-000000000001";

type Step = { sql?: string; as?: string | null; forgot?: string[] };
type RedisMode = "ok" | "missing" | "failing" | "broken";

let steps: Step[] = [];
let failQuery = false;
let redisMode: RedisMode = "ok";

mock.module("@/server/auth/api-identity", {
  namedExports: {
    identifyRequest: async () => ({
      kind: "session",
      profileId: VIEWER,
      sessionId: "session",
      mfaVerified: true,
      passkeyVerified: false,
      secondFactorOwed: false,
    }),
  },
});
mock.module("@/server/api/limit", {
  namedExports: {
    claimRate: async () => ({
      allowed: true,
      limit: 60,
      remaining: 59,
      reset: new Date(0),
    }),
    rateHeaders: () => ({}),
    retryAfterSeconds: () => 0,
  },
});
mock.module("@/server/api/owner", {
  namedExports: {
    asOwner: async (
      profileId: string | null,
      run: (client: unknown) => Promise<unknown>,
    ) =>
      run({
        query: async (sql: string) => {
          steps.push({ sql: sql.replace(/\s+/g, " ").trim(), as: profileId });
          if (failQuery) throw new Error("database unavailable");
          return { rows: [] };
        },
      }),
  },
});
mock.module("@/server/media/media-cleanup", {
  namedExports: {
    scheduleMediaCleanup: () => {},
    drainMediaCleanup: async () => {},
    rollbackMedia: async () => {},
  },
});
// "missing" is a server without Redis, "failing" a Redis whose command fails
// and "broken" a client that cannot even be built.
mock.module("@/integrations/redis/redis-client", {
  namedExports: {
    sharedRedis: () => {
      if (redisMode === "missing") return null;
      if (redisMode === "broken") throw new Error("bad Redis options");
      return {
        del: async (keys: string[]) => {
          steps.push({ forgot: keys });
          if (redisMode === "failing") throw new Error("Redis unavailable");
        },
      };
    },
  },
});

const connections =
  await import("@/app/api/v1/account/connections/[service]/route");

async function disconnect(
  service: string,
  init: { failQuery?: boolean; redis?: RedisMode } = {},
) {
  steps = [];
  failQuery = init.failQuery ?? false;
  redisMode = init.redis ?? "ok";
  const response = await connections.DELETE(
    new Request(`https://uloggd.com/api/v1/account/connections/${service}`, {
      method: "DELETE",
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    steps,
  };
}

const answers: Record<string, Awaited<ReturnType<typeof disconnect>>> = {};
answers.xbox = await disconnect("xbox");
answers.steam = await disconnect("steam");
answers.twitch = await disconnect("twitch");
answers.refused = await disconnect("xbox", { failQuery: true });
answers.withoutRedis = await disconnect("xbox", { redis: "missing" });
answers.redisFails = await disconnect("xbox", { redis: "failing" });
answers.redisBroken = await disconnect("xbox", { redis: "broken" });

console.log(JSON.stringify({ viewer: VIEWER, answers }));
