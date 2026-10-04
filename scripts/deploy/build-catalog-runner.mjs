import { build } from "esbuild";
import path from "node:path";
import { writeFile } from "node:fs/promises";
import { copyRuntimeDependencies } from "./copy-runtime-dependencies.mjs";

const output = path.resolve(
  process.argv[2] ??
    "square-deploy/.next/standalone/src/server/runtime/catalog-sync.mjs",
);
const configuration = {
  bundle: true,
  metafile: true,
  packages: "external",
  platform: "node",
  format: "esm",
  target: "node22",
  banner: {
    js: 'import { createRequire as runtimeRequire } from "node:module"; const require = runtimeRequire(import.meta.url);',
  },
  plugins: [
    {
      name: "server-only-cli",
      setup(builder) {
        builder.onResolve({ filter: /^server-only$/ }, () => ({
          path: "server-only",
          namespace: "cli",
        }));
        builder.onLoad({ filter: /.*/, namespace: "cli" }, () => ({
          contents: "export {};",
          loader: "js",
        }));
      },
    },
  ],
};
const catalog = await build({
  ...configuration,
  entryPoints: ["scripts/catalog/sync-catalog.mts"],
  outfile: output,
});
const runtime = await build({
  ...configuration,
  entryPoints: ["scripts/deploy/verify-runtime.mts"],
  outfile: path.join(path.dirname(output), "verify-runtime.mjs"),
});
const dependencies = [
  ...new Set(
    [catalog, runtime].flatMap((result) =>
      Object.values(result.metafile.outputs).flatMap((output) =>
        output.imports
          .filter((item) => item.external && !item.path.startsWith("node:"))
          .map((item) => item.path),
      ),
    ),
  ),
].sort();
await writeFile(
  path.join(path.dirname(output), "runtime-dependencies.json"),
  JSON.stringify(dependencies),
);
await copyRuntimeDependencies(
  dependencies,
  path.resolve(path.dirname(output), "../../.."),
);
console.log("Standalone catalog runner assembled");
