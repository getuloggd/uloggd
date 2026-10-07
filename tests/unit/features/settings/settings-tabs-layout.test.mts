import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("desktop settings tabs wrap instead of hiding destinations", async () => {
  // On a phone the row scrolls; from sm up it wraps onto more rows, so no
  // destination is ever off the edge with nothing to say it is there.
  const source = await readFile(
    new URL(
      "../../../../src/features/settings/components/account-settings.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  const bar = source.match(/tabBarClass\(\{\s*className:\s*"([^"]+)"/)?.[1];
  assert.ok(bar, "the settings tab bar is missing");
  assert.match(bar, /sm:flex-wrap/);
  assert.match(bar, /sm:overflow-visible/);
});

test("all account settings destinations remain in the tab model", async () => {
  const source = await readFile(
    new URL(
      "../../../../src/features/settings/components/account-settings.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  for (const id of [
    "general",
    "profile",
    "preferences",
    "privacy",
    "appearance",
    "connections",
    "import",
    "security",
    "data",
  ]) {
    assert.match(source, new RegExp(`id: "${id}" as const`));
  }
});
