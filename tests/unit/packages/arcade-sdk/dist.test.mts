import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { gzipSync } from "node:zlib";
import ts from "typescript";
import {
  buildPackage,
  CLIENT_BUDGET_BYTES,
  GLOBAL_NAME,
  IIFE_ENTRY,
  IIFE_FILE,
} from "../../../../packages/arcade-sdk/scripts/build-steps.mjs";

/**
 * What `npm pack` ships, built the way `npm run arcade-sdk:build` builds it,
 * into a temporary node_modules so Node and TypeScript resolve the package
 * by its name, as a game's project would. It never writes
 * packages/arcade-sdk/dist.
 *
 * The layout is checked the way publint would: every path the manifest names
 * exists and is packed, and the files are portable text. Then the CommonJS
 * build is loaded by a Node without require(esm), TypeScript resolves and
 * checks a consumer under node16, bundler and node10, the script-tag build
 * runs in a bare global, and a second build proves the bytes are the same.
 */

const source = path.join(process.cwd(), "packages/arcade-sdk");
const manifest = JSON.parse(
  readFileSync(path.join(source, "package.json"), "utf8"),
);

const APP = "5f0c2a8e-3b1d-4c7a-9e2f-1a2b3c4d5e6f";
const NONCE = "server-nonce-0123456789";
/** The mock's first fixture player, which a page without ?mock_player gets. */
const MOCK_PLAYER = "00000000-0000-4000-8000-000000000001";

const ENTRIES = [
  [".", "client"],
  ["./mock", "mock"],
  ["./host", "host"],
  ["./server", "server/index"],
] as const;
const specifierOf = (entry: string) => `@uloggd/arcade-sdk${entry.slice(1)}`;

/** Every module under src/, each of which gets a .cjs and two declarations. */
const MODULES = [
  "client",
  "errors",
  "host",
  "mock",
  "protocol",
  "server/index",
  "server/jwt",
  "version",
];

const IIFE_KEYS = [
  "createArcadeSDK",
  "ArcadeSDKError",
  "ArcadeSDKMock",
  "SDK_VERSION",
  "ERROR_CODES",
  "GuestCloseCode",
  "HostCloseCode",
  "PROTOCOL_VERSION",
  "SUBSCRIBABLE_EVENTS",
  "DEFAULT_HOST_ORIGIN",
];

let temp = "";
let pkg = "";
let dist = "";
let sizes: { client: number; iife: number };
let files: string[] = [];

/** Files under a directory, as sorted forward-slash paths relative to it. */
function list(directory: string, prefix = ""): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? list(path.join(directory, entry.name), `${prefix}${entry.name}/`)
        : [`${prefix}${entry.name}`],
    )
    .sort();
}

const read = (file: string) => readFileSync(path.join(dist, file), "utf8");
const posix = (file: string) => file.split(path.sep).join("/");
const sha256 = (file: string) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

before(async () => {
  temp = mkdtempSync(path.join(os.tmpdir(), "arcade-sdk-dist-"));
  pkg = path.join(temp, "node_modules", "@uloggd", "arcade-sdk");
  mkdirSync(pkg, { recursive: true });
  for (const file of ["package.json", "README.md", "LICENSE", "CHANGELOG.md"])
    copyFileSync(path.join(source, file), path.join(pkg, file));
  dist = path.join(pkg, "dist");
  sizes = await buildPackage({ outdir: dist });
  files = list(dist);
});

after(() => {
  if (temp) rmSync(temp, { recursive: true, force: true });
});

test("dist holds exactly the 32 files the package promises", () => {
  const chunks = files.filter((file) => file.startsWith("chunks/"));
  assert.equal(chunks.length, 2, "the ES modules share two chunks");
  for (const chunk of chunks)
    assert.match(chunk, /^chunks\/chunk-[A-Z0-9]{8}\.js$/);
  assert.deepEqual(
    files.filter((file) => !file.startsWith("chunks/")),
    [
      ...ENTRIES.map(([, file]) => `${file}.js`),
      ...MODULES.map((module) => `${module}.cjs`),
      ...MODULES.map((module) => `${module}.d.ts`),
      ...MODULES.map((module) => `${module}.d.cts`),
      IIFE_FILE,
      `${IIFE_FILE}.map`,
    ].sort(),
  );
  assert.equal(files.length, 32);
});

test("every path the manifest names exists and is packed", () => {
  const targets: string[] = [manifest.main, manifest.types];
  for (const paths of Object.values(
    manifest.typesVersions["*"] as Record<string, string[]>,
  ))
    targets.push(...paths);
  const collect = (value: unknown): void => {
    if (typeof value === "string") targets.push(value);
    else for (const nested of Object.values(value as object)) collect(nested);
  };
  collect(manifest.exports);
  assert.equal(targets.length, 2 + 3 + 4 * 4 * 2 + 1);
  for (const target of targets) {
    assert.ok(target.startsWith("./"), `${target} is relative`);
    const relative = target.slice(2);
    assert.ok(existsSync(path.join(pkg, relative)), `${target} exists`);
    // npm always packs package.json; everything else must be under files.
    assert.ok(
      relative === "package.json" ||
        manifest.files.some(
          (entry: string) =>
            relative === entry || relative.startsWith(`${entry}/`),
        ),
      `${target} is under files`,
    );
  }
});

test("dist is portable text: no CR, no machine paths, no .ts specifiers, the right module syntax in each file", () => {
  const machinePaths = [
    source,
    process.cwd(),
    os.homedir(),
    os.tmpdir(),
    temp,
  ].flatMap((place) => [place, posix(place)].map((p) => p.toLowerCase()));
  for (const file of files) {
    const body = read(file);
    assert.ok(!body.includes("\r"), `${file} has a CR`);
    const lower = body.toLowerCase();
    for (const place of machinePaths)
      assert.ok(!lower.includes(place), `${file} names ${place}`);
    assert.ok(!lower.includes("file://"), `${file} has a file URL`);
    // A drive letter followed by a backslash, or by a forward slash and a
    // root directory; `https://` and minified `a:/regex/` are not paths.
    assert.doesNotMatch(body, /(?<![\w$.])[A-Za-z]:\\/, `${file}: a drive`);
    assert.doesNotMatch(
      body,
      /(?<![\w$.])[A-Za-z]:\/(?:Users|Windows|Program Files|home|tmp)\b/i,
      `${file}: a drive`,
    );
    assert.doesNotMatch(
      body,
      /\\{1,2}(?:src|dist|chunks|server|node_modules|packages|arcade-sdk)\\{1,2}/,
      `${file}: a backslash path`,
    );
    if (file.endsWith(".map")) continue;
    assert.doesNotMatch(
      body,
      /["']\.{1,2}\/[^"'\n]*\.[cm]?ts["']/,
      `${file}: a .ts specifier`,
    );
    if (/\.d\.c?ts$/.test(file)) {
      // The .d.cts twins are copies, which is only right without defaults.
      assert.doesNotMatch(body, /^\s*export\s+default\b/m, file);
      assert.doesNotMatch(body, /\bas\s+default\b/, file);
    } else if (file.endsWith(".cjs")) {
      assert.doesNotMatch(body, /^\s*(?:import|export)\b(?!\s*\()/m, file);
      assert.doesNotMatch(body, /\bimport\.meta\b/, file);
    } else {
      assert.match(file, /\.js$/);
      assert.doesNotMatch(body, /\brequire\(/, file);
      assert.doesNotMatch(body, /\bmodule\.exports\b/, file);
    }
  }
});

test("every relative import and require in dist resolves to a file in dist", () => {
  let checked = 0;
  for (const file of files) {
    if (file.endsWith(".map") || file === IIFE_FILE) continue;
    const body = read(file);
    const patterns = file.endsWith(".cjs")
      ? [/\brequire\(\s*["']([^"']+)["']\s*\)/g]
      : [
          /\bfrom\s*["']([^"']+)["']/g,
          /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
          /^\s*import\s*["']([^"']+)["']/gm,
        ];
    for (const pattern of patterns)
      for (const [, spec] of body.matchAll(pattern)) {
        if (!spec.startsWith(".")) continue;
        const target = path.posix.join(path.posix.dirname(file), spec);
        if (file.endsWith(".d.ts")) {
          assert.match(spec, /\.js$/, `${file} -> ${spec}`);
          assert.ok(
            files.includes(target.replace(/\.js$/, ".d.ts")),
            `${file} -> ${spec}`,
          );
        } else if (file.endsWith(".d.cts")) {
          assert.match(spec, /\.cjs$/, `${file} -> ${spec}`);
          assert.ok(files.includes(target), `${file} -> ${spec}`);
          assert.ok(
            files.includes(target.replace(/\.cjs$/, ".d.cts")),
            `${file} -> ${spec}`,
          );
        } else {
          assert.match(
            spec,
            file.endsWith(".cjs") ? /\.cjs$/ : /\.js$/,
            `${file} -> ${spec}`,
          );
          assert.ok(files.includes(target), `${file} -> ${spec}`);
        }
        checked += 1;
      }
  }
  assert.ok(checked > 20, `only ${checked} specifiers found`);
});

test("in this Node, each entry resolves to its ES module, for require too", () => {
  const requireHere = createRequire(path.join(temp, "consumer.cjs"));
  for (const [entry, file] of ENTRIES)
    assert.equal(
      posix(path.relative(pkg, requireHere.resolve(specifierOf(entry)))),
      process.features.require_module ? `dist/${file}.js` : `dist/${file}.cjs`,
      entry,
    );
});

/**
 * Runs in a child Node: requires and imports every entry, then plays the
 * mock's sign-in and verifies its token with the server entry, all through
 * require().
 */
const PROBE = `"use strict";
const path = require("node:path");
const ENTRIES = ${JSON.stringify(ENTRIES.map(([entry]) => specifierOf(entry)))};
const pkg = path.dirname(require.resolve("@uloggd/arcade-sdk/package.json"));
(async () => {
  const result = { requireModule: process.features.require_module, entries: {} };
  for (const entry of ENTRIES) {
    const required = require(entry);
    const imported = await import(entry);
    result.entries[entry] = {
      file: path.relative(pkg, require.resolve(entry)).split(path.sep).join("/"),
      requiredKeys: Object.keys(required).sort(),
      importedKeys: Object.keys(imported).sort(),
      sameError:
        !("ArcadeSDKError" in required) ||
        required.ArcadeSDKError === imported.ArcadeSDKError,
    };
  }
  const client = require("@uloggd/arcade-sdk");
  result.oneErrorClass =
    client.ArcadeSDKError === require("@uloggd/arcade-sdk/host").ArcadeSDKError;
  try {
    await client.createArcadeSDK({ appId: ${JSON.stringify(APP)} }).ready();
    result.standalone = "resolved";
  } catch (error) {
    result.standalone = error instanceof client.ArcadeSDKError ? error.code : String(error);
  }
  const { ArcadeSDKMock } = require("@uloggd/arcade-sdk/mock");
  const { verifyIdentityToken } = require("@uloggd/arcade-sdk/server");
  const mock = new ArcadeSDKMock({ appId: ${JSON.stringify(APP)} });
  await mock.ready();
  await mock.commands.authorize({ scopes: ["identify"] });
  const { token } = await mock.commands.getIdentityToken({ nonce: ${JSON.stringify(NONCE)} });
  const player = await verifyIdentityToken(token, {
    appId: ${JSON.stringify(APP)},
    nonce: ${JSON.stringify(NONCE)},
    allowMock: true,
  });
  result.subject = player.subject;
  process.stdout.write(JSON.stringify(result));
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
`;

type ProbeResult = {
  requireModule: boolean;
  entries: Record<
    string,
    {
      file: string;
      requiredKeys: string[];
      importedKeys: string[];
      sameError: boolean;
    }
  >;
  oneErrorClass: boolean;
  standalone: string;
  subject: string;
};

function probe(flags: string[]): ProbeResult {
  const script = path.join(temp, "probe.cjs");
  writeFileSync(script, PROBE);
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  return JSON.parse(
    execFileSync(process.execPath, [...flags, script], {
      cwd: temp,
      env,
      encoding: "utf8",
    }),
  );
}

test("a Node without require(esm) loads the CommonJS build: same exports, one class per name, a working mock and verifier", () => {
  const result = probe(["--no-experimental-require-module"]);
  assert.equal(result.requireModule, false);
  for (const [entry, file] of ENTRIES) {
    const loaded = result.entries[specifierOf(entry)];
    assert.equal(loaded.file, `dist/${file}.cjs`, entry);
    assert.ok(loaded.requiredKeys.length > 0, entry);
    assert.deepEqual(loaded.requiredKeys, loaded.importedKeys, entry);
  }
  assert.equal(result.oneErrorClass, true, "'.' and './host' share a class");
  assert.equal(result.standalone, "not_embedded");
  assert.equal(result.subject, MOCK_PLAYER);
});

test("a Node with require(esm) loads the ES modules for require, so import and require share one instance", () => {
  const result = probe([]);
  if (!result.requireModule) return;
  for (const [entry, file] of ENTRIES) {
    const loaded = result.entries[specifierOf(entry)];
    assert.equal(loaded.file, `dist/${file}.js`, entry);
    assert.deepEqual(loaded.requiredKeys, loaded.importedKeys, entry);
    assert.equal(loaded.sameError, true, entry);
  }
  assert.equal(result.oneErrorClass, true);
  assert.equal(result.standalone, "not_embedded");
  assert.equal(result.subject, MOCK_PLAYER);
});

/** A consumer naming every entry in typed positions, values and types. */
const CONSUMER = `import {
  ArcadeSDKError,
  createArcadeSDK,
  SDK_VERSION,
  type ArcadeSDK,
  type ReadyData,
} from "@uloggd/arcade-sdk";
import {
  ArcadeSDKMock,
  type ArcadeSDKMockOptions,
} from "@uloggd/arcade-sdk/mock";
import {
  createArcadeHost,
  HOST_LIMITS,
  type ArcadeHost,
  type ArcadeHostOptions,
} from "@uloggd/arcade-sdk/host";
import {
  ArcadeTokenError,
  verifyIdentityToken,
  type VerifiedIdentity,
} from "@uloggd/arcade-sdk/server";

const options: ArcadeSDKMockOptions = { appId: ${JSON.stringify(APP)} };
const sdk: ArcadeSDK = createArcadeSDK({ appId: options.appId });
const mock: ArcadeSDK = new ArcadeSDKMock(options);
const ready = (game: ArcadeSDK): Promise<ReadyData> => game.ready();
const failure: ArcadeSDKError = new ArcadeSDKError("timeout");
const version: string = SDK_VERSION;
const host: (input: ArcadeHostOptions) => ArcadeHost = createArcadeHost;
const limits: typeof HOST_LIMITS = HOST_LIMITS;
const verify = (token: string): Promise<VerifiedIdentity> =>
  verifyIdentityToken(token, { appId: options.appId, nonce: ${JSON.stringify(NONCE)} });
const refusal: ArcadeTokenError = new ArcadeTokenError("expired");
export { sdk, mock, ready, failure, version, host, limits, verify, refusal };
`;

test("TypeScript resolves and accepts the package under node16, bundler and node10", async () => {
  for (const name of ["consumer.cts", "consumer.mts", "consumer.ts"])
    writeFileSync(path.join(temp, name), CONSUMER);

  // One host for the three programs, so the standard library is parsed once
  // per module format rather than once per program.
  const base = ts.createCompilerHost({});
  const parsed = new Map<string, ts.SourceFile | undefined>();
  const host: ts.CompilerHost = {
    ...base,
    getSourceFile(fileName, languageVersionOrOptions, onError, create) {
      const key = `${fileName}|${
        typeof languageVersionOrOptions === "object"
          ? `${languageVersionOrOptions.languageVersion}/${languageVersionOrOptions.impliedNodeFormat}`
          : languageVersionOrOptions
      }`;
      if (!parsed.has(key))
        parsed.set(
          key,
          base.getSourceFile(
            fileName,
            languageVersionOrOptions,
            onError,
            create,
          ),
        );
      return parsed.get(key);
    },
  };
  const common: ts.CompilerOptions = {
    strict: true,
    skipLibCheck: false,
    lib: ["lib.es2020.d.ts", "lib.dom.d.ts"],
    types: [],
    target: ts.ScriptTarget.ES2020,
    noEmit: true,
  };
  // Should a later TypeScript deprecate node10, the case stays: silence the
  // deprecation instead of dropping the resolver older projects still use.
  const node10Deprecated = Number(ts.versionMajorMinor.split(".")[0]) >= 6;
  const cases = [
    {
      label: "node16",
      options: {
        ...common,
        module: ts.ModuleKind.Node16,
        moduleResolution: ts.ModuleResolutionKind.Node16,
      },
      consumers: [
        { file: "consumer.cts", mode: ts.ModuleKind.CommonJS, ext: ".d.cts" },
        { file: "consumer.mts", mode: ts.ModuleKind.ESNext, ext: ".d.ts" },
      ],
    },
    {
      label: "bundler",
      options: {
        ...common,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
      },
      consumers: [
        { file: "consumer.ts", mode: ts.ModuleKind.ESNext, ext: ".d.ts" },
      ],
    },
    {
      label: "node10",
      options: {
        ...common,
        module: ts.ModuleKind.CommonJS,
        moduleResolution: ts.ModuleResolutionKind.Node10,
        ...(node10Deprecated ? { ignoreDeprecations: "6.0" } : {}),
      },
      consumers: [{ file: "consumer.ts", mode: undefined, ext: ".d.cts" }],
    },
  ];

  const runtimeKeys = new Map<string, string[]>();
  for (const [entry, file] of ENTRIES)
    runtimeKeys.set(
      entry,
      Object.keys(
        await import(pathToFileURL(path.join(dist, `${file}.js`)).href),
      ).sort(),
    );

  for (const { label, options, consumers } of cases) {
    const program = ts.createProgram({
      rootNames: consumers.map(({ file }) => path.join(temp, file)),
      options,
      host,
    });
    const diagnostics = ts.getPreEmitDiagnostics(program);
    assert.deepEqual(
      diagnostics.map((diagnostic) =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      ),
      [],
      `${label}: diagnostics`,
    );
    const checker = program.getTypeChecker();
    for (const { file, mode, ext } of consumers)
      for (const [entry, module] of ENTRIES) {
        const resolved = ts.resolveModuleName(
          specifierOf(entry),
          path.join(temp, file),
          options,
          host,
          undefined,
          undefined,
          mode as ts.ResolutionMode,
        ).resolvedModule?.resolvedFileName;
        assert.ok(resolved, `${label} ${file} ${entry}: resolved`);
        assert.equal(
          posix(path.relative(pkg, resolved)),
          `dist/${module}${ext}`,
          `${label} ${file} ${entry}`,
        );
        const declaration = program.getSourceFile(resolved);
        assert.ok(declaration, `${label}: ${resolved} is in the program`);
        const moduleSymbol = checker.getSymbolAtLocation(declaration);
        assert.ok(moduleSymbol, `${label}: ${resolved} is a module`);
        const values = checker
          .getExportsOfModule(moduleSymbol)
          .filter((symbol) => {
            const first = symbol.declarations?.[0];
            if (first && ts.isTypeOnlyImportOrExportDeclaration(first))
              return false;
            const target =
              symbol.flags & ts.SymbolFlags.Alias
                ? checker.getAliasedSymbol(symbol)
                : symbol;
            return (target.flags & ts.SymbolFlags.Value) !== 0;
          })
          .map((symbol) => symbol.name)
          .sort();
        assert.deepEqual(
          values,
          runtimeKeys.get(entry),
          `${label} ${file} ${entry}: declared values are the runtime exports`,
        );
      }
  }
});

test(`${IIFE_FILE}: within budget, with its banner, marker and map`, () => {
  const body = read(IIFE_FILE);
  const size = gzipSync(Buffer.from(body), { level: 9 }).length;
  assert.equal(size, sizes.iife);
  assert.ok(size <= CLIENT_BUDGET_BYTES, `${size} bytes`);
  assert.ok(sizes.client <= CLIENT_BUDGET_BYTES, `${sizes.client} bytes`);
  const banner =
    "/*! @uloggd/arcade-sdk@0.2.0 | (c) 2026 uloggd | MIT License */\n";
  assert.ok(body.startsWith(banner), "starts with the banner");
  // In the code too, not only in the banner: uloggd's URL check reads it.
  assert.ok(body.slice(banner.length).includes("@uloggd/arcade-sdk@0.2.0"));
  assert.match(
    body,
    /\n\/\/# sourceMappingURL=uloggd-arcade\.min\.js\.map\n?$/,
  );
  // The host and the server never ship in a game's page.
  for (const foreign of [
    "uloggd-arcade-event+jwt",
    "/api/v1/arcade/jwks",
    "navigated",
  ])
    assert.ok(!body.includes(foreign), `contains ${foreign}`);

  const map = JSON.parse(read(`${IIFE_FILE}.map`));
  assert.equal(map.version, 3);
  assert.ok(Array.isArray(map.sources) && map.sources.length > 0);
  assert.equal(map.sourcesContent.length, map.sources.length);
  const sources = map.sources as string[];
  for (const [index, file] of sources.entries()) {
    assert.ok(!file.includes("\\"), `${file}: a backslash`);
    assert.ok(!path.posix.isAbsolute(file), `${file}: absolute`);
    assert.doesNotMatch(file, /^[A-Za-z]:/, `${file}: a drive`);
    // Relative to dist/, where the script is: ../src/<module>.ts.
    const fromRoot = path.posix.join("dist", file);
    assert.match(fromRoot, /^src\/[a-z-]+\.ts$/, file);
    assert.equal(
      map.sourcesContent[index],
      fromRoot === "src/uloggd-arcade.ts"
        ? IIFE_ENTRY
        : readFileSync(path.join(source, fromRoot), "utf8"),
      `${file}: its content`,
    );
  }
  assert.deepEqual(sources.map((file) => path.posix.basename(file)).sort(), [
    "client.ts",
    "errors.ts",
    "mock.ts",
    "protocol.ts",
    "uloggd-arcade.ts",
    "version.ts",
  ]);
});

type ScriptGlobal = typeof import("@arcade-sdk/client.ts") & {
  ArcadeSDKMock: typeof import("@arcade-sdk/mock.ts").ArcadeSDKMock;
};

/** Runs the script-tag build as a page at `href` would, outside any frame. */
function runScript(href: string) {
  const page: Record<string, unknown> = {
    location: new URL(href),
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    TextEncoder,
    crypto: globalThis.crypto,
    btoa,
    // A window's own listeners; the client detaches its message listener
    // when it settles.
    addEventListener() {},
    removeEventListener() {},
  };
  page.window = page;
  page.self = page;
  page.parent = page;
  const before = Object.keys(page);
  vm.createContext(page);
  vm.runInContext(read(IIFE_FILE), page, { filename: IIFE_FILE });
  return {
    added: Object.keys(page).filter((key) => !before.includes(key)),
    api: page[GLOBAL_NAME] as ScriptGlobal,
  };
}

test(`${IIFE_FILE} defines window.${GLOBAL_NAME} alone, with the client and the mock`, async () => {
  const local = runScript("http://localhost:5173/");
  assert.deepEqual(local.added, [GLOBAL_NAME]);
  assert.deepEqual(Object.keys(local.api).sort(), [...IIFE_KEYS].sort());
  assert.equal(local.api.SDK_VERSION, "0.2.0");
  const sdk = local.api.createArcadeSDK({
    appId: APP,
    mockWhenStandalone: true,
  });
  assert.ok(sdk instanceof local.api.ArcadeSDKMock, "the mock on localhost");
  const ready = await sdk.ready();
  assert.equal(ready.context.appId, APP);

  const deployed = runScript("https://game.example/");
  await assert.rejects(
    deployed.api
      .createArcadeSDK({ appId: APP, mockWhenStandalone: true })
      .ready(),
    (error: unknown) =>
      error instanceof deployed.api.ArcadeSDKError &&
      error.code === "not_embedded",
  );
});

test("two builds of the same commit are byte-identical, wherever they are written", async () => {
  const second = path.join(temp, "second", "dist");
  await buildPackage({ outdir: second, declarations: false });
  const code = (directory: string) =>
    list(directory).filter((file) => /\.(?:js|cjs|map)$/.test(file));
  assert.equal(code(dist).length, 6 + 8 + 2);
  assert.deepEqual(code(second), code(dist));
  for (const file of code(dist))
    assert.equal(
      sha256(path.join(second, file)),
      sha256(path.join(dist, file)),
      file,
    );
});
