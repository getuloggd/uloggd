import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import {
  createBlobStore,
  type BlobTransport,
} from "@/integrations/square/blob-storage-core.ts";

/**
 * An upload that fails deletes what it may have stored, and a delete that
 * fails too leaves its key in media_delete_queue, where drainMediaCleanup
 * and `npm run media:cleanup` retry it, instead of in Blob for good. The
 * store's own rules run in this process; square-blob.ts, which binds them to
 * the queue, runs for real in a child process (see the probe) with only the
 * database pool replaced.
 */
const owner = "11111111-1111-4111-8111-111111111111";
const picture = {
  buffer: Buffer.from("picture"),
  extension: "avif" as const,
  contentType: "image/avif" as const,
  optimizedBytes: 7,
};

function refusing(refuse: { puts?: boolean; deletes?: boolean }) {
  const commands: unknown[] = [];
  const transport = {
    send: async (command: unknown) => {
      commands.push(command);
      if (command instanceof PutObjectCommand && refuse.puts)
        throw new Error("timeout");
      if (command instanceof DeleteObjectCommand && refuse.deletes)
        throw new Error("blob unavailable");
      return {};
    },
  } as unknown as BlobTransport;
  return { commands, transport };
}

test("a picture whose upload and compensating delete both fail leaves its key in the queue", async () => {
  const queue: Array<[string, string]> = [];
  const { commands, transport } = refusing({ puts: true, deletes: true });
  const store = createBlobStore(transport, "public", async (key, of) => {
    queue.push([key, of]);
  });
  await assert.rejects(
    store.upload(picture, owner, "screenshot"),
    /^Error: timeout$/,
  );
  const put = commands[0] as PutObjectCommand;
  assert.ok(commands[1] instanceof DeleteObjectCommand);
  assert.deepEqual(queue, [[put.input.Key, owner]]);
});

test("a stored picture, or one whose compensating delete succeeds, queues nothing", async () => {
  for (const refuse of [{}, { puts: true }]) {
    const queue: string[] = [];
    const { commands, transport } = refusing(refuse);
    const store = createBlobStore(transport, "public", async (key) => {
      queue.push(key);
    });
    if (refuse.puts)
      await assert.rejects(store.upload(picture, owner, "screenshot"));
    else {
      await store.upload(picture, owner, "screenshot");
      // A stored picture sends one request, the put.
      assert.equal(commands.length, 1);
    }
    assert.deepEqual(queue, []);
  }
});

type Answer = {
  error: string | null;
  puts: string[];
  deletes: string[];
  calls: { sql: string; values: unknown[] }[];
  orphans: string[];
};
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/square-blob-queue-probe.mts",
);
let probed: Promise<{ owner: string; answers: Record<string, Answer> }>;
function probe() {
  probed ??= run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
    ],
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}
async function answer(name: string) {
  const found = (await probe()).answers[name];
  assert.ok(found, `the probe did not run ${name}`);
  return found;
}
const QUEUE_INSERT =
  /^insert into public\.media_delete_queue\(storage_key,profile_id\) values\(\$1,\$2\) on conflict\(storage_key\) do nothing$/;

test("uploadClip: a failed second file whose compensating deletes fail leaves every key in media_delete_queue", async () => {
  const found = await answer("clipDeletesFail");
  assert.equal(found.error, "Error: timeout");
  assert.equal(found.puts.length, 3);
  assert.deepEqual([...found.deletes].sort(), [...found.puts].sort());
  for (const call of found.calls) assert.match(call.sql, QUEUE_INSERT);
  assert.deepEqual(
    found.calls.map((call) => call.values).sort(),
    found.puts.map((key) => [key, owner]).sort(),
  );
  assert.deepEqual(found.orphans, []);
});

test("uploadImage: a failed upload whose compensating delete fails leaves its key in media_delete_queue", async () => {
  const found = await answer("pictureDeleteFails");
  assert.equal(found.error, "Error: timeout");
  assert.equal(found.puts.length, 1);
  assert.deepEqual(found.deletes, found.puts);
  assert.equal(found.calls.length, 1);
  assert.match(found.calls[0].sql, QUEUE_INSERT);
  assert.deepEqual(found.calls[0].values, [found.puts[0], owner]);
  assert.deepEqual(found.orphans, []);
});

test("a stored upload, and a rollback Blob accepted, never reach the database", async () => {
  for (const name of ["clipStored", "pictureStored", "clipRolledBack"]) {
    const found = await answer(name);
    assert.deepEqual(found.calls, [], name);
    assert.deepEqual(found.orphans, [], name);
  }
  assert.equal((await answer("clipStored")).error, null);
  assert.deepEqual((await answer("clipStored")).deletes, []);
  assert.equal((await answer("pictureStored")).error, null);
  assert.deepEqual((await answer("pictureStored")).deletes, []);
  const rolledBack = await answer("clipRolledBack");
  assert.equal(rolledBack.error, "Error: timeout");
  assert.deepEqual([...rolledBack.deletes].sort(), [...rolledBack.puts].sort());
});

test("a queue that is down too keeps the upload's error and logs each orphan", async () => {
  const found = await answer("clipQueueDown");
  assert.equal(found.error, "Error: timeout");
  assert.equal(found.calls.length, 3);
  assert.deepEqual([...found.orphans].sort(), [...found.puts].sort());
});
