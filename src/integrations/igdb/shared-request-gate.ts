import "server-only";
import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import { catalogRedisOptions } from "@/integrations/redis/catalog-redis-client";

const keys = ["{uloggd:igdb:v1}:requests", "{uloggd:igdb:v1}:open-requests"];
const acquire = `
local time=redis.call('TIME')
local now=tonumber(time[1])*1000+math.floor(tonumber(time[2])/1000)
redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now-1100)
redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now)
if redis.call('ZCARD',KEYS[1])>=4 or redis.call('ZCARD',KEYS[2])>=8 then return 0 end
redis.call('ZADD',KEYS[1],now,ARGV[1])
redis.call('ZADD',KEYS[2],now+20000,ARGV[1])
redis.call('PEXPIRE',KEYS[1],2200)
redis.call('PEXPIRE',KEYS[2],25000)
return 1`;
let client: ReturnType<typeof createClient> | undefined;
let connecting: Promise<void> | undefined;
let retryAt = 0;
let queued = 0;

/** Shared by web workers, deployments and catalog jobs using this IGDB identity. */
export async function acquireSharedIgdbRequest(): Promise<() => void> {
  if (!process.env.REDIS_URL || Date.now() < retryAt) return () => {};
  if (queued >= 32) throw new Error("IGDB shared request queue full");
  queued++;
  const token = randomUUID();
  const started = Date.now();
  try {
    const options = catalogRedisOptions();
    if (!client) {
      client = createClient({
        ...options,
        socket: { ...options.socket, connectTimeout: 2500 },
        commandsQueueMaxLength: 64,
      });
      client.on("error", () => {});
    }
    const current = client;
    if (!current.isReady) {
      connecting ??= current
        .connect()
        .then(() => {})
        .finally(() => {
          connecting = undefined;
        });
      await connecting;
    }
    while (Date.now() - started < 8000) {
      if (Number(await current.eval(acquire, { keys, arguments: [token] })))
        return () => {
          void current.zRem(keys[1], token).catch(() => {});
        };
      await new Promise((resolve) =>
        setTimeout(resolve, 90 + Math.random() * 60),
      );
    }
    throw new Error("IGDB shared request timeout");
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "IGDB shared request timeout"
    )
      throw error;
    retryAt = Date.now() + 30000;
    if (client?.isOpen) client.destroy();
    client = undefined;
    // Existing cluster/process gate remains enforced during a Redis outage.
    return () => {};
  } finally {
    queued--;
  }
}

export function closeSharedIgdbGate() {
  if (client?.isOpen) client.destroy();
  client = undefined;
}
