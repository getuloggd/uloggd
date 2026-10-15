// Builds @uloggd/arcade-sdk into dist/: ES modules, CommonJS and the
// script-tag build from esbuild, declarations from tsc, then checks both
// minified clients (the one a game's bundler makes, and
// dist/uloggd-arcade.min.js): their size budget, and that the version marker
// uloggd's URL check looks for survives minification. The steps are in
// build-steps.mjs, which the package's tests run too.
//
// Run from anywhere: `npm run arcade-sdk:build` at the repository root, or
// `npm run build` here; `npm pack` and `npm publish` run it through
// `prepack`. esbuild and typescript come from the repository's own
// node_modules; the package itself has no dependencies.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildPackage,
  CLIENT_BUDGET_BYTES,
  IIFE_FILE,
} from "./build-steps.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

try {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const marker = `@uloggd/arcade-sdk@${pkg.version}`;
  const versionSource = readFileSync(join(root, "src", "version.ts"), "utf8");
  if (!versionSource.includes(`VERSION_MARKER = "${marker}"`))
    throw new Error(
      `src/version.ts does not say ${marker}, the version in package.json`,
    );
  const sizes = await buildPackage({ outdir: join(root, "dist") });
  console.log(
    `client: ${sizes.client} bytes minified and gzipped (budget ${CLIENT_BUDGET_BYTES})`,
  );
  console.log(
    `${IIFE_FILE}: ${sizes.iife} bytes gzipped (budget ${CLIENT_BUDGET_BYTES})`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
