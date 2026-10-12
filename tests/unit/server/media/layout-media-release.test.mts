import assert from "node:assert/strict";
import test from "node:test";
import { releaseStaleLayoutMedia } from "@/server/media/layout-media-release.ts";

const db = (
  answer: () => Promise<{ rows: { released?: unknown }[] }>,
  calls: string[] = [],
) => ({
  calls,
  query: async (text: string) => {
    calls.push(text);
    return answer();
  },
});

test("the daily release calls the backend function and reports the count", async () => {
  const fake = db(async () => ({ rows: [{ released: 3 }] }));
  assert.equal(await releaseStaleLayoutMedia(fake), 3);
  assert.deepEqual(fake.calls, [
    "select public.release_stale_layout_media() as released",
  ]);
});

test("a replica running ahead of the migration skips the turn instead of failing", async () => {
  const fake = db(async () => {
    throw Object.assign(new Error("function does not exist"), {
      code: "42883",
    });
  });
  assert.equal(await releaseStaleLayoutMedia(fake), null);
});

test("any other database failure still reaches the worker", async () => {
  const fake = db(async () => {
    throw Object.assign(new Error("connection lost"), { code: "57P01" });
  });
  await assert.rejects(releaseStaleLayoutMedia(fake), /connection lost/);
});
