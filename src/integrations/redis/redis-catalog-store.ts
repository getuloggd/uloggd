import { randomUUID } from "node:crypto";
import type {
  CatalogClaim,
  CatalogEntry,
  CatalogStore,
} from "@/server/cache/public-catalog-cache";
import {
  createRedisCatalogCache,
  type CatalogRedis,
} from "./redis-catalog-cache";

const claimScript = `
local now, ttl = tonumber(ARGV[1]), tonumber(ARGV[2])
for _, key in ipairs(redis.call('ZRANGEBYSCORE', KEYS[3], '-inf', now, 'LIMIT', 0, 256)) do
  redis.call('HDEL', KEYS[2], key)
  redis.call('ZREM', KEYS[3], key)
end
local result = {}
for i = 3, #ARGV, 2 do
  local key, token = ARGV[i], ARGV[i + 1]
  local saved = redis.call('HGET', KEYS[1], key)
  local state = redis.call('HGET', KEYS[2], key)
  local validData, data = pcall(cjson.decode, saved or 'null')
  local validClaim, claim = pcall(cjson.decode, state or 'null')
  local fresh = validData and type(data) == 'table' and now - tonumber(data.fetchedAt or 0) < ttl
  local busy = validClaim and type(claim) == 'table' and tonumber(claim.untilAt or 0) > now
  if not fresh and not busy and redis.call('HLEN', KEYS[2]) < 10000 then
    local expires = now + 120000
    redis.call('HSET', KEYS[2], key, cjson.encode({ token=token, untilAt=expires }))
    redis.call('ZADD', KEYS[3], expires, key)
    table.insert(result, key)
    table.insert(result, token)
  end
end
redis.call('PEXPIRE', KEYS[2], 180000)
redis.call('PEXPIRE', KEYS[3], 180000)
return result
`;
const failScript = `
local now, code = tonumber(ARGV[1]), ARGV[2]
for i = 3, #ARGV, 2 do
  local key, token = ARGV[i], ARGV[i + 1]
  local state = redis.call('HGET', KEYS[1], key)
  local ok, claim = pcall(cjson.decode, state or 'null')
  if ok and type(claim) == 'table' and claim.token == token then
    local expires = now + 30000
    redis.call('HSET', KEYS[1], key, cjson.encode({ token=token, untilAt=expires, error=code }))
    redis.call('ZADD', KEYS[2], expires, key)
  end
end
redis.call('PEXPIRE', KEYS[1], 180000)
redis.call('PEXPIRE', KEYS[2], 180000)
return 1
`;

type Lease = { token: string; untilAt: number; error?: string };
type StoreOptions = {
  namespace?: string;
  now?: () => number;
  onError?: (error: unknown) => void;
  cacheOptions?: Parameters<typeof createRedisCatalogCache>[1];
  defer?: (task: () => Promise<void>) => void;
};

/** Redis holds answers and refresh coordination. During an outage only bounded local state remains. */
export function createRedisCatalogStore(
  redis: CatalogRedis,
  {
    namespace = "{uloggd:igdb:v1}",
    now = Date.now,
    onError = () => {},
    cacheOptions,
    defer,
  }: StoreOptions = {},
): CatalogStore {
  const cache = createRedisCatalogCache(redis, {
    ...cacheOptions,
    namespace,
    now,
  });
  const dataKey = namespace + ":data",
    leaseKey = namespace + ":leases",
    expiryKey = namespace + ":lease-expiry";
  const fallback = new Map<string, Lease>();
  let pendingWrites = 0;
  let pendingBytes = 0;
  function valid(keys: string[]) {
    if (keys.some((key) => !key || key.length > 200 || key.startsWith("__")))
      throw new Error("Invalid catalogue cache key");
  }
  function remember(key: string, lease: Lease) {
    for (const [savedKey, state] of fallback)
      if (state.untilAt <= now()) fallback.delete(savedKey);
    if (fallback.size >= 256 && !fallback.has(key)) return false;
    fallback.set(key, lease);
    return true;
  }
  return {
    async read(keys, ttl = 0) {
      valid(keys);
      let answers = new Map<string, CatalogEntry>();
      try {
        answers = await cache.read(keys);
        const stale = keys.filter(
          (key) =>
            !answers.has(key) || now() - answers.get(key)!.fetchedAt >= ttl,
        );
        // Fresh lookups stay one plain HMGET. Only cold/stale answers need lease state.
        for (let start = 0; start < stale.length; start += 64) {
          const batch = stale.slice(start, start + 64);
          const states = await redis.hmGet(leaseKey, batch);
          for (let index = 0; index < batch.length; index++) {
            if (!states[index]) continue;
            const lease: Lease = JSON.parse(states[index]!);
            if (lease.untilAt > now())
              answers.set(batch[index], {
                value: null,
                fetchedAt: 0,
                ...answers.get(batch[index]),
                retryAt: lease.untilAt,
                error: lease.error ?? null,
              });
          }
        }
      } catch (error) {
        onError(error);
      }
      for (const key of keys) {
        const lease = fallback.get(key);
        if (lease?.error && lease.untilAt > now())
          answers.set(key, {
            value: null,
            fetchedAt: 0,
            ...answers.get(key),
            retryAt: lease.untilAt,
            error: lease.error,
          });
      }
      return answers;
    },
    async claim(keys, ttl) {
      valid(keys);
      const claims: CatalogClaim[] = [];
      try {
        for (let start = 0; start < keys.length; start += 64) {
          const batch = keys.slice(start, start + 64);
          const result = await redis.eval(claimScript, {
            keys: [dataKey, leaseKey, expiryKey],
            arguments: [
              String(now()),
              String(ttl),
              ...batch.flatMap((key) => [key, randomUUID()]),
            ],
          });
          if (!Array.isArray(result) || result.length % 2)
            throw new Error("Invalid Redis lease response");
          for (let index = 0; index < result.length; index += 2)
            claims.push({
              key: String(result[index]),
              token: String(result[index + 1]),
            });
        }
        return claims;
      } catch (error) {
        onError(error);
        for (const key of keys) {
          if (
            claims.some((claim) => claim.key === key) ||
            (fallback.get(key)?.untilAt ?? 0) > now()
          )
            continue;
          const token = "local:" + randomUUID();
          if (remember(key, { token, untilAt: now() + 120_000 }))
            claims.push({ key, token });
        }
        return claims;
      }
    },
    async write(claims, values) {
      if (claims.some(({ key }) => !Array.isArray(values.get(key))))
        throw new Error("Incomplete catalogue batch");
      const remote = claims.filter(({ token }) => !token.startsWith("local:"));
      const fetchedAt = now();
      const entries = new Map(
        remote.map(({ key }) => [
          key,
          { value: values.get(key)!, fetchedAt, retryAt: 0, error: null },
        ]),
      );
      let retainedBytes = 0;
      for (const entry of entries.values()) {
        retainedBytes += Buffer.byteLength(JSON.stringify(entry.value));
        if (retainedBytes > 16 * 1024 * 1024) break;
      }
      const publish = async () => {
        try {
          if (remote.length)
            await cache.put(
              entries,
              new Map(remote.map(({ key, token }) => [key, token])),
            );
        } catch (error) {
          onError(error);
        } // Keep a complete upstream answer if persistence is unavailable.
      };
      if (
        remote.length &&
        defer &&
        pendingWrites < 4 &&
        pendingBytes + retainedBytes <= 16 * 1024 * 1024
      ) {
        pendingWrites++;
        pendingBytes += retainedBytes;
        try {
          defer(async () => {
            try {
              await publish();
            } finally {
              pendingWrites--;
              pendingBytes -= retainedBytes;
            }
          });
        } catch {
          pendingWrites--;
          pendingBytes -= retainedBytes;
          await publish();
        }
      } else await publish();
      for (const { key, token } of claims)
        if (fallback.get(key)?.token === token) fallback.delete(key);
    },
    async fail(claims, error) {
      const code = /rate.limit|\b429\b/i.test(
        error instanceof Error ? error.message : String(error),
      )
        ? "rate_limited"
        : "unavailable";
      const remote = claims.filter(({ token }) => !token.startsWith("local:"));
      let unavailable = false;
      try {
        if (remote.length)
          await redis.eval(failScript, {
            keys: [leaseKey, expiryKey],
            arguments: [
              String(now()),
              code,
              ...remote.flatMap(({ key, token }) => [key, token]),
            ],
          });
      } catch (failure) {
        unavailable = true;
        onError(failure);
      }
      for (const { key, token } of claims)
        if (token.startsWith("local:") || unavailable)
          remember(key, { token, untilAt: now() + 30_000, error: code });
    },
  };
}
