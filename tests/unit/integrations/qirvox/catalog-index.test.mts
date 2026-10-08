import assert from "node:assert/strict";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { CatalogIndex } from "@/integrations/qirvox/catalog-index";
import type {
  CatalogSource,
  ChangeCursor,
  SourceRow,
} from "@/integrations/qirvox/catalog-source";
import type { QirvoxNative } from "@/integrations/qirvox/native";

// The index's life with the real native module (built by `npm run build` in
// qirvox/node) over an in-memory catalogue.
const loadNative = createRequire(import.meta.url);
let native: QirvoxNative | null = null;
let reason = "";
try {
  native = loadNative("../../../../qirvox/node") as QirvoxNative;
} catch (error) {
  reason = `native module not built: ${(error as Error).message.split("\n")[0]}`;
}
const skip = native ? false : reason;

/** A catalogue in memory, with a clock that moves on every write. */
class MemorySource implements CatalogSource {
  rows = new Map<string, SourceRow>();
  private tick = Date.parse("2026-10-07T00:00:00Z");
  reads = 0;
  write(row: Partial<SourceRow> & { id: string; name: string }) {
    this.tick += 1000;
    this.rows.set(row.id, {
      aliases: [],
      tier: 3,
      relevance: 50,
      cover_image_id: "c",
      deleted: false,
      popularity: 0,
      ...this.rows.get(row.id),
      ...row,
      updated_at: new Date(this.tick).toISOString(),
    });
  }
  async games(after: string, limit: number) {
    this.reads++;
    return [...this.rows.values()]
      .filter((r) => Number(r.id) > Number(after))
      .sort((a, b) => Number(a.id) - Number(b.id))
      .slice(0, limit);
  }
  async changed(cursor: ChangeCursor, limit: number) {
    return [...this.rows.values()]
      .filter(
        (r) =>
          r.updated_at > cursor.at ||
          (r.updated_at === cursor.at && Number(r.id) > Number(cursor.id)),
      )
      .sort(
        (a, b) =>
          a.updated_at.localeCompare(b.updated_at) ||
          Number(a.id) - Number(b.id),
      )
      .slice(0, limit);
  }
  async repopularised(since: string) {
    return { rows: [], latest: since };
  }
  async clock(margin: number) {
    return new Date(this.tick - margin * 1000).toISOString();
  }
}

function catalogue() {
  const source = new MemorySource();
  source.write({ id: "1741", name: "Mega Man X", relevance: 80 });
  source.write({
    id: "1745",
    name: "Mega Man X5",
    relevance: 67,
    aliases: ["Rockman X5"],
  });
  source.write({ id: "1942", name: "The Witcher 3: Wild Hunt", relevance: 99 });
  return source;
}

const quiet = () => {};
const top = (index: CatalogIndex, query: string) =>
  index.ready()?.search(query, { limit: 5 }).hits[0]?.id;

async function whenReady(index: CatalogIndex) {
  index.start();
  for (let i = 0; i < 200 && !index.ready(); i++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(index.ready(), JSON.stringify(index.status()));
}

const directories: string[] = [];
const fresh = () => {
  const directory = mkdtempSync(join(tmpdir(), "qirvox-index-"));
  directories.push(directory);
  return directory;
};
test.after(() =>
  directories.forEach((d) => rmSync(d, { recursive: true, force: true })),
);

test(
  "builds from the catalogue, then a second process opens its snapshot",
  { skip },
  async () => {
    const source = catalogue();
    const directory = fresh();
    const first = new CatalogIndex({
      native: async () => native!,
      source,
      directory,
      log: quiet,
    });
    assert.equal(
      first.ready(),
      null,
      "never ready on the first call: it loads in the background",
    );
    await whenReady(first);
    assert.equal(first.status().origin, "build");
    assert.equal(top(first, "megaman x5"), "1745");

    const reads = source.reads;
    const second = new CatalogIndex({
      native: async () => native!,
      source,
      directory,
      log: quiet,
    });
    await whenReady(second);
    assert.equal(second.status().origin, "snapshot");
    assert.equal(
      source.reads,
      reads,
      "the snapshot spared a second read of the catalogue",
    );
    assert.equal(top(second, "rockman x5"), "1745");
    first.close();
    second.close();
  },
);

test("follows the catalogue: new, renamed, removed", { skip }, async () => {
  const source = catalogue();
  const index = new CatalogIndex({
    native: async () => native!,
    source,
    directory: fresh(),
    log: quiet,
  });
  await whenReady(index);
  source.write({ id: "999", name: "Hollow Knight" });
  source.write({ id: "1745", name: "Mega Man X5 Legacy" });
  source.write({ id: "1942", name: "The Witcher 3: Wild Hunt", deleted: true });
  source.write({
    id: "1741",
    name: "Mega Man X",
    cover_image_id: null,
    tier: 3,
  });
  await index.sync();
  assert.equal(top(index, "hollow knight"), "999");
  assert.equal(top(index, "x5 legacy"), "1745");
  assert.equal(top(index, "witcher 3"), undefined, "removed from search");
  // No cover: only an exact name finds it now (visibility from the adapter).
  assert.equal(top(index, "mega man x"), "1741");
  assert.notEqual(
    index
      .ready()!
      .search("mega man", { limit: 5 })
      .hits.map((h) => h.id)
      .includes("1741"),
    true,
  );
  assert.ok(index.status().syncedAt);
  index.close();
});

test("a corrupt snapshot is rebuilt from the catalogue", { skip }, async () => {
  const source = catalogue();
  const directory = fresh();
  const first = new CatalogIndex({
    native: async () => native!,
    source,
    directory,
    log: quiet,
  });
  await whenReady(first);
  first.close();
  writeFileSync(join(directory, "games.qvx"), "not a snapshot");
  const second = new CatalogIndex({
    native: async () => native!,
    source,
    directory,
    log: quiet,
  });
  await whenReady(second);
  assert.equal(second.status().origin, "build");
  assert.equal(top(second, "megaman x5"), "1745");
  second.close();
});

test("a stale lock left by a dead worker is taken over", { skip }, async () => {
  const directory = fresh();
  const lock = join(directory, "build.lock");
  writeFileSync(lock, "12345 long ago\n");
  const old = new Date(Date.now() - 60 * 60_000);
  utimesSync(lock, old, old);
  const index = new CatalogIndex({
    native: async () => native!,
    source: catalogue(),
    directory,
    log: quiet,
  });
  await whenReady(index);
  assert.equal(top(index, "witcher 3"), "1942");
  index.close();
});

test("without the native module the index fails with a reason, and retries later", async () => {
  let attempts = 0;
  let now = 0;
  const index = new CatalogIndex({
    native: async () => {
      attempts++;
      throw new Error("Cannot find module qirvox.linux-x64-gnu.node");
    },
    source: catalogue(),
    directory: fresh(),
    log: quiet,
    now: () => now,
    retryAfterMs: 1000,
  });
  assert.equal(index.ready(), null);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(index.status().state, "failed");
  assert.match(index.unavailableReason(), /^failed: Cannot find module/);
  index.ready();
  assert.equal(attempts, 1, "no retry before the pause");
  now = 2000;
  index.ready();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(attempts, 2);
});
