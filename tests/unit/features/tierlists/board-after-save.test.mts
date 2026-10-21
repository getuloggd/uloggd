import assert from "node:assert/strict";
import test from "node:test";
import { api } from "@/shared/api/api-client.ts";
import {
  isListSaving,
  queueListSave,
  whenListSaved,
} from "@/features/lists/list-saves.ts";
import { boardTiersPath } from "@/features/tierlists/components/tierlist-modes.tsx";

/**
 * Back on the board after a change sent on leaving the editor, the order
 * the phone spec caught (list-stats.spec.ts, "a change made just before
 * going back to the board is saved", one run in three): the board's first
 * read and the save start together, the save lands first, and the read the
 * board makes after it, at the same address, joined the first one still
 * on its way (`api.get` shares a read in flight) and kept the old board.
 */
test("the board's read after a save is a request of its own, sent after the save has landed", async (t) => {
  const answers: { url: string; resolve: (label: string) => void }[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    (url: string) =>
      new Promise<Response>((resolve) => {
        answers.push({
          url,
          resolve: (label) =>
            resolve(
              new Response(JSON.stringify({ data: { label } }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
              }),
            ),
        });
      }),
  );

  const listId = "board-after-save";
  // The switch: the save leaving the editor sends, then the board's read.
  let land!: () => void;
  const saved = queueListSave(
    listId,
    () => new Promise<void>((resolve) => (land = resolve)),
  );
  const first = api.get<{ data: { label: string } }>(
    boardTiersPath(listId, 1, false),
  );
  assert.equal(isListSaving(listId), true);
  assert.equal(answers.length, 1);

  // The save lands while the first read is still on its way.
  await new Promise((resolve) => setImmediate(resolve));
  land();
  await saved;
  await whenListSaved(listId);
  assert.equal(isListSaving(listId), false);

  // Asked again at the same address, the read is the first one.
  const sameAddress = api.get<{ data: { label: string } }>(
    boardTiersPath(listId, 1, false),
  );
  assert.equal(
    answers.length,
    1,
    "the same address joined the read on its way",
  );

  // At the address after the save, it is a request of its own.
  const afterSave = api.get<{ data: { label: string } }>(
    boardTiersPath(listId, 1, true),
  );
  assert.equal(answers.length, 2);
  assert.notEqual(answers[0].url, answers[1].url);

  answers[0].resolve("S");
  answers[1].resolve("Guardada");
  assert.equal((await first).data.label, "S");
  assert.equal((await sameAddress).data.label, "S");
  assert.equal((await afterSave).data.label, "Guardada");
});

test("the board's addresses differ by visit and by the save, and read the board alone", () => {
  assert.equal(boardTiersPath("l", 2, false), "/lists/l/tiers?pool=0&visit=2");
  assert.equal(
    boardTiersPath("l", 2, true),
    "/lists/l/tiers?pool=0&visit=2&saved=1",
  );
  assert.notEqual(boardTiersPath("l", 2, true), boardTiersPath("l", 3, true));
});
