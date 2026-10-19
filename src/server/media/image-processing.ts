function positiveSetting(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}
const maxConcurrent = positiveSetting(
  process.env.IMAGE_PROCESSING_CONCURRENCY,
  1,
);
const defaultMaxQueued = positiveSetting(process.env.IMAGE_PROCESSING_QUEUE, 8);
// One clip at a time per worker: probing, remuxing and decoding a handful of
// keyframes, then screening and encoding a poster, on top of whatever image
// the worker is processing in its own slot.
const maxConcurrentClips = positiveSetting(
  process.env.CLIP_PROCESSING_CONCURRENCY,
  1,
);
const sharpConcurrency = positiveSetting(process.env.SHARP_CONCURRENCY, 2);

type Waiter = { resolve: () => void; settled: boolean };

declare global {
  // Images and clips being processed in this worker. The launcher postpones
  // recycling a worker while it is above zero (worker-guard.js, server.js).
  var uloggdImageProcessingActive: number | undefined;
}

export class ImageProcessingBusyError extends Error {
  constructor(message = "image processing queue is full") {
    super(message);
    this.name = "ImageProcessingBusyError";
  }
}

/**
 * The clip slot was taken and its queue full, or the wait ran out. A kind
 * of ImageProcessingBusyError, so a route that answers 503 busy for one
 * answers it for the other.
 */
export class ClipProcessingBusyError extends ImageProcessingBusyError {
  constructor() {
    super("clip processing queue is full");
    this.name = "ClipProcessingBusyError";
  }
}

export type ImageSlotOptions = {
  timeoutMs?: number;
  maxQueued?: number;
};

/**
 * A counting semaphore for one kind of work: at most `limit` holders, then
 * a bounded queue of waiters, each of which may give up after a timeout
 * without taking a slot with it.
 */
function slotPool(limit: number, defaultQueue: number, busy: () => Error) {
  let active = 0;
  const waiting: Waiter[] = [];
  function handOff() {
    while (waiting.length > 0) {
      const next = waiting.shift();
      if (next && !next.settled) {
        next.settled = true;
        next.resolve();
        return true;
      }
    }
    return false;
  }
  async function acquire({
    timeoutMs,
    maxQueued = defaultQueue,
  }: ImageSlotOptions = {}): Promise<() => void> {
    if (active < limit) {
      active += 1;
    } else if (waiting.length >= maxQueued) {
      throw busy();
    } else {
      await new Promise<void>((resolve, reject) => {
        const waiter: Waiter = { settled: false, resolve };
        waiting.push(waiter);
        if (timeoutMs === undefined) return;
        const timer = setTimeout(() => {
          if (waiter.settled) return;
          waiter.settled = true;
          const index = waiting.indexOf(waiter);
          if (index !== -1) waiting.splice(index, 1);
          reject(busy());
        }, timeoutMs);
        waiter.resolve = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
    publish();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (!handOff()) active -= 1;
      publish();
    };
  }
  return { acquire, active: () => active };
}

const images = slotPool(
  maxConcurrent,
  defaultMaxQueued,
  () => new ImageProcessingBusyError(),
);
const clips = slotPool(
  maxConcurrentClips,
  0,
  () => new ClipProcessingBusyError(),
);

function publish() {
  globalThis.uloggdImageProcessingActive = images.active() + clips.active();
}

export function acquireImageSlot(options?: ImageSlotOptions) {
  return images.acquire(options);
}

/**
 * The worker's clip slot (CLIP_PROCESSING_CONCURRENCY, default one). Its
 * queue is empty unless the caller asks for one: a clip that finds the
 * slot taken is answered 503 busy, and the browser tries again.
 */
export function acquireClipSlot(options?: ImageSlotOptions) {
  return clips.acquire(options);
}

let configured = false;

export async function loadSharp() {
  const { default: sharp } = await import("sharp");
  if (!configured) {
    configured = true;
    sharp.concurrency(sharpConcurrency);
    sharp.cache(false);
  }
  return sharp;
}
