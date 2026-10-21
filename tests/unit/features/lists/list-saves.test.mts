import assert from "node:assert/strict";
import test from "node:test";
import {
  isListSaving,
  queueListSave,
  whenListSaved,
} from "@/features/lists/list-saves.ts";

/**
 * A list's writes on their way (`list-saves.ts`): the tierlist editor's
 * saves, the one leaving it sends, and what reads the list back after them.
 */

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

test("writes to one list go one after another, and the reads wait for all of them", async () => {
  const order: string[] = [];
  const first = deferred();
  const one = queueListSave("list-a", async () => {
    order.push("first starts");
    await first.promise;
    order.push("first ends");
    return 1;
  });
  const two = queueListSave("list-a", async () => {
    order.push("second starts");
    return 2;
  });
  let read = false;
  const waiting = whenListSaved("list-a").then(() => {
    read = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 5));
  // A whole board's save landing after a newer one would undo it.
  assert.deepEqual(order, ["first starts"]);
  assert.equal(isListSaving("list-a"), true);
  assert.equal(read, false);
  first.resolve();
  assert.equal(await one, 1);
  assert.equal(await two, 2);
  await waiting;
  assert.deepEqual(order, ["first starts", "first ends", "second starts"]);
  assert.equal(read, true);
  assert.equal(isListSaving("list-a"), false);
});

test("a failed write still lets the next one go and the reads through", async () => {
  const failed = queueListSave("list-b", async () => {
    throw new Error("offline");
  });
  const next = queueListSave("list-b", async () => "sent");
  await assert.rejects(failed, /offline/);
  assert.equal(await next, "sent");
  await whenListSaved("list-b");
  assert.equal(isListSaving("list-b"), false);
});

test("another list's writes do not hold this one's reads", async () => {
  const held = deferred();
  void queueListSave("list-c", () => held.promise);
  assert.equal(isListSaving("list-d"), false);
  await whenListSaved("list-d");
  held.resolve();
  await whenListSaved("list-c");
  assert.equal(isListSaving("list-c"), false);
});
