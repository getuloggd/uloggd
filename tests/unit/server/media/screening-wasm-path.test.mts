import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { wasmBackendDirectory } from "@/server/media/server-image-screening.ts";

/**
 * Where the screening model's wasm binaries are looked for (2026-10-23): the
 * replicas came back from a restart with the dependencies at the app's root
 * and none in the standalone tree, and a path joined to the server's own
 * directory pointed at nothing, so every image upload was refused.
 */

test("the wasm binaries are found beside the package Node resolves", () => {
  const directory = wasmBackendDirectory();
  assert.ok(existsSync(path.join(directory, "tfjs-backend-wasm-simd.wasm")));
  assert.ok(directory.endsWith(path.sep));
});

test("from a directory with no node_modules of its own, as on the replicas", () => {
  // `src/server` has no node_modules: the package is found up the tree, as
  // the standalone server finds the app root's.
  const nested = path.join(process.cwd(), "src", "server");
  assert.equal(existsSync(path.join(nested, "node_modules")), false);
  const directory = wasmBackendDirectory(nested);
  assert.equal(directory, wasmBackendDirectory());
  assert.ok(existsSync(path.join(directory, "tfjs-backend-wasm-simd.wasm")));
});
