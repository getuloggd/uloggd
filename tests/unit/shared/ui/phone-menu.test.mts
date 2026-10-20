import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Every way out of the phone's menu closes it on the way.
 *
 * Its links are `Dialog.Close`, and the account row closes it as it
 * navigates; the uloggd mark at its top went home and left the menu open
 * over the new page.
 */

const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");

test("the mark, the links and the account row close the phone's menu", async () => {
  const [drawer, brand] = await Promise.all([
    read("src/components/layout/mobile-sidebar.tsx"),
    read("src/components/layout/brand.tsx"),
  ]);
  assert.match(
    drawer,
    /<Brand lang=\{lang\} onNavigate=\{\(\) => setOpen\(false\)\} \/>/,
  );
  assert.match(
    brand,
    /<Link\s+href=\{`\/\$\{lang\}`\}\s+onClick=\{onNavigate\}/,
  );
  assert.match(drawer, /<Dialog\.Close asChild key=\{label\}>\s*<Link/);
  assert.match(
    drawer,
    /onNavigate=\{\(\) => setOpen\(false\)\}\s*variant="drawer"/,
  );
  // Every link in the menu is one of those.
  const links = drawer.match(/<Link\b/g)?.length ?? 0;
  const closing =
    drawer.match(/<Dialog\.Close asChild[^>]*>\s*<Link\b/g)?.length ?? 0;
  assert.equal(links, closing);
});
