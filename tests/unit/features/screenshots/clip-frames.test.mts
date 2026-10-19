import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createFrameGrabber } from "@/features/screenshots/components/clip-frames.ts";

/**
 * The trim editor's stills, with a stand-in for the hidden video: a grabber
 * removed while its video loads or seeks lets go at once, so the page's
 * filmstrips, made one at a time, do not wait out its timeouts.
 */

class FakeVideo extends EventTarget {
  muted = false;
  playsInline = false;
  preload = "";
  src = "";
  readyState = 0;
  videoWidth = 320;
  videoHeight = 180;
  /** Whether a seek answers; a video that never does stands for a slow one. */
  answersSeeks = false;
  private time = 0;
  get currentTime() {
    return this.time;
  }
  set currentTime(value: number) {
    this.time = value;
    if (this.answersSeeks)
      queueMicrotask(() => this.dispatchEvent(new Event("seeked")));
  }
  removeAttribute(name: string) {
    if (name === "src") this.src = "";
  }
  load() {}
  /** What a browser does once the first frame is there. */
  loaded() {
    this.readyState = 2;
    this.dispatchEvent(new Event("loadeddata"));
  }
}

const videos: FakeVideo[] = [];
const fakeDocument = {
  createElement(tag: string) {
    if (tag === "video") {
      const video = new FakeVideo();
      videos.push(video);
      return video;
    }
    return {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage() {} }),
      toBlob: (done: (blob: Blob | null) => void) =>
        done(new Blob(["still"], { type: "image/jpeg" })),
    };
  },
};
const realDocument = Object.getOwnPropertyDescriptor(globalThis, "document");

beforeEach(() => {
  Object.defineProperty(globalThis, "document", {
    value: fakeDocument,
    configurable: true,
    writable: true,
  });
  // Mocked, so a timeout left running would only fire on a tick, and a
  // promise that settles here settled without one.
  mock.timers.enable({ apis: ["setTimeout"] });
});

afterEach(() => {
  mock.timers.reset();
  videos.length = 0;
  if (realDocument) Object.defineProperty(globalThis, "document", realDocument);
  else delete (globalThis as { document?: unknown }).document;
});

/** Lets every pending callback and promise turn run, without moving time. */
async function settle() {
  for (let turn = 0; turn < 20; turn += 1)
    await new Promise<void>((resolve) => setImmediate(resolve));
}

function watch<T>(promise: Promise<T>) {
  const seen: { done: boolean; value?: T } = { done: false };
  void promise.then((value) => {
    seen.done = true;
    seen.value = value;
  });
  return seen;
}

test("a grabber removed before its video loads ends its filmstrip at once, and the next one starts", async () => {
  const first = createFrameGrabber("blob:first");
  const firstStrip = watch(first.strip([0, 1_000, 2_000], 160));
  await settle();
  assert.equal(firstStrip.done, false, "waits for the video to load");

  first.dispose();
  await settle();
  // Without a tick: no ten-second wait for a video that will never load.
  assert.equal(firstStrip.done, true);
  assert.deepEqual(firstStrip.value, [null]);

  const second = createFrameGrabber("blob:second");
  const video = videos[1];
  video.answersSeeks = true;
  video.loaded();
  const frames: (string | null)[] = [];
  const secondStrip = watch(
    second.strip([0, 500], 160, (_, address) => frames.push(address)),
  );
  await settle();
  assert.equal(secondStrip.done, true, "the page's queue is free again");
  assert.equal(frames.length, 2);
  for (const address of frames) assert.match(address ?? "", /^blob:/);
  second.dispose();
});

test("a grabber removed in the middle of a seek lets go of it at once", async () => {
  const grabber = createFrameGrabber("blob:seeking");
  videos[0].loaded();
  const strip = watch(grabber.strip([0, 1_000], 160));
  const grab = watch(grabber.grab(500, 320));
  await settle();
  assert.equal(strip.done, false, "the seek has not answered");

  grabber.dispose();
  await settle();
  assert.equal(strip.done, true);
  assert.deepEqual(strip.value, [null]);
  assert.equal(grab.done, true);
  assert.equal(grab.value, null);

  // Nothing of it is left to fire later.
  mock.timers.tick(60_000);
  await settle();

  // And a grab asked after it is gone answers at once, with nothing.
  const late = watch(grabber.grab(0, 160));
  await settle();
  assert.equal(late.done, true);
  assert.equal(late.value, null);
});

test("a video that loads and seeks gives a still for each time", async () => {
  const grabber = createFrameGrabber("blob:fine");
  const video = videos[0];
  video.answersSeeks = true;
  video.loaded();
  const strip = watch(grabber.strip([0, 1_000, 2_000], 160));
  await settle();
  assert.equal(strip.done, true);
  assert.equal(strip.value?.length, 3);
  for (const address of strip.value ?? [])
    assert.match(address ?? "", /^blob:/);
  grabber.dispose();
});
