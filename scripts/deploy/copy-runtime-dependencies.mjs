import { createRequire, isBuiltin } from "node:module";
import { cp, readFile } from "node:fs/promises";
import path from "node:path";

/** Next bundles some auth packages; independent Node jobs need their complete modules. */
export async function copyRuntimeDependencies(specifiers, standalone) {
  const modules = path.resolve("node_modules");
  const seen = new Set();
  async function copy(specifier, parent) {
    if (isBuiltin(specifier)) return;
    // Some libraries list declaration-only packages as production dependencies.
    if (specifier.startsWith("@types/") || specifier === "@webgpu/types")
      return;
    const load = createRequire(parent);
    const resolved = load.resolve(specifier);
    const name = specifier.startsWith("@")
      ? specifier.split("/").slice(0, 2).join("/")
      : specifier.split("/")[0];
    let directory = path.dirname(resolved),
      manifest;
    while (directory !== path.dirname(directory)) {
      try {
        const candidate = JSON.parse(
          await readFile(path.join(directory, "package.json"), "utf8"),
        );
        if (candidate.name === name) {
          manifest = candidate;
          break;
        }
      } catch {
        /* Walk to the owning package, not a subpath package marker. */
      }
      directory = path.dirname(directory);
    }
    if (!manifest) throw new Error(`Cannot locate runtime package: ${name}`);
    const relative = path.relative(modules, directory);
    if (relative.startsWith("..") || path.isAbsolute(relative))
      throw new Error(`Runtime package is outside workspace modules: ${name}`);
    if (seen.has(directory)) return;
    seen.add(directory);
    await cp(directory, path.join(standalone, "node_modules", relative), {
      recursive: true,
    });
    const parentFile = path.join(directory, "package.json");
    for (const dependency of Object.keys(manifest.dependencies ?? {}))
      await copy(dependency, parentFile);
    for (const dependency of Object.keys(manifest.optionalDependencies ?? {})) {
      try {
        load.resolve(dependency);
      } catch {
        continue;
      }
      await copy(dependency, parentFile);
    }
  }
  for (const specifier of specifiers)
    await copy(specifier, path.resolve("package.json"));
  console.log(`Standalone jobs include ${seen.size} complete runtime packages`);
}
