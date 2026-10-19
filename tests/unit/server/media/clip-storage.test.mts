import assert from "node:assert/strict";
import test from "node:test";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import {
  getMediaUrl,
  mediaStorageKey,
  MEDIA_KEY,
  ownsMedia,
} from "@/features/media/media-url.ts";
import {
  createBlobStore,
  MEDIA_CONTENT_TYPES,
  newMediaKey,
  OWN_MEDIA_PREFIX,
  type BlobTransport,
  type RetainMedia,
  type StoredClipInput,
} from "@/integrations/square/blob-storage-core.ts";

/**
 * Where a clip's files live: `clips/<owner>/<uuid>` with three separate
 * random names, the video's extension accepted under `clips/` only, and
 * the three stored together or not at all.
 */
const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const uuid = "33333333-3333-4333-8333-333333333333";

test("clip keys: the video, poster and thumbnail under clips/, owned and resolvable", () => {
  for (const extension of ["webm", "mp4", "avif", "webp"] as const) {
    const key = newMediaKey("clip", owner, extension);
    assert.match(
      key,
      new RegExp(`^clips/${owner}/[0-9a-f-]{36}\\.${extension}$`),
    );
    assert.ok(MEDIA_KEY.test(key));
    assert.ok(OWN_MEDIA_PREFIX.test(key));
    assert.equal(ownsMedia(key, owner), true);
    assert.equal(ownsMedia(key, other), false);
    assert.equal(mediaStorageKey(getMediaUrl(key)), key);
  }
  assert.notEqual(
    newMediaKey("clip", owner, "webm"),
    newMediaKey("clip", owner, "webm"),
  );
});

test("a video extension exists under clips/ only", () => {
  for (const prefix of [
    "avatars",
    "banners",
    "screenshots",
    "journal",
    "layout",
  ]) {
    for (const extension of ["webm", "mp4"]) {
      assert.equal(
        MEDIA_KEY.test(`${prefix}/${owner}/${uuid}.${extension}`),
        false,
      );
      assert.equal(
        mediaStorageKey(`${prefix}/${owner}/${uuid}.${extension}`),
        null,
      );
    }
    assert.equal(MEDIA_KEY.test(`${prefix}/${owner}/${uuid}.avif`), true);
  }
  assert.throws(
    () => newMediaKey("screenshot", owner, "webm"),
    /invalid media key/,
  );
  assert.throws(() => newMediaKey("avatar", owner, "mp4"), /invalid media key/);
  for (const key of [
    `clips/${owner}/${uuid}.mov`,
    `clips/${owner}/${uuid}.webm.avif.exe`,
    `clips/../${owner}/${uuid}.webm`,
    `clip/${owner}/${uuid}.webm`,
  ])
    assert.equal(MEDIA_KEY.test(key), false, key);
});

function recording(
  fail?: (command: PutObjectCommand) => boolean,
  options: { refuseDeletes?: boolean; retain?: RetainMedia } = {},
) {
  const commands: Array<PutObjectCommand | DeleteObjectCommand> = [];
  const transport = {
    send: async (command: PutObjectCommand | DeleteObjectCommand) => {
      commands.push(command);
      if (command instanceof PutObjectCommand && fail?.(command))
        throw new Error("timeout");
      if (command instanceof DeleteObjectCommand && options.refuseDeletes)
        throw new Error("blob unavailable");
      return {};
    },
  } as unknown as BlobTransport;
  return {
    commands,
    store: createBlobStore(transport, "public", options.retain),
  };
}

const clip: StoredClipInput = {
  video: {
    buffer: Buffer.from("video"),
    extension: "webm",
    contentType: "video/webm",
    optimizedBytes: 5,
  },
  poster: {
    buffer: Buffer.from("poster"),
    extension: "avif",
    contentType: "image/avif",
    optimizedBytes: 6,
  },
  thumbnail: {
    buffer: Buffer.from("thumb"),
    extension: "webp",
    contentType: "image/webp",
    optimizedBytes: 5,
  },
};

test("a clip's three files are published like pictures: typed, immutable, never overwritten", async () => {
  const { commands, store } = recording();
  const stored = await store.uploadClip(clip, owner);
  const puts = commands as PutObjectCommand[];
  assert.equal(puts.length, 3);
  assert.deepEqual(
    puts.map((put) => put.input.ContentType),
    ["video/webm", "image/avif", "image/webp"],
  );
  for (const put of puts) {
    assert.equal(put.input.Bucket, "public");
    assert.equal(put.input.CacheControl, "public, max-age=31536000, immutable");
    assert.equal(put.input.IfNoneMatch, "*");
    assert.match(String(put.input.Key), new RegExp(`^clips/${owner}/`));
  }
  assert.deepEqual(
    [stored.video.key, stored.poster.key, stored.thumbnail.key],
    puts.map((put) => put.input.Key),
  );
  assert.match(stored.video.key, /\.webm$/);
  assert.match(stored.poster.key, /\.avif$/);
  assert.match(stored.thumbnail.key, /\.webp$/);
  assert.equal(stored.video.url, getMediaUrl(stored.video.key));
  assert.equal(MEDIA_CONTENT_TYPES.mp4, "video/mp4");
});

test("a clip is stored whole or not at all", async () => {
  const { commands, store } = recording((put) =>
    String(put.input.Key).endsWith(".avif"),
  );
  await assert.rejects(store.uploadClip(clip, owner), /timeout/);
  const puts = commands.filter(
    (command) => command instanceof PutObjectCommand,
  );
  const deletes = commands
    .filter((command) => command instanceof DeleteObjectCommand)
    .map((command) => command.input.Key)
    .sort();
  assert.equal(puts.length, 3);
  // The failed poster compensated itself; the video and the thumbnail that
  // were stored are deleted too.
  assert.deepEqual(deletes, puts.map((put) => put.input.Key).sort());
});

test("a clip whose compensating deletes fail too leaves every key it stored in the queue", async () => {
  const queue: Array<[string, string]> = [];
  const { commands, store } = recording(
    (put) => String(put.input.Key).endsWith(".avif"),
    {
      refuseDeletes: true,
      retain: async (key, queuedOwner) => {
        queue.push([key, queuedOwner]);
      },
    },
  );
  // The poster, the second of the three, fails: the answer is still its
  // error, all or none, whatever the deletes do.
  await assert.rejects(store.uploadClip(clip, owner), /^Error: timeout$/);
  const puts = commands
    .filter((command) => command instanceof PutObjectCommand)
    .map((command) => String(command.input.Key));
  const deletes = commands
    .filter((command) => command instanceof DeleteObjectCommand)
    .map((command) => String(command.input.Key));
  assert.equal(puts.length, 3);
  assert.deepEqual(deletes.sort(), [...puts].sort());
  // The video and the thumbnail that were stored, and the poster that may
  // have been accepted before its timeout, wait for drainMediaCleanup.
  assert.deepEqual(
    queue.sort(),
    puts.map((key) => [key, owner] as [string, string]).sort(),
  );
});

test("a clip whose compensating deletes succeed, or that is stored whole, queues nothing", async () => {
  for (const fail of [
    (put: PutObjectCommand) => String(put.input.Key).endsWith(".avif"),
    undefined,
  ]) {
    const queue: string[] = [];
    const { commands, store } = recording(fail, {
      retain: async (key) => {
        queue.push(key);
      },
    });
    if (fail) await assert.rejects(store.uploadClip(clip, owner), /timeout/);
    else await store.uploadClip(clip, owner);
    assert.deepEqual(queue, []);
    // A stored clip sends its three files and nothing else.
    if (!fail)
      assert.ok(
        commands.every((command) => command instanceof PutObjectCommand),
      );
  }
});

test("a queue that fails too logs the orphan and keeps the upload's own error", async () => {
  const logged: unknown[][] = [];
  const error = console.error;
  console.error = (...args: unknown[]) => void logged.push(args);
  try {
    const { commands, store } = recording(
      (put) => String(put.input.Key).endsWith(".webp"),
      {
        refuseDeletes: true,
        retain: async () => {
          throw new Error("database unavailable");
        },
      },
    );
    await assert.rejects(store.uploadClip(clip, owner), /^Error: timeout$/);
    const puts = commands
      .filter((command) => command instanceof PutObjectCommand)
      .map((command) => String(command.input.Key));
    assert.deepEqual(
      logged
        .filter(([event]) => event === "media.upload.orphan")
        .map(([, detail]) => (detail as { key: string }).key)
        .sort(),
      [...puts].sort(),
    );
  } finally {
    console.error = error;
  }
});

test("an extension and a type that disagree are refused before anything is sent", async () => {
  const { commands, store } = recording();
  await assert.rejects(
    store.upload({ ...clip.video, contentType: "video/mp4" }, owner, "clip"),
    /does not match/,
  );
  assert.equal(commands.length, 0);
});
