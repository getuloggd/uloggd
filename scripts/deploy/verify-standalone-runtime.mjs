import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
const root = resolve(process.argv[2] || ".next/standalone");
const load = createRequire(
  resolve(root, "src/server/runtime/verify-runtime.mjs"),
);
const dependencies = JSON.parse(
  await readFile(
    resolve(root, "src/server/runtime/runtime-dependencies.json"),
    "utf8",
  ),
);
for (const dependency of dependencies) {
  const file = load.resolve(dependency);
  if (!file.startsWith(root + sep))
    throw new Error(`Runtime dependency escapes deployment: ${dependency}`);
}
console.log(
  `Both standalone jobs resolve ${dependencies.length} dependencies inside the deployment`,
);
