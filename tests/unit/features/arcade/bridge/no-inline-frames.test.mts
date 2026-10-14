import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

/**
 * The game frame only ever holds the approved origin (`arcade.md` 4.3). An
 * inline document or a blank one assigned to a frame would be same-origin
 * with uloggd, and with `allow-same-origin` it could reach the page. So
 * nothing under `src/features/arcade` may mention either, in code or in a
 * comment that someone might later turn into code.
 */

const root = path.join(process.cwd(), "src/features/arcade");

async function files(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const file = path.join(directory, entry.name);
      return entry.isDirectory() ? files(file) : Promise.resolve([file]);
    }),
  );
  return nested.flat();
}

test("src/features/arcade never uses srcdoc or about:blank", async () => {
  const sources = await files(root);
  assert.ok(
    sources.some((file) => file.endsWith("host-session.ts")),
    "the bridge is scanned",
  );
  const offenders: string[] = [];
  for (const file of sources) {
    const text = await readFile(file, "utf8");
    text.split("\n").forEach((line, index) => {
      if (/srcdoc|about:\s*blank/i.test(line))
        offenders.push(
          `${path.relative(process.cwd(), file)}:${index + 1}: ${line.trim()}`,
        );
    });
  }
  assert.deepEqual(offenders, []);
});
