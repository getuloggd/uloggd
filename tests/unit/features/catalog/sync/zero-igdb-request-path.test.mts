import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * No page, route or server reader talks to IGDB. Only the catalogue jobs
 * (src/features/catalog/sync, run by the worker and the CLI) may import the
 * IGDB transport; everything a visitor triggers reads PostgreSQL and Redis.
 */
async function files(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return files(path);
        return /\.(ts|tsx|js|mjs)$/.test(entry.name) ? [path] : [];
      }),
    )
  ).flat();
}

const reachesIgdb =
  /igdb\/transport|\/igdb-documents|shared-request-gate|api\.igdb\.com|from "\.\/transport"/;

test("only catalogue jobs import the IGDB transport", async () => {
  const offenders: string[] = [];
  for (const file of await files("src")) {
    const path = file.replaceAll("\\", "/");
    if (path.startsWith("src/features/catalog/sync/")) continue;
    if (path === "src/integrations/igdb/transport.ts") continue;
    if (reachesIgdb.test(await readFile(file, "utf8"))) offenders.push(path);
  }
  assert.deepEqual(offenders, []);
});

test("request-path catalogue modules do not import the jobs that fetch", async () => {
  const offenders: string[] = [];
  for (const file of [
    ...(await files("src/app")),
    ...(await files("src/integrations/igdb")),
    ...(await files("src/features/catalog/server")),
  ]) {
    const text = await readFile(file, "utf8");
    if (/catalog\/sync\/(igdb-documents|reconcile|keyset-sync)/.test(text))
      offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});
