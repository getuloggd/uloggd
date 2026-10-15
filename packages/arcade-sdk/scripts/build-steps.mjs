// The steps of @uloggd/arcade-sdk's build, as functions with no side effect
// on import: scripts/build.mjs runs them into dist/, and the package's dist
// test runs them into a temporary directory, so what the test checks is what
// npm packs. Failures throw; deciding to exit is the caller's.
//
// What the build writes, from src/**/*.ts:
// - ES modules for the four entry points, sharing chunks named by content;
// - one CommonJS file per source module, requiring its siblings, so the
//   classes exist once however a project mixes the entry points;
// - declarations from tsc, with a .d.cts twin of each for CommonJS;
// - dist/uloggd-arcade.min.js, a minified script defining
//   window.UloggdArcade for games without a bundler, with its source map.
// Nothing in the output depends on the machine, the clock or the directory
// the build writes to, so the same commit gives the same bytes.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const src = join(root, "src");
const require = createRequire(import.meta.url);

/** The global the script-tag build defines. */
export const GLOBAL_NAME = "UloggdArcade";

/** The script-tag build's file name in dist/. */
export const IIFE_FILE = "uloggd-arcade.min.js";

/**
 * What the script-tag build exposes: the client, and the mock, so a game
 * without a bundler can still develop offline. Never the host or the server
 * code, which a game page has no use for.
 */
export const IIFE_ENTRY =
  'export * from "./client.ts";\nexport { ArcadeSDKMock } from "./mock.ts";\n';

/** The client a game ships, minified and gzipped, must fit in this. */
export const CLIENT_BUDGET_BYTES = 6 * 1024;

/** Every module under src/, sorted so the build sees them in one order. */
function sourceModules(directory = src) {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const file = join(directory, entry.name);
      if (entry.isDirectory()) return sourceModules(file);
      return entry.name.endsWith(".ts") ? [file] : [];
    })
    .sort();
}

/**
 * @param {string} outdir
 * @returns {import("esbuild").BuildOptions}
 */
export function esmOptions(outdir) {
  return {
    entryPoints: {
      client: join(src, "client.ts"),
      mock: join(src, "mock.ts"),
      host: join(src, "host.ts"),
      "server/index": join(src, "server/index.ts"),
    },
    outdir,
    absWorkingDir: root,
    bundle: true,
    splitting: true,
    format: "esm",
    target: "es2020",
    platform: "neutral",
    chunkNames: "chunks/[name]-[hash]",
    logLevel: "warning",
  };
}

/**
 * Leaves every relative import external, renamed to its sibling's .cjs.
 * Bundling each entry on its own would give `./mock` and `.` their own copy
 * of ArcadeSDKError and ArcadeSDKMock, and `instanceof` would fail between
 * them.
 * @type {import("esbuild").Plugin}
 */
const siblingsAsCjs = {
  name: "siblingsAsCjs",
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^\.\.?\// }, (args) => {
      if (args.kind === "entry-point") return undefined;
      if (!args.path.endsWith(".ts"))
        return {
          errors: [
            { text: `${args.path}: sources import their siblings as .ts` },
          ],
        };
      return { path: args.path.replace(/\.ts$/, ".cjs"), external: true };
    });
  },
};

/**
 * @param {string} outdir
 * @returns {import("esbuild").BuildOptions}
 */
export function cjsOptions(outdir) {
  return {
    entryPoints: sourceModules(),
    outdir,
    outbase: "src",
    absWorkingDir: root,
    bundle: true,
    format: "cjs",
    target: "es2020",
    platform: "neutral",
    outExtension: { ".js": ".cjs" },
    plugins: [siblingsAsCjs],
    logLevel: "warning",
  };
}

/**
 * The script-tag build. esbuild writes a source map's paths relative to the
 * output file, so `outdir` decides them; buildPackage always passes the
 * package's own dist/ and writes the result wherever it was asked to, so the
 * map never names the machine's directories.
 * @param {string} outdir
 * @param {string} version
 * @returns {import("esbuild").BuildOptions}
 */
export function iifeOptions(outdir, version) {
  return {
    stdin: {
      contents: IIFE_ENTRY,
      resolveDir: src,
      sourcefile: "uloggd-arcade.ts",
      loader: "ts",
    },
    outfile: join(outdir, IIFE_FILE),
    absWorkingDir: root,
    bundle: true,
    format: "iife",
    globalName: GLOBAL_NAME,
    platform: "browser",
    target: "es2020",
    minify: true,
    sourcemap: "linked",
    sourcesContent: true,
    banner: {
      js: `/*! @uloggd/arcade-sdk@${version} | (c) 2026 uloggd | MIT License */`,
    },
    write: false,
    logLevel: "warning",
  };
}

/**
 * The client as a game's bundler would ship it, minified.
 * @returns {import("esbuild").BuildOptions}
 */
export function minifiedClientOptions() {
  return {
    entryPoints: [join(src, "client.ts")],
    absWorkingDir: root,
    bundle: true,
    format: "esm",
    target: "es2020",
    platform: "browser",
    minify: true,
    write: false,
    logLevel: "silent",
  };
}

/** @param {string} directory */
export function rewriteDeclarations(directory) {
  // tsc keeps the sources' `.ts` specifiers in declarations; consumers
  // resolve the `.js` files next to them.
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) rewriteDeclarations(file);
    else if (entry.name.endsWith(".d.ts")) {
      const text = readFileSync(file, "utf8");
      const fixed = text.replace(
        /((?:from|import)\s*\(?\s*["'])(\.{1,2}\/[^"']+?)\.ts(["'])/g,
        "$1$2.js$3",
      );
      if (fixed !== text) writeFileSync(file, fixed);
    }
  }
}

/**
 * Gives every declaration a .d.cts twin naming the .cjs files, which is what
 * TypeScript reads for a `require`. A copy is only right while no
 * declaration has a default export: a CommonJS file's default export is
 * `module.exports.default`, not what an ES default import gets. So one
 * appearing stops the build.
 * @param {string} directory
 */
export function writeCjsDeclarations(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) writeCjsDeclarations(file);
    else if (entry.name.endsWith(".d.ts")) {
      const text = readFileSync(file, "utf8");
      if (/^\s*export\s+default\b|\bas\s+default\b/m.test(text))
        throw new Error(
          `${entry.name} has a default export, which its .d.cts twin would misdescribe`,
        );
      writeFileSync(
        file.slice(0, -".d.ts".length) + ".d.cts",
        text.replace(
          /((?:from|import)\s*\(?\s*["'])(\.{1,2}\/[^"']+?)\.js(["'])/g,
          "$1$2.cjs$3",
        ),
      );
    }
  }
}

/**
 * The size and marker check every minified client passes: at most
 * CLIENT_BUDGET_BYTES gzipped at level 9, and the version marker uloggd's
 * URL check looks for still in it. Returns the gzipped size.
 * @param {{ label: string, bytes: Uint8Array, text: string, marker: string }} file
 */
export function checkMinified({ label, bytes, text, marker }) {
  const size = gzipSync(bytes, { level: 9 }).length;
  if (size > CLIENT_BUDGET_BYTES)
    throw new Error(
      `${label}: ${size} bytes minified and gzipped, over its budget of ${CLIENT_BUDGET_BYTES}`,
    );
  if (!text.includes(marker))
    throw new Error(`${label} lost its version marker, ${marker}`);
  return size;
}

/**
 * Builds the whole package into `outdir`, emptied first, and checks both
 * minified clients. Returns their gzipped sizes in bytes. `declarations:
 * false` skips tsc, for callers that only need the code.
 * @param {{ outdir: string, declarations?: boolean }} options
 * @returns {Promise<{ client: number, iife: number }>}
 */
export async function buildPackage({ outdir, declarations = true }) {
  const { version } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const marker = `@uloggd/arcade-sdk@${version}`;
  rmSync(outdir, { recursive: true, force: true });

  await build(esmOptions(outdir));
  await build(cjsOptions(outdir));
  if (declarations) {
    execFileSync(
      process.execPath,
      [
        require.resolve("typescript/bin/tsc"),
        "-p",
        join(root, "tsconfig.json"),
        "--outDir",
        outdir,
      ],
      { stdio: "inherit" },
    );
    rewriteDeclarations(outdir);
    writeCjsDeclarations(outdir);
  }

  const iife = await build(iifeOptions(join(root, "dist"), version));
  let script = null;
  for (const file of iife.outputFiles) {
    writeFileSync(join(outdir, basename(file.path)), file.contents);
    if (basename(file.path) === IIFE_FILE) script = file;
  }
  if (!script) throw new Error(`esbuild did not produce ${IIFE_FILE}`);

  const client = (await build(minifiedClientOptions())).outputFiles[0];
  return {
    client: checkMinified({
      label: "the minified client",
      bytes: client.contents,
      text: client.text,
      marker,
    }),
    iife: checkMinified({
      label: IIFE_FILE,
      bytes: script.contents,
      text: script.text,
      marker,
    }),
  };
}
