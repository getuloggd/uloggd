// The native module's contract, on whatever platform runs this (CI runs it
// on Linux x64 and Windows x64). Plain Node, no build step: `npm test` after
// `npm run build` in qirvox/node.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const load = createRequire(import.meta.url);
const { Engine, IndexBuilder } = load("../index.js");

const game = (id, name, prior, aliases = [], visibility = "normal") => ({
  id,
  kind: "game",
  fields: [{ name: "name", text: name }],
  aliases,
  rank: { prior, visibility },
});
const catalogue = [
  game("mmx", "Mega Man X", 0.8, ["Rockman X"]),
  game("mmx4", "Mega Man X4", 0.75),
  game("mmx5", "Mega Man X5", 0.67, ["Rockman X5"]),
  game("mm5", "Mega Man 5", 0.67),
  game("w3", "The Witcher 3: Wild Hunt", 1, ["Witcher III"]),
  game("gta5", "Grand Theft Auto V", 1, ["GTA V", "GTA 5"]),
  game("ff7", "Final Fantasy VII", 0.9, ["FF7"]),
  game("hidden", "Obscure Prototype", 0, [], "exact_only"),
];
const ndjson = (docs) =>
  Buffer.from(docs.map((d) => JSON.stringify(d)).join("\n") + "\n");
const temp = (name) =>
  join(tmpdir(), `qirvox-native-${process.pid}-${name}.qvx`);

function build(docs = catalogue) {
  const builder = new IndexBuilder();
  // Two chunks, as the indexer streams them.
  builder.pushNdjson(ndjson(docs.slice(0, 3)));
  assert.equal(builder.pushNdjson(ndjson(docs.slice(3))), docs.length);
  return builder.finish();
}

test("builds, searches and ranks", () => {
  const engine = build();
  assert.equal(engine.stats().documents, catalogue.length);
  for (const query of [
    "megaman x5",
    "mega man x5",
    "mega man x 5",
    "megamn x5",
    "rockman x5",
  ])
    assert.equal(engine.search(query, { limit: 12 }).hits[0].id, "mmx5", query);
  assert.equal(engine.search("witcher 3").hits[0].id, "w3");
  assert.equal(engine.search("gta v").hits[0].id, "gta5");
  assert.equal(engine.search("final fantasy 7").hits[0].id, "ff7");
  const hit = engine.search("ff7", { explain: true }).hits[0];
  assert.ok(hit.score > 0 && hit.score <= 1);
  assert.ok(JSON.parse(hit.explain).class);
  assert.deepEqual(
    engine.search("prototype").hits,
    [],
    "exact-only stays out of partial matches",
  );
  assert.equal(engine.search("obscure prototype").hits[0].id, "hidden");
  assert.deepEqual(engine.search("").hits, []);
});

test("serves concurrent searches on the thread pool", async () => {
  const engine = build();
  const queries = Array.from(
    { length: 200 },
    (_, i) => ["megaman x5", "gta v", "witcher 3", "ff7"][i % 4],
  );
  const results = await Promise.all(
    queries.map((q) => engine.searchAsync(q, { limit: 5 })),
  );
  for (const [i, result] of results.entries())
    assert.equal(
      result.hits[0].id,
      engine.search(queries[i], { limit: 5 }).hits[0].id,
    );
});

test("updates are visible at once", () => {
  const engine = build();
  engine.upsert([game("hk", "Hollow Knight", 0.9)]);
  assert.equal(engine.search("hollow knight").hits[0].id, "hk");
  engine.upsert([game("hk", "Hollow Knight Silksong", 0.9)]);
  assert.equal(engine.search("silksong").hits[0].id, "hk");
  assert.equal(engine.remove(["hk", "nothing"]), 1);
  assert.deepEqual(engine.search("silksong").hits, []);
});

test("saves, opens, reloads and closes", () => {
  const engine = build();
  const path = temp("save");
  assert.ok(engine.save(path) > 0);
  const reopened = Engine.open(path);
  assert.deepEqual(
    reopened.search("megaman x5").hits.map((h) => h.id),
    engine.search("megaman x5").hits.map((h) => h.id),
  );
  const small = build([game("only", "Only Game", 0.5)]);
  const other = temp("other");
  small.save(other);
  reopened.reload(other);
  assert.equal(reopened.stats().documents, 1);
  reopened.close();
  assert.throws(() => reopened.search("only"), /closed/);
  rmSync(path);
  rmSync(other);
});

test("errors are exceptions, never crashes", () => {
  const engine = build();
  assert.throws(() => Engine.open(temp("missing")), /qirvox: snapshot/);
  const corrupt = temp("corrupt");
  writeFileSync(corrupt, "not a snapshot");
  assert.throws(() => Engine.open(corrupt), /qirvox: snapshot/);
  assert.throws(() => engine.reload(corrupt), /qirvox: snapshot/);
  assert.equal(
    engine.stats().documents,
    catalogue.length,
    "a failed reload keeps the index",
  );
  rmSync(corrupt);
  assert.throws(
    () => engine.upsert([{ ...game("x", "X", 0.5), id: "" }]),
    /qirvox:/,
  );
  assert.throws(() => engine.upsert([game("x", "X", 2)]), /qirvox:/);
  assert.throws(
    () =>
      engine.upsert([
        { ...game("x", "X", 0.5), rank: { prior: 0.5, visibility: "public" } },
      ]),
    /visibility/,
  );
  const builder = new IndexBuilder();
  assert.throws(
    () => builder.pushNdjson(Buffer.from("{not json}\n")),
    /qirvox:/,
  );
  builder.finish();
  assert.throws(() => builder.finish(), /finished/);
});

test("opens and finishes off the event loop", async () => {
  const builder = new IndexBuilder();
  builder.pushNdjson(ndjson(catalogue));
  const engine = await builder.finishAsync();
  assert.equal(engine.search("megaman x5").hits[0].id, "mmx5");
  const path = temp("async");
  engine.save(path);
  const opened = await Engine.openAsync(path);
  assert.equal(opened.search("gta v").hits[0].id, "gta5");
  await assert.rejects(Engine.openAsync(temp("absent")), /qirvox: snapshot/);
  rmSync(path);
});
