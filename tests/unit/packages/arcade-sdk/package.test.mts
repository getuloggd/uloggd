import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import {
  CLIENT_BUDGET_BYTES,
  IIFE_FILE,
  minifiedClientOptions,
} from "../../../../packages/arcade-sdk/scripts/build-steps.mjs";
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
 * `scripts/build.mjs` also enforces on every build. What the build writes is
 * checked in dist.test.mts.
 */

const root = path.join(process.cwd(), "packages/arcade-sdk");
const manifest = JSON.parse(
  await readFile(path.join(root, "package.json"), "utf8"),
);

const ENTRIES = [
  [".", "client"],
  ["./mock", "mock"],
  ["./host", "host"],
  ["./server", "server/index"],
] as const;

test("the manifest: MIT, no dependencies, four entry points for ES modules and CommonJS, types first", () => {
  assert.equal(manifest.name, "@uloggd/arcade-sdk");
  assert.equal(manifest.license, "MIT");
  assert.equal(manifest.type, "module");
  assert.equal(manifest.sideEffects, false);
  assert.deepEqual(manifest.files, ["dist", "CHANGELOG.md"]);
  assert.equal(manifest.dependencies, undefined, "zero runtime dependencies");
  assert.equal(manifest.private, undefined, "publishable, by the owner");
  assert.deepEqual(manifest.engines, { node: ">=20.19" });
  assert.equal(
    manifest.homepage,
    "https://uloggd.com/en/developers/docs/arcade",
  );
  assert.deepEqual(manifest.bugs, {
    url: "https://uloggd.com/en/developers/docs/arcade",
  });
  // For resolvers that predate `exports` (TypeScript's node10, old Jest and
  // bundlers): CommonJS and its declarations.
  assert.equal(manifest.main, "./dist/client.cjs");
  assert.equal(manifest.types, "./dist/client.d.cts");
  assert.deepEqual(manifest.typesVersions, {
    "*": {
      mock: ["./dist/mock.d.cts"],
      host: ["./dist/host.d.cts"],
      server: ["./dist/server/index.d.cts"],
    },
  });
  assert.deepEqual(Object.keys(manifest.exports), [
    ...ENTRIES.map(([entry]) => entry),
    "./package.json",
  ]);
  for (const [entry, file] of ENTRIES) {
    const conditions = manifest.exports[entry];
    // module-sync first: Node 20.19+ (22.12+ on the 22 line) then loads the
    // ES modules for import and require alike, so a project mixing both gets
    // one instance.
    assert.deepEqual(
      Object.keys(conditions),
      ["module-sync", "import", "require", "default"],
      `${entry}: conditions and their order`,
    );
    for (const [condition, target] of Object.entries(conditions)) {
      assert.deepEqual(
        Object.keys(target as object),
        ["types", "default"],
        `${entry} ${condition}: types first, default last`,
      );
      assert.deepEqual(
        target,
        condition === "require"
          ? { types: `./dist/${file}.d.cts`, default: `./dist/${file}.cjs` }
          : { types: `./dist/${file}.d.ts`, default: `./dist/${file}.js` },
        `${entry} ${condition}`,
      );
    }
  }
  assert.equal(manifest.exports["./package.json"], "./package.json");
  // The script-tag build is copied into games, never resolved or fetched
  // from a CDN on uloggd's behalf.
  assert.ok(!JSON.stringify(manifest.exports).includes(IIFE_FILE));
  assert.equal(manifest.unpkg, undefined);
  assert.equal(manifest.jsdelivr, undefined);
  assert.equal(manifest.scripts.build, "node scripts/build.mjs");
  assert.equal(
    manifest.scripts.prepack,
    "node scripts/build.mjs",
    "npm pack and npm publish build first",
  );
});

test("the version the handshake sends is the package's version, read from the marker", () => {
  assert.equal(VERSION_MARKER, `@uloggd/arcade-sdk@${manifest.version}`);
  assert.equal(VERSION_MARKER, "@uloggd/arcade-sdk@0.2.0");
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
  assert.equal(CLIENT_BUDGET_BYTES, 6 * 1024);
  // The same options the build checks, so the two cannot drift.
  const result = await build(minifiedClientOptions());
  const [file] = result.outputFiles ?? [];
  assert.ok(file, "esbuild returned the client");
  const size = gzipSync(file.contents, { level: 9 }).length;
  assert.ok(size <= CLIENT_BUDGET_BYTES, `${size} bytes`);
  // uloggd's URL check reads the SDK version of a game from this string.
  assert.ok(
    file.text.includes(`@uloggd/arcade-sdk@${manifest.version}`),
    "the minified client lost @uloggd/arcade-sdk@<version>",
  );
});
