import nextEnv from "@next/env";
import { createClient } from "redis";
import { mkdir, writeFile } from "node:fs/promises";
nextEnv.loadEnvConfig(process.cwd(), true);
const url = process.env.REDIS_URL;
if (!url) throw Error("REDIS_URL is required");
const client = createClient({
  url,
  socket: {
    connectTimeout: 5000,
    reconnectStrategy: false,
    ...(url.startsWith("rediss:")
      ? {
          tls: true as const,
          rejectUnauthorized: true,
          ca: process.env.REDIS_CA_CERT?.replace(/\\n/g, "\n"),
        }
      : {}),
  },
  commandOptions: { timeout: 5000 },
});
client.on("error", () => {});
try {
  await client.connect();
  const configuration = async () => {
    try {
      return await client.configGet(["maxmemory", "maxmemory-policy"]);
    } catch {
      return null;
    }
  };
  const before = await configuration();
  const cap = 432 * 1024 * 1024;
  const current = Number(before?.maxmemory ?? 0);
  const target = current > 0 ? Math.min(current, cap) : cap;
  let status = "dry_run";
  if (process.argv.includes("--apply")) {
    try {
      await client.configSet({
        maxmemory: String(target),
        "maxmemory-policy": "noeviction",
      });
      status = "configured";
    } catch {
      status = "provider_denied_config";
    }
  }
  const after = await configuration();
  const memory = await client.info("memory");
  const summary = {
    status,
    before,
    after,
    usedBytes: Number(/used_memory:(\d+)/.exec(memory)?.[1] ?? 0),
    rssBytes: Number(/used_memory_rss:(\d+)/.exec(memory)?.[1] ?? 0),
    catalogEntries: await client.zCard("{uloggd:igdb:v1}:lru"),
    chargedBytes: Number(
      (await client.hGet("{uloggd:igdb:v1}:data", "__bytes")) ?? 0,
    ),
    headroomBytes: 512 * 1024 * 1024 - target,
  };
  await mkdir(".migration-artifacts", { recursive: true });
  await writeFile(
    ".migration-artifacts/redis-budget.json",
    JSON.stringify(summary, null, 2),
  );
  console.log(JSON.stringify(summary, null, 2));
} finally {
  if (client.isOpen) await client.quit();
}
