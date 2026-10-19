/**
 * The page's side of the clip encoder: it starts the module Worker, forwards
 * progress and cancellation, and turns the worker's replies into a promise.
 * No decoding happens on this thread.
 */
import type {
  ClipEncodeOptions,
  ClipEncodeResult,
  ClipWorkerReply,
  ClipWorkerRequest,
} from "./clip-encoder-protocol";
import {
  clipCodecPair,
  type ClipCodecPair,
  type ClipEncoderSupport,
} from "./clip-plan";
import { ClipEncodeError } from "./clip-rules";

export type ClipEncoderCapabilities = ClipEncoderSupport & {
  /** What a clip with sound becomes: "vp9+opus", "h264+aac" or "none". */
  pair: ClipCodecPair | "none";
  /**
   * Whether this browser encodes clips at all. Without any audio encoder
   * (Safari before 26) a clip keeps its sound only by copying it; with no
   * video encoder, `encodeClip` accepts only an original that already meets
   * every rule.
   */
  canEncode: boolean;
};

/** The parts of a `Worker` the wrapper uses, so a test can stand in for one. */
export type ClipWorkerLike = {
  postMessage(message: ClipWorkerRequest): void;
  terminate(): void;
  addEventListener(
    type: "message" | "error" | "messageerror",
    listener: (event: MessageEvent<ClipWorkerReply>) => void,
  ): void;
};

/** Long enough for Mediabunny to cancel and close its frames, short enough not to linger. */
const ABORT_GRACE_MS = 1_000;
const SUPPORT_TIMEOUT_MS = 15_000;

function capabilities(support: ClipEncoderSupport): ClipEncoderCapabilities {
  return {
    ...support,
    pair: clipCodecPair(support),
    canEncode: support.vp9 || support.h264,
  };
}

const NO_ENCODER = capabilities({
  vp9: false,
  opus: false,
  h264: false,
  aac: false,
});

function abortReason(signal: AbortSignal): unknown {
  return (
    signal.reason ??
    new DOMException("The clip encoding was aborted.", "AbortError")
  );
}

/** Whether a rejection is the caller's own cancellation rather than a failure. */
export function isClipEncodeAbort(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

function defaultWorker(): ClipWorkerLike {
  // Written out in full so Turbopack sees the worker entry and bundles it.
  return new Worker(new URL("./clip-encoder.worker.ts", import.meta.url), {
    type: "module",
  });
}

/**
 * An encoder bound to a way of starting its worker. The app uses the exported
 * `canEncodeClips` and `encodeClip`; tests and the browser harness pass their
 * own worker.
 */
export function createClipEncoder(
  createWorker: () => ClipWorkerLike = defaultWorker,
) {
  let support: Promise<ClipEncoderCapabilities> | null = null;

  function askSupport() {
    return new Promise<ClipEncoderCapabilities>((resolve, reject) => {
      if (typeof Worker === "undefined" && createWorker === defaultWorker) {
        resolve(NO_ENCODER);
        return;
      }
      const worker = createWorker();
      const done = (settle: () => void) => {
        clearTimeout(timer);
        worker.terminate();
        settle();
      };
      const timer = setTimeout(
        () =>
          done(() =>
            reject(
              new ClipEncodeError("clip_encode_failed", "support timeout"),
            ),
          ),
        SUPPORT_TIMEOUT_MS,
      );
      worker.addEventListener("message", (event) => {
        const reply = event.data;
        if (reply?.type === "support")
          done(() => resolve(capabilities(reply.support)));
      });
      const crash = () =>
        done(() =>
          reject(new ClipEncodeError("clip_encode_failed", "worker failed")),
        );
      worker.addEventListener("error", crash);
      worker.addEventListener("messageerror", crash);
      worker.postMessage({ type: "support" });
    });
  }

  /**
   * What this browser can encode, asked once in a worker like the one that
   * will encode. A failure is not remembered, so the next call asks again.
   */
  function canEncodeClips(): Promise<ClipEncoderCapabilities> {
    support ??= askSupport().catch((error: unknown) => {
      support = null;
      throw error;
    });
    return support;
  }

  /**
   * Trims and compresses a picked video into a clip the server accepts:
   * VP9 and Opus in WebM, or H.264 and AAC in MP4, at most 60 s and
   * 7,340,032 bytes. Rejects with a `ClipEncodeError` (its `code` picks the
   * message in `clip-encoder-text.ts`) or, when `signal` aborts, with the
   * signal's reason.
   */
  function encodeClip(
    file: Blob,
    options: ClipEncodeOptions = {},
  ): Promise<ClipEncodeResult> {
    const { signal, onProgress, ...request } = options;
    if (signal?.aborted) return Promise.reject(abortReason(signal));
    return new Promise<ClipEncodeResult>((resolve, reject) => {
      let worker: ClipWorkerLike;
      try {
        worker = createWorker();
      } catch (error) {
        reject(
          new ClipEncodeError(
            "clip_encode_failed",
            error instanceof Error ? error.message : String(error),
          ),
        );
        return;
      }
      let settled = false;
      let graceTimer: ReturnType<typeof setTimeout> | undefined;
      const stop = () => {
        clearTimeout(graceTimer);
        worker.terminate();
      };
      const settle = () => {
        settled = true;
        signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        if (settled || !signal) return;
        settle();
        reject(abortReason(signal));
        worker.postMessage({ type: "abort" });
        // Mediabunny cancels and closes its frames; a stuck worker goes anyway.
        graceTimer = setTimeout(stop, ABORT_GRACE_MS);
      };
      signal?.addEventListener("abort", onAbort, { once: true });

      worker.addEventListener("message", (event) => {
        const reply = event.data;
        if (reply?.type === "aborted") {
          stop();
          return;
        }
        if (settled) return;
        if (reply?.type === "progress") {
          onProgress?.(reply.progress, reply.state);
        } else if (reply?.type === "done") {
          settle();
          stop();
          resolve(reply.result);
        } else if (reply?.type === "error") {
          settle();
          stop();
          reject(new ClipEncodeError(reply.code, reply.detail));
        }
      });
      const crash = () => {
        stop();
        if (settled) return;
        settle();
        reject(new ClipEncodeError("clip_encode_failed", "worker failed"));
      };
      worker.addEventListener("error", crash);
      worker.addEventListener("messageerror", crash);
      worker.postMessage({ type: "encode", file, options: request });
    });
  }

  return { canEncodeClips, encodeClip };
}

const clipEncoder = createClipEncoder();

export const canEncodeClips = clipEncoder.canEncodeClips;
export const encodeClip = clipEncoder.encodeClip;
