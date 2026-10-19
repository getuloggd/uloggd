import assert from "node:assert/strict";
import test, { mock } from "node:test";
import {
  createClipEncoder,
  isClipEncodeAbort,
  type ClipWorkerLike,
} from "@/features/media/clip-encoder/clip-encoder";
import type {
  ClipEncodeResult,
  ClipWorkerReply,
  ClipWorkerRequest,
} from "@/features/media/clip-encoder/clip-encoder-protocol";
import { ClipEncodeError } from "@/features/media/clip-encoder/clip-rules";

/**
 * The page's side of the encoder, against a stand-in for its Worker: progress
 * comes through, a cancellation rejects at once and the worker is told to stop
 * and then terminated, and every way the worker can end is turned into a
 * settled promise with a code the form can word.
 */

type Listener = (event: MessageEvent<ClipWorkerReply>) => void;

class FakeWorker implements ClipWorkerLike {
  posted: ClipWorkerRequest[] = [];
  terminated = 0;
  listeners: Record<string, Listener[]> = {};
  onPost?: (request: ClipWorkerRequest) => void;

  postMessage(message: ClipWorkerRequest) {
    this.posted.push(message);
    this.onPost?.(message);
  }

  terminate() {
    this.terminated += 1;
  }

  addEventListener(type: string, listener: Listener) {
    (this.listeners[type] ??= []).push(listener);
  }

  reply(data: ClipWorkerReply) {
    for (const listener of this.listeners.message ?? [])
      listener({ data } as MessageEvent<ClipWorkerReply>);
  }

  crash(type: "error" | "messageerror" = "error") {
    for (const listener of this.listeners[type] ?? [])
      listener({} as MessageEvent<ClipWorkerReply>);
  }
}

function encoderWith() {
  const workers: FakeWorker[] = [];
  const encoder = createClipEncoder(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  return { encoder, workers };
}

const file = new Blob(["not really a video"], { type: "video/mp4" });

const result: ClipEncodeResult = {
  blob: new Blob(["clip"], { type: "video/webm" }),
  container: "webm",
  videoCodec: "vp9",
  audioCodec: "opus",
  width: 1280,
  height: 720,
  durationMs: 20_020,
  frameRate: 30,
  posterMs: 10_000,
  attempts: 1,
  elapsedMs: 4_000,
};

test("the file and the options go to the worker; progress comes back; the result resolves and the worker goes", async () => {
  const { encoder, workers } = encoderWith();
  const progress: [number, string][] = [];
  const pending = encoder.encodeClip(file, {
    startMs: 1_000,
    endMs: 21_000,
    removeAudio: true,
    posterMs: 5_000,
    onProgress: (value, state) => progress.push([value, state]),
  });
  const [worker] = workers;
  assert.deepEqual(worker.posted, [
    {
      type: "encode",
      file,
      options: {
        startMs: 1_000,
        endMs: 21_000,
        removeAudio: true,
        posterMs: 5_000,
      },
    },
  ]);
  worker.reply({ type: "progress", progress: 0, state: "reading" });
  worker.reply({ type: "progress", progress: 0.5, state: "encoding" });
  worker.reply({ type: "done", result });
  assert.equal(await pending, result);
  assert.deepEqual(progress, [
    [0, "reading"],
    [0.5, "encoding"],
  ]);
  assert.equal(worker.terminated, 1);
});

test("an abort mid-way rejects at once, asks the worker to cancel, and terminates it when it has", async () => {
  const { encoder, workers } = encoderWith();
  const controller = new AbortController();
  let progressed = 0;
  const pending = encoder.encodeClip(file, {
    signal: controller.signal,
    onProgress: () => (progressed += 1),
  });
  const [worker] = workers;
  worker.reply({ type: "progress", progress: 0.3, state: "encoding" });
  controller.abort();
  await assert.rejects(pending, (error: unknown) => {
    assert.ok(isClipEncodeAbort(error));
    assert.equal((error as DOMException).name, "AbortError");
    return true;
  });
  assert.deepEqual(worker.posted.at(-1), { type: "abort" });
  assert.equal(worker.terminated, 0);
  // Late progress from the cancelling worker reaches nobody.
  worker.reply({ type: "progress", progress: 0.31, state: "encoding" });
  assert.equal(progressed, 1);
  worker.reply({ type: "aborted" });
  assert.equal(worker.terminated, 1);
});

test("a worker that never confirms the abort is terminated after a second", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { encoder, workers } = encoderWith();
  const controller = new AbortController();
  const pending = encoder.encodeClip(file, { signal: controller.signal });
  controller.abort(new DOMException("closed the dialog", "AbortError"));
  await assert.rejects(pending, /closed the dialog/);
  const [worker] = workers;
  assert.equal(worker.terminated, 0);
  t.mock.timers.tick(999);
  assert.equal(worker.terminated, 0);
  t.mock.timers.tick(1);
  assert.equal(worker.terminated, 1);
});

test("an already aborted signal rejects with its reason and starts no worker", async () => {
  const { encoder, workers } = encoderWith();
  const controller = new AbortController();
  const reason = new DOMException("gone", "AbortError");
  controller.abort(reason);
  await assert.rejects(
    encoder.encodeClip(file, { signal: controller.signal }),
    (error) => error === reason,
  );
  assert.equal(workers.length, 0);
});

test("an abort after the result changes nothing", async () => {
  const { encoder, workers } = encoderWith();
  const controller = new AbortController();
  const pending = encoder.encodeClip(file, { signal: controller.signal });
  workers[0].reply({ type: "done", result });
  assert.equal(await pending, result);
  controller.abort();
  assert.deepEqual(
    workers[0].posted.map((request) => request.type),
    ["encode"],
  );
  assert.equal(workers[0].terminated, 1);
});

test("the worker's refusal becomes a ClipEncodeError with its code", async () => {
  const { encoder, workers } = encoderWith();
  const pending = encoder.encodeClip(file);
  workers[0].reply({
    type: "error",
    code: "clip_too_large",
    detail: "7400000 bytes after 2 passes",
  });
  await assert.rejects(pending, (error: unknown) => {
    assert.ok(error instanceof ClipEncodeError);
    assert.equal(error.code, "clip_too_large");
    assert.equal(error.detail, "7400000 bytes after 2 passes");
    assert.equal(isClipEncodeAbort(error), false);
    return true;
  });
  assert.equal(workers[0].terminated, 1);
});

test("a worker that crashes or cannot start fails as clip_encode_failed", async () => {
  for (const kind of ["error", "messageerror"] as const) {
    const { encoder, workers } = encoderWith();
    const pending = encoder.encodeClip(file);
    workers[0].crash(kind);
    await assert.rejects(
      pending,
      (error: unknown) =>
        error instanceof ClipEncodeError && error.code === "clip_encode_failed",
    );
    assert.equal(workers[0].terminated, 1);
  }
  const broken = createClipEncoder(() => {
    throw new Error("Worker is not defined");
  });
  await assert.rejects(
    broken.encodeClip(file),
    /clip_encode_failed: Worker is not defined/,
  );
});

test("canEncodeClips asks one worker once, and derives the pair and whether anything encodes", async () => {
  const { encoder, workers } = encoderWith();
  const first = encoder.canEncodeClips();
  const second = encoder.canEncodeClips();
  assert.equal(workers.length, 1);
  assert.deepEqual(workers[0].posted, [{ type: "support" }]);
  workers[0].reply({
    type: "support",
    support: { vp9: true, h264: true, opus: false, aac: false },
  });
  const capabilities = await first;
  assert.equal(await second, capabilities);
  assert.deepEqual(capabilities, {
    vp9: true,
    h264: true,
    opus: false,
    aac: false,
    pair: "none",
    canEncode: true,
  });
  assert.equal(workers[0].terminated, 1);
  assert.equal(await encoder.canEncodeClips(), capabilities);
  assert.equal(workers.length, 1);
});

test("a failed support check is not remembered", async () => {
  const { encoder, workers } = encoderWith();
  const first = encoder.canEncodeClips();
  workers[0].crash();
  await assert.rejects(
    first,
    (error: unknown) => error instanceof ClipEncodeError,
  );
  const second = encoder.canEncodeClips();
  assert.equal(workers.length, 2);
  workers[1].reply({
    type: "support",
    support: { vp9: true, h264: true, opus: true, aac: true },
  });
  assert.equal((await second).pair, "vp9+opus");
});

test("a support check that never answers gives up after 15 s", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { encoder, workers } = encoderWith();
    const pending = encoder.canEncodeClips();
    mock.timers.tick(15_000);
    await assert.rejects(pending, /support timeout/);
    assert.equal(workers[0].terminated, 1);
  } finally {
    mock.timers.reset();
  }
});
