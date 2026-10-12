import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  dropPending,
  failPending,
  progressPending,
  startPending,
  uploadFailureIsSaid,
} from "@/features/profile/studio/pending-uploads.ts";

test("a file on its way is a line that moves, then goes when it lands", () => {
  let list = startPending([], 1, "foto.png");
  list = startPending(list, 2, "outra.webp");
  assert.deepEqual(
    list.map((entry) => [entry.key, entry.name, entry.progress, entry.error]),
    [
      [1, "foto.png", null, null],
      [2, "outra.webp", null, null],
    ],
  );
  list = progressPending(list, 1, { phase: "sending", percent: 40 });
  assert.deepEqual(list[0].progress, { phase: "sending", percent: 40 });
  assert.equal(list[1].progress, null);
  list = progressPending(list, 1, { phase: "processing" });
  assert.deepEqual(list[0].progress, { phase: "processing" });
  list = dropPending(list, 1);
  assert.deepEqual(
    list.map((entry) => entry.key),
    [2],
  );
});

test("a cancelled line goes at once, says nothing, and never comes back", () => {
  let list = startPending(startPending([], 1, "a.png"), 2, "b.png");
  list = progressPending(list, 1, { phase: "processing" });
  // The cancel button drops the line; the request's rejection comes after.
  list = dropPending(list, 1);
  list = failPending(list, 1, "cancelled", "Envio cancelado.");
  // A progress event already queued for it does not bring it back.
  list = progressPending(list, 1, { phase: "sending", percent: 100 });
  assert.deepEqual(
    list.map((entry) => entry.key),
    [2],
  );
  assert.equal(uploadFailureIsSaid("cancelled"), false);
  // Cancelled while its line was still there (the editor closing): it goes.
  assert.deepEqual(failPending(list, 2, "cancelled", "x"), []);
});

test("any other failure keeps its line with the reason, frozen until it is dropped", () => {
  let list = startPending([], 7, "grande.gif");
  list = progressPending(list, 7, { phase: "sending", percent: 80 });
  list = failPending(list, 7, "too_large", "Arquivo grande demais.");
  assert.equal(list[0].error, "Arquivo grande demais.");
  // A late progress event does not move a failed line.
  list = progressPending(list, 7, { phase: "processing" });
  assert.deepEqual(list[0].progress, { phase: "sending", percent: 80 });
  for (const kind of ["quota", "offline", "unavailable", "unknown"] as const)
    assert.equal(uploadFailureIsSaid(kind), true, kind);
  assert.deepEqual(dropPending(list, 7), []);
});

test("every pending line can be cancelled, and leaving the editor stops every upload", () => {
  const source = readFileSync(
    "src/features/profile/studio/studio-media-library.tsx",
    "utf8",
  );
  // One controller per file, handed to the upload.
  assert.match(source, /new AbortController\(\)/);
  assert.match(source, /controller\.signal,?\s*\)/);
  // Unmounting aborts what is still on its way.
  assert.match(
    source,
    /for \(const controller of live\.values\(\)\) controller\.abort\(\)/,
  );
  // The cancel control is labelled in the three languages, as an IconButton
  // (its label is its tooltip), with a 40px target on a touch screen.
  assert.match(source, /data-studio-upload-cancel/);
  assert.match(
    source,
    /"Cancelar envio",\s*"Cancel upload",\s*"Cancelar envío"/,
  );
  assert.match(source, /pointer-coarse:size-10/);
});
