import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

// The Node-API module as the app loads it, when it has been built
// (`npm run build` in qirvox/node; the deploy workflow builds it before the
// unit suite runs). Its full contract is qirvox/node/test, and the engine's
// behaviour is `cargo test` in qirvox/.
// A native module cannot be imported; createRequire loads it from ESM.
const loadNative = createRequire(import.meta.url);
let native: typeof import("../../../../qirvox/node/index.js") | null = null;
let reason = "";
try {
  native = loadNative("../../../../qirvox/node");
} catch (error) {
  reason = `native module not built: ${(error as Error).message.split("\n")[0]}`;
}

const doc = (id: string, name: string, prior = 0.5, aliases: string[] = []) =>
  JSON.stringify({
    id,
    kind: "game",
    fields: [{ name: "name", text: name }],
    aliases,
    rank: { prior, visibility: "normal" },
  });

test(
  "the native engine builds, searches, saves and reopens",
  { skip: native ? false : reason },
  () => {
    const builder = new native!.IndexBuilder();
    builder.pushNdjson(
      Buffer.from(
        [
          doc("mm", "Mega Man", 0.72),
          doc("mmx", "Mega Man X", 0.8),
          doc("mmx5", "Mega Man X5", 0.67, ["Rockman X5"]),
        ].join("\n"),
      ),
    );
    const engine = builder.finish();
    assert.equal(engine.search("megaman x5", { limit: 5 }).hits[0].id, "mmx5");
    const path = join(tmpdir(), `qirvox-unit-${process.pid}.qvx`);
    engine.save(path);
    const reopened = native!.Engine.open(path);
    rmSync(path);
    assert.equal(reopened.search("rockman x5").hits[0].id, "mmx5");
    reopened.close();
    assert.throws(() => reopened.search("x"), /closed/);
  },
);
