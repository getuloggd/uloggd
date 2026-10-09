import { readdir } from "node:fs/promises";
import type { Dirent } from "node:fs";
import path from "node:path";

/**
 * The entries directly under an app folder, as the router sees them: a route
 * group, `(name)`, adds no segment to the address, so its children count as
 * the folder's own. `app/[lang]` keeps the site's pages in `(platform)` and
 * the developer docs beside it; both are one level down to the router.
 */
export async function routeEntries(
  dir: string,
): Promise<{ entry: Dirent; dir: string }[]> {
  const found: { entry: Dirent; dir: string }[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && /^\(.+\)$/.test(entry.name)) {
      found.push(...(await routeEntries(path.join(dir, entry.name))));
    } else {
      found.push({ entry, dir });
    }
  }
  return found;
}
