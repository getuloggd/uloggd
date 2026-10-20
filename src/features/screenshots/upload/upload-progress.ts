import type { ClipEncodeState } from "@/features/media/clip-encoder/clip-encoder-protocol";
import type { GalleryItem } from "@/features/screenshots/components/gallery-upload-model";

/**
 * How far an upload has gone, in numbers: one bar per item across all its
 * phases, the batch's bar and bytes, and the rate and time left while bytes
 * go out. Pure, so the arithmetic and the smoothing are replayed by unit
 * tests without a browser; `upload-text.ts` says them in three languages.
 *
 * An item's bar never starts over between phases. A clip fills its first
 * half while this browser compresses it and its second half while it is
 * sent; a shot is sent across the whole bar. Once every byte is with the
 * server, the bar has no number any more: the server's work (checking,
 * converting, storing) reports nothing, so it is drawn as working, not as a
 * share.
 */

/** Where a clip's bar turns from compressing to sending. */
export const CLIP_COMPRESS_SHARE = 0.5;

/**
 * Of the compressing half, what the encoder's first pass fills. A second
 * pass (the result was over 7 MB, or the other codec after a failure)
 * restarts the encoder's own count, so it fills only what is left rather
 * than taking the bar back.
 */
export const FIRST_PASS_SHARE = 0.85;

/**
 * Where the batch counts an item the server is still working on, and the
 * most it counts one still being sent: the batch's bar never reads full
 * before an item is published, and never moves back when the last bytes
 * give way to the server's work.
 */
export const PROCESSING_SHARE = 0.98;

/** The last stretch: this much of the bytes sent... */
export const NEAR_END_SHARE = 0.9;
/** ...or, past half of them, this few seconds left. */
export const NEAR_END_SECONDS = 5;

/** Samples closer together than this are one sample. */
export const RATE_SAMPLE_MS = 250;
/** A new sample's weight in the smoothed rate. */
export const RATE_WEIGHT = 0.3;
/** A new estimate's weight in the time left as shown. */
export const SHOWN_WEIGHT = 0.3;
/** The time left is shown only after this long sending... */
export const STABLE_AFTER_MS = 2_000;
/** ...and this many samples. */
export const STABLE_SAMPLES = 4;
/**
 * The most of one gap between counts that the time shown counts down by.
 * The browser sends no count while no bytes move, so the first one after a
 * stall comes a minute later: counted in full, it would take a minute off
 * the time shown at once, and the next counts would throw it back up.
 */
export const COUNTED_GAP_MS = 1_000;
/** No count for this long while sending: the time left is not said. */
export const QUIET_AFTER_MS = 3_000;

const clamp01 = (value: number) =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

/**
 * How much of its compressing share a clip has filled: nothing while the
 * file is read, the first pass across most of it, a second pass across the
 * rest, all of it while the result is checked.
 */
export function compressFraction(state: ClipEncodeState, progress: number) {
  const share = clamp01(progress);
  switch (state) {
    case "reading":
      return 0;
    case "encoding":
      return FIRST_PASS_SHARE * share;
    case "shrinking":
    case "switching":
      return FIRST_PASS_SHARE + (1 - FIRST_PASS_SHARE) * share;
    case "checking":
      return 1;
  }
}

/**
 * The rate at which bytes go out, and the time left as shown.
 *
 * The browser reports progress in bursts, and a phone's upload speed moves
 * all the time, so neither number is the last interval's. The rate is a
 * moving average of the intervals; the time left is computed from it and
 * then eased toward, so one fast burst moves it a little rather than
 * throwing it from a minute to five seconds. A stall sends nothing at all:
 * the screen notices it by the clock (`transferQuiet`), and the count that
 * ends it takes at most `COUNTED_GAP_MS` off the time shown. Nothing is
 * shown until the transfer has gone on long enough to say something.
 */
export type RateEstimate = {
  startedAt: number;
  /** The last sample: when, and how many bytes had gone. */
  at: number;
  loaded: number;
  /** Bytes per second, smoothed; null before the first interval. */
  rate: number | null;
  samples: number;
  /** Seconds left as shown, and when that was; null until stable. */
  shown: number | null;
  shownAt: number;
};

export function startEstimate(now: number, loaded = 0): RateEstimate {
  return {
    startedAt: now,
    at: now,
    loaded,
    rate: null,
    samples: 0,
    shown: null,
    shownAt: now,
  };
}

/** Whether the estimate has gone on long enough to be shown. */
export function estimateStable(estimate: RateEstimate) {
  return (
    estimate.at - estimate.startedAt >= STABLE_AFTER_MS &&
    estimate.samples >= STABLE_SAMPLES &&
    estimate.rate !== null &&
    estimate.rate > 0
  );
}

/** Takes the bytes sent by `now` into the estimate. */
export function sampleEstimate(
  estimate: RateEstimate,
  now: number,
  loaded: number,
  total: number,
): RateEstimate {
  const elapsed = now - estimate.at;
  // Too soon to be its own interval, or the count went back (a new request
  // under the same item starts its own estimate): nothing to learn.
  if (elapsed < RATE_SAMPLE_MS || loaded < estimate.loaded) return estimate;
  const instant = ((loaded - estimate.loaded) * 1000) / elapsed;
  const rate =
    estimate.rate === null
      ? instant
      : estimate.rate + RATE_WEIGHT * (instant - estimate.rate);
  const next: RateEstimate = {
    ...estimate,
    at: now,
    loaded,
    rate,
    samples: estimate.samples + 1,
  };
  if (!estimateStable(next)) return next;
  const raw = Math.max(0, total - loaded) / rate;
  if (estimate.shown === null) return { ...next, shown: raw, shownAt: now };
  // What was shown has counted down since; the new estimate pulls it only
  // part of the way. A long gap was a stall, not time well spent: it counts
  // down only as much as one ordinary gap would.
  const expected = Math.max(
    0,
    estimate.shown - Math.min(elapsed, COUNTED_GAP_MS) / 1000,
  );
  return {
    ...next,
    shown: Math.max(0, expected + SHOWN_WEIGHT * (raw - expected)),
    shownAt: now,
  };
}

/** The bytes of one item's request, while it is sent. */
export type GalleryTransfer = {
  loaded: number;
  total: number;
  /** Every byte is with the server, which is working on it. */
  processing: boolean;
  estimate: RateEstimate;
};

/** Bytes are going out: a request has reported some, and not yet all. */
export function bytesGoing(transfer: GalleryTransfer | null | undefined) {
  return !!transfer && !transfer.processing;
}

/**
 * Nothing has been counted for `QUIET_AFTER_MS` by `now` (the screen's
 * clock, `use-upload-clock.ts`; null where there is none): the connection
 * stalled, and a time left would be a guess frozen in place.
 */
export function transferQuiet(
  transfer: GalleryTransfer | null | undefined,
  now: number | null | undefined,
) {
  if (!transfer || transfer.processing || typeof now !== "number") return false;
  return now - transfer.estimate.at >= QUIET_AFTER_MS;
}

/**
 * The last stretch, for "Quase lá": nearly every byte sent, or only a few
 * seconds left once past half of them (a short upload is never "almost
 * there" from its first second).
 */
export function nearEnd(share: number, secondsLeft: number | null) {
  if (share >= NEAR_END_SHARE) return true;
  return (
    share >= 0.5 && secondsLeft !== null && secondsLeft <= NEAR_END_SECONDS
  );
}

export type ItemStage =
  | "ready"
  | "waiting"
  | "compressing"
  | "sending"
  | "processing"
  | "published"
  | "failed"
  | "cancelled";

export type ItemProgress = {
  stage: ItemStage;
  /** The item's one bar, 0 to 1 across its phases; null while the server works. */
  fraction: number | null;
  /** While sending: bytes gone, of how many, and how fast. */
  loaded: number | null;
  total: number | null;
  /** Shown only once the time left is. */
  rate: number | null;
  secondsLeft: number | null;
  /** In the last stretch of sending. */
  near: boolean;
  /** Sending, with nothing counted for a while: the connection stalled. */
  quiet: boolean;
};

const settled: Record<string, ItemStage> = {
  ready: "ready",
  published: "published",
  failed: "failed",
  cancelled: "cancelled",
};

/**
 * Where one item stands: its stage and its bar. `peak` is the most of its
 * compressing share the clip has filled, so a second pass never moves the
 * bar back. `now` is the screen's clock while bytes go, which tells a stall
 * (no count for a while) from a send.
 */
export function itemProgress(
  item: GalleryItem,
  transfer?: GalleryTransfer | null,
  peak = 0,
  now: number | null = null,
): ItemProgress {
  const { status } = item;
  const base = item.kind === "clip" ? CLIP_COMPRESS_SHARE : 0;
  const idle = {
    loaded: null,
    total: null,
    rate: null,
    secondsLeft: null,
    near: false,
    quiet: false,
  };
  switch (status.phase) {
    case "waiting":
      // A clip compressed on an earlier try waits at the end of its half.
      return {
        stage: "waiting",
        fraction: item.encoded ? base : 0,
        ...idle,
      };
    case "compressing":
      return {
        stage: "compressing",
        fraction:
          CLIP_COMPRESS_SHARE *
          Math.max(
            clamp01(peak),
            compressFraction(status.state, status.progress),
          ),
        ...idle,
      };
    case "sending": {
      if (transfer?.processing || status.progress === null)
        return { stage: "processing", fraction: null, ...idle };
      const share = transfer
        ? clamp01(transfer.loaded / Math.max(1, transfer.total))
        : clamp01(status.progress / 100);
      // A stall says so instead of a time it can no longer stand behind.
      const stalled = transferQuiet(transfer, now);
      const shown = stalled ? null : (transfer?.estimate.shown ?? null);
      const secondsLeft = shown === null ? null : Math.max(0, shown);
      return {
        stage: "sending",
        fraction: base + (1 - base) * share,
        loaded: transfer?.loaded ?? null,
        total: transfer?.total ?? null,
        rate: secondsLeft === null ? null : (transfer?.estimate.rate ?? null),
        secondsLeft,
        near: nearEnd(share, secondsLeft),
        quiet: stalled,
      };
    }
    default:
      return {
        stage: settled[status.phase],
        // What failed or was called back keeps what it would go again with:
        // a clip its compression, nothing else. Its bytes are sent again
        // from the start, so they are not counted, and "Tentar de novo"
        // moves nothing.
        fraction:
          status.phase === "published"
            ? 1
            : status.phase === "ready"
              ? 0
              : item.encoded
                ? base
                : 0,
        ...idle,
      };
  }
}

export type BatchProgress = {
  /** Items handed to the queue: what the counts are of. */
  total: number;
  published: number;
  failed: number;
  cancelled: number;
  /** Waiting, compressing or being sent. */
  inFlight: number;
  /** Which of `total` is under way now, from 1: "Enviando 2 de 3". */
  position: number;
  /** The batch's one bar, 0 to 1. */
  fraction: number;
  /**
   * Of `fraction`, what the items the server is working on fill: every
   * byte of theirs is there, and nothing measures the rest, so the bar
   * draws that part as work going on rather than as a share.
   */
  serving: number;
  /** Bytes sent, of the bytes known so far. */
  sent: number;
  size: number;
  /**
   * Whether every size is known: a clip's is known once it is compressed,
   * a shot's once it is prepared. Until then the total would grow, so it is
   * not said.
   */
  sizeKnown: boolean;
  /** For the whole batch, once only bytes are left to go and the rate is known. */
  secondsLeft: number | null;
  /** The last item is in its last stretch. */
  near: boolean;
  /** Everything is sent and the server is working on the last item. */
  processing: boolean;
  /** The item being sent has had no count for a while: a stall. */
  quiet: boolean;
};

/**
 * The batch at a glance: how many went up of how many, one bar for all of
 * them (each item counts the same), and the bytes. Items still being
 * written in the dialog are not part of it. An item that failed or was
 * called back counts what it keeps (`itemProgress`), never as done, so the
 * bar is not full while one of them is left, and going again moves it
 * nowhere. `now` is the screen's clock while bytes go (`itemProgress`).
 */
export function batchProgress(
  items: GalleryItem[],
  transfers: Record<string, GalleryTransfer | undefined> = {},
  peaks: Record<string, number | undefined> = {},
  now: number | null = null,
): BatchProgress {
  let total = 0;
  let published = 0;
  let failed = 0;
  let cancelled = 0;
  let inFlight = 0;
  let filled = 0;
  let sent = 0;
  let size = 0;
  let sizeKnown = true;
  let compressing = false;
  let current: { progress: ItemProgress; transfer: GalleryTransfer } | null =
    null;
  let processing = 0;
  for (const item of items) {
    const phase = item.status.phase;
    if (phase === "ready") continue;
    total += 1;
    const transfer = transfers[item.key];
    const progress = itemProgress(item, transfer, peaks[item.key], now);
    if (phase === "published") published += 1;
    else if (phase === "failed") failed += 1;
    else if (phase === "cancelled") cancelled += 1;
    else inFlight += 1;
    if (phase === "published") filled += 1;
    // Its last bytes count no further than the server's work does, so the
    // bar holds still between the two rather than stepping back.
    else
      filled += Math.min(
        PROCESSING_SHARE,
        progress.fraction ?? PROCESSING_SHARE,
      );
    if (progress.stage === "compressing") compressing = true;
    if (progress.stage === "processing") processing += 1;
    if (progress.stage === "sending" && transfer)
      current = { progress, transfer };
    // What failed or was called back goes again as a new send, if at all.
    if (phase === "failed" || phase === "cancelled") continue;
    if (transfer) {
      size += transfer.total;
      sent +=
        phase === "published" || transfer.processing
          ? transfer.total
          : transfer.loaded;
    } else if (item.encoded) size += item.encoded.result.blob.size;
    else if (phase !== "published") sizeKnown = false;
  }
  const position = Math.min(total, published + failed + cancelled + 1);
  // The current item's own (eased) time left, and the rest of the bytes at
  // its rate: nothing is said while something still has to be compressed,
  // whose size and time are not known.
  let secondsLeft: number | null = null;
  const rate = current?.transfer.estimate.rate ?? null;
  if (
    current &&
    sizeKnown &&
    !compressing &&
    current.progress.secondsLeft !== null &&
    rate !== null &&
    rate > 0
  ) {
    const own = Math.max(0, current.transfer.total - current.transfer.loaded);
    const others = Math.max(0, size - sent - own);
    secondsLeft = current.progress.secondsLeft + others / rate;
  }
  const last = inFlight === 1;
  return {
    total,
    published,
    failed,
    cancelled,
    inFlight,
    position,
    fraction: total ? filled / total : 0,
    serving: total ? (processing * PROCESSING_SHARE) / total : 0,
    sent,
    size,
    sizeKnown,
    secondsLeft,
    near: last && current !== null && current.progress.near,
    processing: last && processing === 1,
    quiet: current !== null && current.progress.quiet,
  };
}
