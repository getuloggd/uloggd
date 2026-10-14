import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import {
  checkArgs,
  checkResult,
  COMMAND_NAMES,
  isGuestCloseCode,
} from "@arcade-sdk/protocol.ts";
import { SDK_VERSION, VERSION_MARKER } from "@arcade-sdk/version.ts";

/**
 * The package as npm will see it: its manifest, its version, the protocol
 * rules both ends share, and the client's size budget, which
 * `scripts/build.mjs` also enforces on every build.
 */

const root = path.join(process.cwd(), "packages/arcade-sdk");
const manifest = JSON.parse(
  await readFile(path.join(root, "package.json"), "utf8"),
);

test("the manifest: MIT, ESM only, no dependencies, four entry points with types first", () => {
  assert.equal(manifest.name, "@uloggd/arcade-sdk");
  assert.equal(manifest.license, "MIT");
  assert.equal(manifest.type, "module");
  assert.equal(manifest.sideEffects, false);
  assert.deepEqual(manifest.files, ["dist"]);
  assert.equal(manifest.dependencies, undefined, "zero runtime dependencies");
  assert.equal(manifest.private, undefined, "publishable, by the owner");
  for (const [entry, file] of [
    [".", "client"],
    ["./mock", "mock"],
    ["./host", "host"],
    ["./server", "server/index"],
  ]) {
    const conditions = manifest.exports[entry];
    assert.equal(
      Object.keys(conditions)[0],
      "types",
      `${entry}: types must come first`,
    );
    assert.equal(conditions.types, `./dist/${file}.d.ts`);
    assert.equal(conditions.import, `./dist/${file}.js`);
  }
});

test("the version the handshake sends is the package's version, read from the marker", () => {
  assert.equal(VERSION_MARKER, `@uloggd/arcade-sdk@${manifest.version}`);
  assert.equal(SDK_VERSION, manifest.version);
});

test("command arguments: known keys only, nonces of the right shape, game close codes only", () => {
  const valid: [string, unknown][] = [
    ["subscribe", { evt: "LAYOUT_UPDATE" }],
    ["unsubscribe", { evt: "CLOSING" }],
    ["authorize", { scopes: ["identify"] }],
    ["getPlayer", {}],
    ["getIdentityToken", { nonce: "A".repeat(16) }],
    ["getIdentityToken", { nonce: "a_b-c".repeat(25) }],
    ["getGame", {}],
    ["requestFullscreen", {}],
    ["exitFullscreen", {}],
    ["close", { code: 1000 }],
    ["close", { code: 4599, message: "x".repeat(200) }],
  ];
  const invalid: [string, unknown][] = [
    ["subscribe", { evt: "READY" }],
    ["subscribe", { evt: "LAYOUT_UPDATE", extra: 1 }],
    ["authorize", { scopes: [] }],
    ["authorize", { scopes: ["identify", "identify"] }],
    ["authorize", { scopes: ["profile"] }],
    ["getPlayer", { id: 1 }],
    ["getIdentityToken", { nonce: "A".repeat(15) }],
    ["getIdentityToken", { nonce: "A".repeat(129) }],
    ["getIdentityToken", { nonce: "has space in it here" }],
    ["close", { code: 4000 }],
    ["close", { code: 4600 }],
    ["close", { code: 4500.5 }],
    ["close", { code: 1000, message: "x".repeat(201) }],
    ["getGame", null],
    ["getGame", []],
    ["openWindow", {}],
  ];
  for (const [cmd, args] of valid)
    assert.equal(checkArgs(cmd, args), null, `${cmd} ${JSON.stringify(args)}`);
  for (const [cmd, args] of invalid)
    assert.notEqual(
      checkArgs(cmd, args),
      null,
      `${cmd} ${JSON.stringify(args)}`,
    );
  assert.equal(isGuestCloseCode(1000), true);
  assert.equal(isGuestCloseCode(4010), false);
  assert.equal(
    checkResult("getGame", { appId: "a", slug: null, name: "n" }),
    true,
  );
  assert.equal(checkResult("getGame", { appId: "a", name: "n" }), false);
  assert.deepEqual([...COMMAND_NAMES].sort(), [
    "authorize",
    "close",
    "exitFullscreen",
    "getGame",
    "getIdentityToken",
    "getPlayer",
    "requestFullscreen",
    "subscribe",
    "unsubscribe",
  ]);
});

test("the client a game ships fits in 6 KB minified and gzipped, and keeps its version marker", async () => {
  const result = await build({
    entryPoints: [path.join(root, "src/client.ts")],
    absWorkingDir: root,
    bundle: true,
    format: "esm",
    target: "es2020",
    platform: "browser",
    minify: true,
    write: false,
    logLevel: "silent",
  });
  const size = gzipSync(result.outputFiles[0].contents, { level: 9 }).length;
  assert.ok(size <= 6 * 1024, `${size} bytes`);
  // uloggd's URL check reads the SDK version of a game from this string.
  assert.ok(
    result.outputFiles[0].text.includes(
      `@uloggd/arcade-sdk@${manifest.version}`,
    ),
    "the minified client lost @uloggd/arcade-sdk@<version>",
  );
});
