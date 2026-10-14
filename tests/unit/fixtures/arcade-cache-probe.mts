import net from "node:net";

/**
 * Runs the Arcade cache against Redis in four states and prints what it saw:
 * a working store, a store whose every command fails, the real client aimed
 * at a closed port, and a real client against a minimal RESP server. Run in a
 * child process by `tests/unit/features/arcade/arcade-cache.test.mts`,
 * because the modules' `server-only` marker needs the react-server
 * condition.
 */

type Store = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(keys: string[]): Promise<void>;
  close(): void;
};

const APP = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const INSTANCE = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const POLICY = {
  origin: "https://play.studio.io",
  app_id: APP,
  release_id: "11111111-1111-4111-8111-111111111111",
};

function memoryStore() {
  const data = new Map<string, string>();
  const ttls = new Map<string, number>();
  const store: Store = {
    async get(key) {
      return data.get(key) ?? null;
    },
    async set(key, value, ttlSeconds) {
      data.set(key, value);
      ttls.set(key, ttlSeconds);
    },
    async del(keys) {
      for (const key of keys) data.delete(key);
    },
    close() {},
  };
  return { store, data, ttls };
}

const failing: Store = {
  get: async () => {
    throw new Error("Redis unavailable");
  },
  set: async () => {
    throw new Error("Redis unavailable");
  },
  del: async () => {
    throw new Error("Redis unavailable");
  },
  close() {},
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** Read through a function, so no narrowing of the global outlives a block. */
function closeShared() {
  globalThis.uloggdSharedRedis?.close();
}

function pointRedisAt(store: Store | undefined, url = "redis://127.0.0.1:1") {
  process.env.REDIS_URL = url;
  globalThis.uloggdSharedRedis = store as never;
}

/** A RESP server that knows GET, SET and DEL and says OK to the rest. */
async function respServer() {
  const data = new Map<string, string>();
  const commands: string[] = [];
  const server = net.createServer((socket) => {
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      for (;;) {
        const head = /^\*(\d+)\r\n/.exec(buffer);
        if (!head) return;
        const parts: string[] = [];
        let offset = head[0].length;
        for (let index = 0; index < Number(head[1]); index++) {
          const length = /^\$(\d+)\r\n/.exec(buffer.slice(offset));
          if (!length) return;
          offset += length[0].length;
          const end = offset + Number(length[1]);
          if (buffer.length < end + 2) return;
          parts.push(buffer.slice(offset, end));
          offset = end + 2;
        }
        buffer = buffer.slice(offset);
        const name = parts[0].toUpperCase();
        commands.push([name, ...parts.slice(1)].join(" "));
        if (name === "GET") {
          const value = data.get(parts[1]);
          socket.write(
            value === undefined
              ? "$-1\r\n"
              : `$${Buffer.byteLength(value)}\r\n${value}\r\n`,
          );
        } else if (name === "SET") {
          data.set(parts[1], parts[2]);
          socket.write("+OK\r\n");
        } else if (name === "DEL") {
          let removed = 0;
          for (const key of parts.slice(1)) if (data.delete(key)) removed++;
          socket.write(`:${removed}\r\n`);
        } else socket.write("+OK\r\n");
      }
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  return {
    url: `redis://127.0.0.1:${(server.address() as net.AddressInfo).port}`,
    data,
    commands,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const cache =
  await import("../../../src/features/arcade/server/arcade-cache.ts");
const redisClient =
  await import("../../../src/integrations/redis/redis-client.ts");
const out: Record<string, unknown> = {};

// --- A working store ----------------------------------------------------
{
  const { store, data, ttls } = memoryStore();
  pointRedisAt(store);
  let loads = 0;
  const loadPolicy = async () => {
    loads++;
    return POLICY;
  };
  const first = await cache.cachedLivePolicy("star-hopper", loadPolicy);
  await settle();
  const second = await cache.cachedLivePolicy("star-hopper", loadPolicy);
  out.policy = {
    first,
    second,
    loads,
    ttl: ttls.get("arcade:frame:live:star-hopper"),
  };

  let nullLoads = 0;
  const loadNull = async () => {
    nullLoads++;
    return null;
  };
  await cache.cachedLivePolicy("hidden-game", loadNull);
  await settle();
  const cachedNull = await cache.cachedLivePolicy("hidden-game", loadNull);
  out.nullPolicy = { value: cachedNull, loads: nullLoads };

  let badSlugLoads = 0;
  await cache.cachedLivePolicy(
    "Bad Slug!",
    async () => (badSlugLoads++, POLICY),
  );
  await cache.cachedLivePolicy(
    "Bad Slug!",
    async () => (badSlugLoads++, POLICY),
  );
  out.badSlug = {
    loads: badSlugLoads,
    keys: [...data.keys()].filter((key) => key.includes("Bad")),
  };

  let stateLoads = 0;
  const loadState = async () => (stateLoads++, "playable" as const);
  await cache.cachedAppState(APP, loadState);
  await settle();
  const state = await cache.cachedAppState(APP, loadState);
  await cache.invalidateArcadeApp({ appId: APP, slug: "star-hopper" });
  const afterInvalidate = {
    stateKey: data.has(`arcade:state:${APP}`),
    liveKey: data.has("arcade:frame:live:star-hopper"),
  };
  await cache.cachedAppState(APP, loadState);
  out.state = {
    state,
    loads: stateLoads,
    afterInvalidate,
    ttl: ttls.get(`arcade:state:${APP}`),
  };

  let globalLoads = 0;
  const loadGlobal = async () => (globalLoads++, true);
  await cache.globalKillActive(loadGlobal);
  await settle();
  const killed = await cache.globalKillActive(loadGlobal);
  await cache.invalidateArcadeGlobal();
  await cache.globalKillActive(loadGlobal);
  out.global = { killed, loads: globalLoads, ttl: ttls.get("arcade:global") };

  await cache.rememberPlay(INSTANCE, {
    profileId: "p1",
    appId: APP,
    frameId: "abcdefghijklmnopqrstuv",
    lastWriteMs: 1234,
  });
  const bare = await cache.readPlay(INSTANCE);
  await cache.rememberPlay(INSTANCE, {
    profileId: "p1",
    appId: APP,
    frameId: "abcdefghijklmnopqrstuv",
    lastWriteMs: 5678,
    scopes: ["identify"],
    pendingSeconds: 90,
  });
  const full = await cache.readPlay(INSTANCE);
  // Revoked: an empty scope list is kept as given, and so is zero.
  await cache.rememberPlay(INSTANCE, {
    profileId: "p1",
    appId: APP,
    frameId: "abcdefghijklmnopqrstuv",
    lastWriteMs: 5678,
    scopes: [],
    pendingSeconds: 0,
  });
  const emptied = await cache.readPlay(INSTANCE);
  // Malformed optional fields are left out; the required ones still count.
  data.set(
    `arcade:play:${INSTANCE}`,
    JSON.stringify({
      profile_id: "p1",
      app_id: APP,
      frame_id: "abcdefghijklmnopqrstuv",
      last_write_ms: 1,
      scopes: "identify",
      pending_seconds: "90",
    }),
  );
  const malformed = await cache.readPlay(INSTANCE);
  // The launch's role and slug come back as given; anything else is dropped.
  await cache.rememberPlay(INSTANCE, {
    profileId: "p1",
    appId: APP,
    frameId: "abcdefghijklmnopqrstuv",
    lastWriteMs: 1,
    role: "reviewer",
    slug: "star-hopper",
  });
  const roled = await cache.readPlay(INSTANCE);
  await cache.rememberPlay(INSTANCE, {
    profileId: "p1",
    appId: APP,
    frameId: "abcdefghijklmnopqrstuv",
    lastWriteMs: 1,
    role: "player",
    slug: null,
  });
  const unlisted = await cache.readPlay(INSTANCE);
  data.set(
    `arcade:play:${INSTANCE}`,
    JSON.stringify({
      profile_id: "p1",
      app_id: APP,
      frame_id: "abcdefghijklmnopqrstuv",
      last_write_ms: 1,
      role: "admin",
      slug: 7,
    }),
  );
  const badRole = await cache.readPlay(INSTANCE);
  // An ended play is forgotten, so its next beat asks the database.
  await cache.forgetPlay(INSTANCE);
  const forgotten = {
    read: await cache.readPlay(INSTANCE),
    key: data.has(`arcade:play:${INSTANCE}`),
  };
  out.play = {
    read: bare,
    full,
    emptied,
    malformed,
    roled,
    unlisted,
    badRole,
    forgotten,
    missing: await cache.readPlay("22222222-2222-4222-8222-222222222222"),
    ttl: ttls.get(`arcade:play:${INSTANCE}`),
  };

  data.set(`arcade:state:${APP}`, "maybe");
  data.set("arcade:frame:live:garbled", "{not json");
  data.set(`arcade:play:${INSTANCE}`, JSON.stringify({ profile_id: 1 }));
  let garbledLoads = 0;
  out.garbled = {
    state: await cache.cachedAppState(
      APP,
      async () => (garbledLoads++, "closed" as const),
    ),
    policy: await cache.cachedLivePolicy(
      "garbled",
      async () => (garbledLoads++, POLICY),
    ),
    play: await cache.readPlay(INSTANCE),
    loads: garbledLoads,
  };

  await cache.cachedAppState(APP, loadState);
  await settle();
  await cache.invalidateArcadeDeveloper("profile", [
    { appId: APP, slug: "star-hopper" },
    { appId: "33333333-3333-4333-8333-333333333333", slug: null },
  ]);
  out.developer = { stateKey: data.has(`arcade:state:${APP}`) };
}

// --- Every command fails ------------------------------------------------
{
  pointRedisAt(failing);
  let loads = 0;
  out.failing = {
    policy: await cache.cachedLivePolicy(
      "star-hopper",
      async () => (loads++, POLICY),
    ),
    state: await cache.cachedAppState(
      APP,
      async () => (loads++, "closed" as const),
    ),
    global: await cache.globalKillActive(async () => (loads++, false)),
    play: await cache.readPlay(INSTANCE),
    remembered: await cache
      .rememberPlay(INSTANCE, {
        profileId: "p",
        appId: APP,
        frameId: "f",
        lastWriteMs: 1,
      })
      .then(
        () => "ok",
        () => "threw",
      ),
    invalidated: await Promise.all([
      cache.invalidateArcadeApp({ appId: APP, slug: "star-hopper" }),
      cache.invalidateArcadeDeveloper("p", [{ appId: APP, slug: null }]),
      cache.invalidateArcadeGlobal(),
    ]).then(
      () => "ok",
      () => "threw",
    ),
    loads: 0,
  };
  (out.failing as { loads: number }).loads = loads;
}

// --- Redis misconfigured: the client cannot even be built -----------------
{
  globalThis.uloggdSharedRedis = undefined;
  process.env.REDIS_URL = "rediss://127.0.0.1:1";
  delete process.env.REDIS_CA_CERT;
  process.env.REDIS_CA_CERT_PATH = "Z:/uloggd/no-such-dir/ca.pem";
  let loads = 0;
  const settled = (work: Promise<unknown>) =>
    work.then(
      (value) => value ?? "ok",
      () => "threw",
    );
  out.misconfigured = {
    state: await settled(
      cache.cachedAppState(APP, async () => (loads++, "closed" as const)),
    ),
    policy: await settled(
      cache.cachedLivePolicy("star-hopper", async () => (loads++, POLICY)),
    ),
    global: await settled(cache.globalKillActive(async () => (loads++, true))),
    play: await settled(cache.readPlay(INSTANCE)),
    remembered: await settled(
      cache.rememberPlay(INSTANCE, {
        profileId: "p",
        appId: APP,
        frameId: "f",
        lastWriteMs: 1,
      }),
    ),
    forgotten: await settled(cache.forgetPlay(INSTANCE)),
    invalidated: await settled(
      cache.invalidateArcadeApp({ appId: APP, slug: "star-hopper" }),
    ),
    loads: 0,
  };
  (out.misconfigured as { loads: number }).loads = loads;
  delete process.env.REDIS_CA_CERT_PATH;
  globalThis.uloggdSharedRedis = undefined;
}

// --- The real client, Redis down ----------------------------------------
{
  const closed = net.createServer();
  await new Promise<void>((resolve) =>
    closed.listen(0, "127.0.0.1", () => resolve()),
  );
  const port = (closed.address() as net.AddressInfo).port;
  await new Promise((resolve) => closed.close(resolve));
  pointRedisAt(undefined, `redis://127.0.0.1:${port}`);
  let loads = 0;
  const started = Date.now();
  const first = await cache.cachedAppState(
    APP,
    async () => (loads++, "playable" as const),
  );
  const firstMs = Date.now() - started;
  const again = Date.now();
  const second = await cache.cachedAppState(
    APP,
    async () => (loads++, "playable" as const),
  );
  out.down = { first, second, loads, firstMs, secondMs: Date.now() - again };
  closeShared();
}

// --- No Redis configured --------------------------------------------------
{
  delete process.env.REDIS_URL;
  globalThis.uloggdSharedRedis = undefined;
  let loads = 0;
  out.unconfigured = {
    value: await cache.cachedAppState(
      APP,
      async () => (loads++, "closed" as const),
    ),
    loads,
  };
}

// --- The real client against a RESP server ------------------------------
{
  const resp = await respServer();
  pointRedisAt(undefined, resp.url);
  let loads = 0;
  await cache.cachedAppState(APP, async () => (loads++, "playable" as const));
  await new Promise((resolve) => setTimeout(resolve, 100));
  const hit = await cache.cachedAppState(
    APP,
    async () => (loads++, "closed" as const),
  );
  await cache.invalidateArcadeApp({ appId: APP, slug: "star-hopper" });
  out.resp = {
    hit,
    loads,
    stored: resp.data.has(`arcade:state:${APP}`),
    set: resp.commands.find((command) => command.startsWith("SET ")),
    del: resp.commands.find((command) => command.startsWith("DEL ")),
  };
  closeShared();
  await resp.close();
}

// --- A cooldown is measured from the failure ----------------------------
{
  let connections = 0;
  const refusing = net.createServer((socket) => {
    connections++;
    socket.destroy();
  });
  await new Promise<void>((resolve) =>
    refusing.listen(0, "127.0.0.1", () => resolve()),
  );
  let clock = 0;
  const client = redisClient.createRedisClient(
    redisClient.redisOptions({
      NODE_ENV: "test",
      REDIS_URL: `redis://127.0.0.1:${(refusing.address() as net.AddressInfo).port}`,
    }),
    { now: () => clock, cooldownMs: 1000 },
  );
  await client.get("k").catch(() => {});
  const afterFailure = connections;
  for (const step of [200, 200, 200, 200]) {
    clock += step;
    await client.get("k").catch(() => {});
  }
  const duringCooldown = connections;
  clock += 300; // 1100 ms after the failure, with calls all along
  await client.get("k").catch(() => {});
  out.cooldown = { afterFailure, duringCooldown, after: connections };
  client.close();
  await new Promise((resolve) => refusing.close(resolve));
}

console.log(JSON.stringify(out));
