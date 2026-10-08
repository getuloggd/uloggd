import { createReadStream } from "node:fs";

/**
 * The objects of an NDJSON file, split on newlines only: readline also
 * breaks on U+2028 and U+2029, which JSON.stringify leaves unescaped inside
 * strings and real catalogue payloads contain.
 */
export async function* readNdjson<T = Record<string, unknown>>(
  path: string,
): AsyncGenerator<T> {
  let rest = "";
  for await (const chunk of createReadStream(path, { encoding: "utf8" })) {
    const parts = (rest + chunk).split("\n");
    rest = parts.pop() ?? "";
    for (const line of parts) if (line.trim()) yield JSON.parse(line) as T;
  }
  if (rest.trim()) yield JSON.parse(rest) as T;
}
