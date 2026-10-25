import "server-only";
import { readFileSync } from "node:fs";
import { createClient, RESP_TYPES } from "redis";

/**
 * The shared Redis connection discipline, extracted from the catalogue's
 * client (catalog-redis-client.ts, which still owns its two-lane pipeline):
 * the connection options, deadlines on the handshake and on every reply, and
 * a small key-value client for caches that are only ever caches.
 *
 * Redis is never the source of truth here. Every caller has a database read
 * to fall back on, so the rule is to fail fast and stay out of the way: one
 * lazy connection per process, no offline queue, a deadline on each reply,
 * and a cooldown after a failure during which calls fail at once instead of
 * paying for another connection attempt.
 */

/**
 * How many commands may wait on the connection at once.
 *
 * It was 4. One connection to Redis is a pipeline: twelve commands sent
 * together come back in one round trip, which is the whole reason to keep a
 * single connection per worker. With room for only four, the fifth lookup a
 * page made either waited behind the others or failed with "The queue is
 * full", and the page then went to PostgreSQL anyway, having paid for the
 * wait first. That is the shape of a cache that makes the site slower.
 */
const QUEUE_LIMIT = 256;

/** Keep TLS verification enabled, including for the provider's own certificate. */
export function redisOptions(env: NodeJS.ProcessEnv = process.env) {
  const ca =
    env.REDIS_CA_CERT?.replace(/\\n/g, "\n") ||
    (env.REDIS_CA_CERT_PATH
      ? readFileSync(env.REDIS_CA_CERT_PATH, "utf8")
      : undefined);
  return {
    url: env.REDIS_URL,
    socket: {
      connectTimeout: 1500,
      reconnectStrategy: false as const,
      ...(env.REDIS_URL?.startsWith("rediss:")
        ? {
            tls: true as const,
            rejectUnauthorized: true,
            ...(ca ? { ca } : {}),
          }
        : {}),
    },
    disableOfflineQueue: true,
    commandsQueueMaxLength: QUEUE_LIMIT,
    commandOptions: { timeout: 800 },
  };
}

export type RedisOptions = ReturnType<typeof redisOptions>;

/** Driver timeouts stop at dispatch. This bounds the reply as well. */
export function withinDeadline<T>(
  work: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Also bound DNS and the entire handshake, not just socket opening. */
export function connectWithin(
  client: { connect(): Promise<unknown>; isOpen: boolean; destroy(): void },
  ms: number,
  message: string,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (client.isOpen) client.destroy();
      reject(new Error(message));
    }, ms);
    client
      .connect()
      .then(() => resolve(), reject)
      .finally(() => clearTimeout(timer));
  });
}

/** The commands a cache needs. Every one rejects rather than waits. */
export type RedisKeyValue = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(keys: string[]): Promise<void>;
};

/**
 * The commands a cache of bytes needs, on the same connection and under the
 * same deadlines. A share image is a JPEG: read as a string it would be
 * decoded as UTF-8 and come back damaged, and base64 would cost a third more
 * of an instance that has no room to spare.
 */
export type RedisBytes = {
  getBytes(key: string): Promise<Buffer | null>;
  setBytes(key: string, value: Buffer, ttlSeconds: number): Promise<void>;
  /**
   * `SET NX PX`: true when this call created the key, false when it was
   * already there. A lease: whoever creates it does the work, and it lapses
   * on its own if they die doing it.
   */
  setIfAbsent(key: string, value: string, ttlMs: number): Promise<boolean>;
  eval(
    script: string,
    keys: string[],
    args: (string | Buffer)[],
  ): Promise<unknown>;
};

export type SharedRedis = RedisKeyValue & RedisBytes;

const UNAVAILABLE = "Redis unavailable";
const RESPONSE_TIMEOUT = "Redis response timeout";

/**
 * A key-value client on one lazy connection. After a failed connection or
 * command it cools down for `cooldownMs`, failing at once, then tries again
 * on the next call. A cooldown is measured from the failure, not extended by
 * the calls that arrive during it, so a busy process still comes back.
 */
export function createRedisClient(
  options: RedisOptions,
  {
    now = Date.now,
    cooldownMs = 30_000,
    deadlineMs = 400,
    connectMs = 1800,
  } = {},
): SharedRedis & { close(): void } {
  let client: ReturnType<typeof createClient> | undefined;
  let connecting: Promise<void> | undefined;
  let retryAt = 0;
  // A single slow reply is a busy server, not a dead link. Three in a row is.
  let slowReplies = 0;

  function close() {
    if (client?.isOpen) client.destroy();
    client = undefined;
  }
  function failLink() {
    retryAt = now() + cooldownMs;
    slowReplies = 0;
    close();
  }

  async function ready() {
    if (now() < retryAt) throw new Error(UNAVAILABLE);
    if (!client) {
      client = createClient(options);
      client.on("error", () => {});
    }
    const current = client;
    if (!current.isReady) {
      connecting ??= connectWithin(
        current,
        connectMs,
        "Redis connection timeout",
      ).finally(() => {
        connecting = undefined;
      });
      try {
        await connecting;
      } catch {
        failLink();
        throw new Error(UNAVAILABLE);
      }
    }
    return current;
  }

  async function run<T>(
    command: (current: ReturnType<typeof createClient>) => Promise<T>,
  ): Promise<T> {
    const current = await ready();
    try {
      const value = await withinDeadline(
        command(current),
        deadlineMs,
        RESPONSE_TIMEOUT,
      );
      slowReplies = 0;
      return value;
    } catch (error) {
      if (error instanceof Error && error.message === RESPONSE_TIMEOUT) {
        // Leave the connection alone: the reply will still arrive and the
        // pipeline stays in order. Only a run of them means the link died.
        if (++slowReplies >= 3) failLink();
      } else failLink();
      // Never include the URL, credentials or a driver error.
      throw new Error(UNAVAILABLE);
    }
  }

  return {
    get: (key) => run((current) => current.get(key)),
    async set(key, value, ttlSeconds) {
      await run((current) =>
        current.set(key, value, {
          expiration: { type: "EX", value: Math.max(1, Math.ceil(ttlSeconds)) },
        }),
      );
    },
    async del(keys) {
      if (!keys.length) return;
      await run((current) => current.del(keys));
    },
    // Blob replies as Buffers for this one command; the connection's other
    // replies stay strings.
    getBytes: (key) =>
      run(
        (current) =>
          current
            .withTypeMapping({ [RESP_TYPES.BLOB_STRING]: Buffer })
            .get(key) as Promise<Buffer | null>,
      ),
    async setBytes(key, value, ttlSeconds) {
      await run((current) =>
        current.set(key, value, {
          expiration: { type: "EX", value: Math.max(1, Math.ceil(ttlSeconds)) },
        }),
      );
    },
    async setIfAbsent(key, value, ttlMs) {
      const reply = await run((current) =>
        current.set(key, value, {
          condition: "NX",
          expiration: { type: "PX", value: Math.max(1, Math.ceil(ttlMs)) },
        }),
      );
      return reply === "OK";
    },
    eval: (script, keys, args) =>
      run((current) => current.eval(script, { keys, arguments: args })),
    close,
  };
}

declare global {
  var uloggdSharedRedis: ReturnType<typeof createRedisClient> | undefined;
}

/**
 * This process's key-value client, or null when no Redis is configured, in
 * which case callers read the database directly.
 */
export function sharedRedis(): SharedRedis | null {
  if (!process.env.REDIS_URL) return null;
  return (globalThis.uloggdSharedRedis ??= createRedisClient(redisOptions()));
}
