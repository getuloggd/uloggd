// Builds @uloggd/arcade-sdk into dist/: ESM from esbuild, declarations from
// tsc, then checks the minified client: its size budget, and that the
// version marker uloggd's URL check looks for survives minification. CJS
// and the IIFE are phase 1.5.
//
// Run from anywhere: `npm run arcade-sdk:build` at the repository root, or
// `npm run build` here. esbuild and typescript come from the repository's
// own node_modules; the package itself has no dependencies.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const src = join(root, "src");
const dist = join(root, "dist");
const require = createRequire(import.meta.url);

/** The client a game ships, minified and gzipped, must fit in this. */
const CLIENT_BUDGET_BYTES = 6 * 1024;

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const marker = `@uloggd/arcade-sdk@${pkg.version}`;
const versionSource = readFileSync(join(src, "version.ts"), "utf8");
if (!versionSource.includes(`VERSION_MARKER = "${marker}"`)) {
  console.error(
    `src/version.ts does not say ${marker}, the version in package.json`,
  );
  process.exit(1);
}

/** The client as a game's bundler would ship it, minified. */
async function minifiedClient() {
  const result = await build({
    entryPoints: [join(src, "client.ts")],
    absWorkingDir: root,
    bundle: true,
    format: "esm",
    target: "es2020",
    platform: "browser",
    minify: true,
    write: false,
    logLevel: "silent",
  });
  return result.outputFiles[0];
}

function rewriteDeclarations(directory) {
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

async function main() {
  rmSync(dist, { recursive: true, force: true });
  await build({
    entryPoints: {
      client: join(src, "client.ts"),
      mock: join(src, "mock.ts"),
      host: join(src, "host.ts"),
      "server/index": join(src, "server/index.ts"),
    },
    outdir: dist,
    absWorkingDir: root,
    bundle: true,
    splitting: true,
    format: "esm",
    target: "es2020",
    platform: "neutral",
    chunkNames: "chunks/[name]-[hash]",
    logLevel: "warning",
  });
  execFileSync(
    process.execPath,
    [require.resolve("typescript/bin/tsc"), "-p", join(root, "tsconfig.json")],
    { stdio: "inherit" },
  );
  rewriteDeclarations(dist);

  const client = await minifiedClient();
  const size = gzipSync(client.contents, { level: 9 }).length;
  console.log(
    `client: ${size} bytes minified and gzipped (budget ${CLIENT_BUDGET_BYTES})`,
  );
  if (size > CLIENT_BUDGET_BYTES) {
    console.error("the client is over its size budget");
    process.exit(1);
  }
  if (!client.text.includes(marker)) {
    console.error(`the minified client lost its version marker, ${marker}`);
    process.exit(1);
  }
}

await main();
