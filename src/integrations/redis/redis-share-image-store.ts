import type { ShareImageStore } from "@/server/cache/share-image-cache";
import { CARD_DESIGN } from "@/server/seo/card-design";
import type { RedisBytes } from "./redis-client";

/**
 * The share images' bytes in Redis, inside a budget of their own.
 *
 * The instance is shared with the catalogue, runs `noeviction` and refuses
 * `CONFIG SET` (docs/operations/igdb-series-performance.md): Redis evicts
 * nothing by itself, and a full instance fails every write, the IGDB gate
 * and the catalogue's leases included. A TTL alone does not bound this
 * namespace either, since crawlers can ask for a card of any of hundreds of
 * thousands of games within one. So every write runs one script that counts
 * the namespace's bytes and makes room inside its budget before it adds
 * anything, the way the catalogue's cache does for its own namespace.
 *
 * Each card is its own key, with its own expiry, so Redis frees it on time
 * by itself. Beside them, a sorted set of the cards by expiry and a hash of
 * what each was charged; the script forgets cards whose expiry has passed,
 * then drops the soonest to expire until the new one fits. Soonest first:
 * a fallback kept for a minute goes before a game's card kept for half a day,
 * which is the card that loses least by going. A charge is the bytes plus
 * the key plus 512 bytes for Redis's own bookkeeping of the three entries.
 *
 * And like the catalogue's, it refuses to add anything once Redis as a whole
 * reports 432 MiB in use (allocator RSS included), the line at which the
 * catalogue starts reclaiming: the 512 MB container keeps its headroom
 * whichever namespace grew.
 */
const putScript = `
local index, sizes = KEYS[1], KEYS[2]
local prefix, member, value = ARGV[1], ARGV[2], ARGV[3]
local now, ttl = tonumber(ARGV[4]), tonumber(ARGV[5])
local maxBytes, maxEntries = tonumber(ARGV[6]), tonumber(ARGV[7])
local maxServer, retention = tonumber(ARGV[8]), tonumber(ARGV[9])
local charge = string.len(value) + string.len(prefix) + string.len(member) + 512
if charge > maxBytes then return -1 end
-- The two bookkeeping keys live and expire together; a half left alone is
-- reset. The cards it counted still expire on their own.
if redis.call('EXISTS', index) ~= redis.call('EXISTS', sizes) then
  redis.call('DEL', index, sizes)
end
local bytes = tonumber(redis.call('HGET', sizes, '__bytes') or '0')
local function forget(name)
  local size = tonumber(redis.call('HGET', sizes, name) or '0')
  redis.call('HDEL', sizes, name)
  redis.call('ZREM', index, name)
  bytes = bytes - size
end
local function finish()
  if redis.call('ZCARD', index) == 0 then
    redis.call('DEL', index, sizes)
  else
    redis.call('HSET', sizes, '__bytes', tostring(math.max(0, bytes)))
    redis.call('PEXPIRE', index, retention)
    redis.call('PEXPIRE', sizes, retention)
  end
end
-- Expired cards are already gone from Redis; only their charge is left.
for _, name in ipairs(redis.call('ZRANGEBYSCORE', index, '-inf', now, 'LIMIT', 0, 256)) do
  forget(name)
end
if maxServer > 0 then
  local info = redis.call('INFO', 'memory')
  local used = tonumber(string.match(info, 'used_memory:(%d+)') or '0')
  local rss = tonumber(string.match(info, 'used_memory_rss:(%d+)') or '0')
  if math.max(used, rss) + charge >= maxServer then
    finish()
    return -2
  end
end
-- A card written again gives its old charge back first.
forget(member)
while bytes + charge > maxBytes or redis.call('ZCARD', index) >= maxEntries do
  local soonest = redis.call('ZRANGE', index, 0, 0)[1]
  if not soonest then
    bytes = 0
    break
  end
  redis.call('DEL', prefix .. soonest)
  forget(soonest)
end
redis.call('SET', prefix .. member, value, 'PX', ttl)
redis.call('ZADD', index, now + ttl, member)
redis.call('HSET', sizes, member, charge)
bytes = bytes + charge
finish()
return bytes
`;

/** Deletes the lease only if it is still this holder's. */
const releaseScript = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

/** What a card's member may contain: kind, locale and subject, all ASCII. */
const MEMBER = /^[A-Za-z0-9:._~-]{1,160}$/;

export function createRedisShareImageStore(
  redis: RedisBytes,
  {
    // The design's version (card-design.ts): a new design is a namespace no
    // card of the old one was written to.
    namespace = `{uloggd:og:${CARD_DESIGN}}`,
    maxBytes = 32 * 1024 * 1024,
    maxEntries = 4096,
    maxServerBytes = 432 * 1024 * 1024,
    // Past the longest card's 24 hours, so the bookkeeping outlives every
    // card it counts.
    retentionMs = 25 * 60 * 60 * 1000,
    now = Date.now,
  } = {},
): ShareImageStore {
  const index = `${namespace}:index`;
  const sizes = `${namespace}:sizes`;
  const prefix = `${namespace}:card:`;
  const lease = (member: string) => `${namespace}:lease:${member}`;
  function valid(member: string) {
    if (!MEMBER.test(member)) throw new Error("Invalid share image key");
    return member;
  }
  return {
    read: async (member) => redis.getBytes(prefix + valid(member)),
    async write(member, value, ttlMs) {
      const answer = await redis.eval(
        putScript,
        [index, sizes],
        [
          prefix,
          valid(member),
          value,
          String(now()),
          String(Math.max(1, Math.ceil(ttlMs))),
          String(maxBytes),
          String(maxEntries),
          String(maxServerBytes),
          String(retentionMs),
        ],
      );
      return typeof answer === "number" && answer >= 0;
    },
    claim: async (member, token, ttlMs) =>
      redis.setIfAbsent(lease(valid(member)), token, ttlMs),
    async release(member, token) {
      await redis.eval(releaseScript, [lease(valid(member))], [token]);
    },
  };
}
