import { readdir } from "node:fs/promises";
import path from "node:path";

/** Every file under a directory of the repository whose name matches. */
export async function filesUnder(dir: string, name: RegExp): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(path.join(process.cwd(), dir), {
    withFileTypes: true,
  })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await filesUnder(rel, name)));
    else if (name.test(entry.name)) out.push(rel);
  }
  return out;
}

/**
 * The opening tags of the JSX elements a pattern finds, braces and strings
 * taken whole, so an arrow function in an attribute does not end the tag.
 */
export function openingTags(source: string, name: RegExp) {
  const tags: { tag: string; index: number }[] = [];
  for (const match of source.matchAll(name)) {
    let depth = 0;
    let quote: string | null = null;
    let at = match.index;
    for (; at < source.length; at += 1) {
      const char = source[at];
      if (quote) {
        if (char === quote && source[at - 1] !== "\\") quote = null;
      } else if (char === '"' || char === "'" || char === "`") quote = char;
      else if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      else if (char === ">" && depth === 0) break;
    }
    tags.push({ tag: source.slice(match.index, at + 1), index: match.index });
  }
  return tags;
}

/**
 * Source with its formatting taken out (whitespace, and the commas a
 * formatter leaves before a closing bracket), so a check reads what the
 * code says rather than how it was wrapped.
 */
export const squash = (source: string) =>
  source.replace(/\s+/g, "").replace(/,(?=[)}\]])/g, "");
