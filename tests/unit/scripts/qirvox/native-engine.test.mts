import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

// The Node-API adapter's contract, when the native module has been built
// (`npm run qirvox:build`; CI does not build Rust yet). The engine's own
// behaviour is tested by `cargo test` in qirvox/.
// A native module cannot be imported; createRequire loads it from ESM.
const loadNative = createRequire(import.meta.url);
let native: typeof import("../../../../qirvox/node/index.js") | null = null;
let reason = "";
try {
  native = loadNative("../../../../qirvox/node");
} catch (error) {
  reason = `native module not built: ${(error as Error).message.split("\n")[0]}`;
}

const doc = (
  id: string,
  name: string,
  prior = 0.5,
  aliases: string[] = [],
) => ({
  id,
  kind: "game",
  fields: [{ name: "name", text: name }],
  aliases,
  rank: { prior, visibility: "normal" as const },
});

test(
  "the native engine indexes, searches, updates and saves",
  { skip: native ? false : reason },
  async () => {
    const path = join(tmpdir(), `qirvox-node-${process.pid}.qvx`);
    // Built through upserts on an engine opened from a tiny snapshot.
    const empty = join(tmpdir(), `qirvox-node-empty-${process.pid}.ndjson`);
    writeFileSync(empty, JSON.stringify(doc("mm", "Mega Man", 0.72)) + "\n");
    const engine = native!.Engine.fromDocumentsFile(empty);
    rmSync(empty);
    engine.upsert([
      doc("mmx", "Mega Man X", 0.8),
      doc("mmx5", "Mega Man X5", 0.67, ["Rockman X5"]),
    ]);
    assert.equal(engine.stats().documents, 3);

    const result = engine.search("megaman x5", { limit: 5 });
    assert.equal(result.hits[0].id, "mmx5");
    assert.ok(result.hits[0].score > 0 && result.hits[0].score <= 1);
    assert.deepEqual(
      (await engine.searchAsync("megaman x5", { limit: 5 })).hits.map(
        (h) => h.id,
      ),
      result.hits.map((h) => h.id),
    );
    assert.ok(engine.search("rockman x5", { explain: true }).hits[0].explain);

    assert.equal(engine.remove(["mmx", "nothing"]), 1);
    assert.ok(engine.save(path) > 0);
    const reopened = native!.Engine.open(path);
    rmSync(path);
    assert.equal(reopened.stats().documents, 2);
    assert.equal(reopened.search("mega man x5").hits[0].id, "mmx5");
    assert.throws(() =>
      engine.upsert([{ id: "", kind: "game", fields: [] } as never]),
    );
  },
);
