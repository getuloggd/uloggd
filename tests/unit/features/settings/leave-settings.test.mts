import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  asksBeforeUnload,
  holdUnsavedWork,
  leaveWithoutAsking,
} from "@/components/ui/unsaved-changes";

const read = (file: string) =>
  readFile(new URL(`../../../../${file}`, import.meta.url), "utf8");

/**
 * Settings keeps every opened tab mounted, so a Profile draft or a Backloggd
 * preview keeps its unsaved-changes guard while the reader is on the Data
 * tab. "Entrar de novo" and deleting the account sign out and then navigate;
 * the browser's "Leave site?" came up after the session was already gone,
 * and choosing to stay left a signed-out (or deleted) settings page.
 */
test("unsaved work asks before the page unloads, until it is left on purpose", () => {
  assert.equal(asksBeforeUnload(), false);
  const releaseDraft = holdUnsavedWork();
  const releasePreview = holdUnsavedWork();
  assert.equal(asksBeforeUnload(), true);
  releaseDraft();
  // Releasing twice does not drop the other guard's hold.
  releaseDraft();
  assert.equal(asksBeforeUnload(), true);
  leaveWithoutAsking();
  assert.equal(asksBeforeUnload(), false);
  releasePreview();
});

test("every guard holds its work while dirty and lets the deliberate exit through", async () => {
  const source = await read("src/components/ui/unsaved-changes.tsx");
  assert.match(source, /const release = holdUnsavedWork\(\);/);
  assert.match(source, /return \(\) => \{\s*release\(\);/);
  assert.match(
    source,
    /onBeforeUnload = \(event: BeforeUnloadEvent\) => \{\s*if \(asksBeforeUnload\(\)\) event\.preventDefault\(\);/,
  );
  // The step says what is lost before the reader chooses to go.
  const proof = await read(
    "src/features/settings/components/presence-proof.tsx",
  );
  assert.match(proof, /const unsaved = useUnsavedWork\(\);/);
  for (const words of [
    "O que não foi salvo nas outras abas se perde.",
    "Anything unsaved on the other tabs is lost.",
    "Lo que no se guardó en las otras pestañas se pierde.",
  ])
    assert.ok(proof.includes(words), `missing: ${words}`);
});
