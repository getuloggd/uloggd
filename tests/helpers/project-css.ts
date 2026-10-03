import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Inspect the complete cascade even when the entrypoint imports local sheets. */
export async function readProjectCss(input: string | URL): Promise<string> {
  const file = typeof input === "string" ? input : fileURLToPath(input);
  const source = await readFile(file, "utf8");
  const imports = [...source.matchAll(/@import\s+"(\.[^"]+\.css)"\s*;/g)];
  let result = source;
  for (const match of imports) {
    const nested = await readProjectCss(
      path.resolve(path.dirname(file), match[1]),
    );
    result = result.replace(match[0], nested);
  }
  return result;
}
