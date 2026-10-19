import {
  CLIP_DEFAULT_TRIM_MS,
  CLIP_DURATION_SLACK_MS,
  CLIP_MAX_DURATION_MS,
  CLIP_MIN_DURATION_MS,
} from "@/features/media/clip-encoder/clip-rules";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The trim editor's arithmetic, on the source's own timeline (milliseconds
 * from the video's first frame, as `encodeClip` takes them): where the
 * handles may go, what dragging one does to the other, where the poster
 * sits, and how a time is written. Pure, so the editor's rules are tested
 * without a browser.
 */

/**
 * The longest selection: the encoder's own (60 s less the slack its last
 * packets take), so the length the editor shows is the length the clip gets.
 */
export const TRIM_MAX_SPAN_MS = CLIP_MAX_DURATION_MS - CLIP_DURATION_SLACK_MS;
/** The shortest: a second, under which the encoder refuses the cut. */
export const TRIM_MIN_SPAN_MS = CLIP_MIN_DURATION_MS;

export type ClipTrim = {
  startMs: number;
  endMs: number;
  /** The poster frame, always inside the selection. */
  posterMs: number;
};

const middle = (startMs: number, endMs: number) =>
  Math.round(startMs + (endMs - startMs) / 2);

function clamp(value: number, low: number, high: number) {
  return Math.min(Math.max(value, low), Math.max(low, high));
}

/**
 * The selection a clip opens with: the first 30 seconds (the whole video when
 * it is shorter), the poster in its middle.
 */
export function openingTrim(durationMs: number): ClipTrim {
  const length = Math.max(0, Math.floor(durationMs));
  const endMs = Math.min(length, CLIP_DEFAULT_TRIM_MS);
  return { startMs: 0, endMs, posterMs: middle(0, endMs) };
}

/** Whether a video is long enough to be a clip at all. */
export function trimmable(durationMs: number) {
  return durationMs >= TRIM_MIN_SPAN_MS;
}

function withPoster(
  startMs: number,
  endMs: number,
  posterMs: number,
  posterChosen: boolean,
): ClipTrim {
  return {
    startMs,
    endMs,
    // A poster nobody picked stays in the middle of whatever is selected; a
    // chosen one stays where it was put, as long as it is still inside.
    posterMs: posterChosen
      ? clamp(posterMs, startMs, endMs)
      : middle(startMs, endMs),
  };
}

/**
 * Moves one edge to `valueMs`. The other edge is pushed along rather than
 * blocking the drag: past 60 s of selection the far edge follows, so the
 * window can be carried to the end of a long video by its edge alone, and
 * under a second it is pushed out to keep one.
 */
export function moveTrimEdge(
  trim: ClipTrim,
  edge: "start" | "end",
  valueMs: number,
  durationMs: number,
  posterChosen: boolean,
): ClipTrim {
  const length = Math.max(0, Math.floor(durationMs));
  const minSpan = Math.min(TRIM_MIN_SPAN_MS, length);
  if (edge === "start") {
    const startMs = Math.round(clamp(valueMs, 0, length - minSpan));
    const endMs = clamp(
      trim.endMs,
      startMs + minSpan,
      Math.min(length, startMs + TRIM_MAX_SPAN_MS),
    );
    return withPoster(startMs, endMs, trim.posterMs, posterChosen);
  }
  const endMs = Math.round(clamp(valueMs, minSpan, length));
  const startMs = clamp(
    trim.startMs,
    Math.max(0, endMs - TRIM_MAX_SPAN_MS),
    endMs - minSpan,
  );
  return withPoster(startMs, endMs, trim.posterMs, posterChosen);
}

/**
 * Carries the whole selection by `deltaMs`, its length kept, stopping at
 * either end of the video. A chosen poster moves with it.
 */
export function moveTrimWindow(
  trim: ClipTrim,
  deltaMs: number,
  durationMs: number,
  posterChosen: boolean,
): ClipTrim {
  const length = Math.max(0, Math.floor(durationMs));
  const span = trim.endMs - trim.startMs;
  const startMs = Math.round(clamp(trim.startMs + deltaMs, 0, length - span));
  const shift = startMs - trim.startMs;
  return withPoster(
    startMs,
    startMs + span,
    trim.posterMs + shift,
    posterChosen,
  );
}

/** Puts the poster at `valueMs`, kept inside the selection. */
export function movePoster(trim: ClipTrim, valueMs: number): ClipTrim {
  return {
    ...trim,
    posterMs: Math.round(clamp(valueMs, trim.startMs, trim.endMs)),
  };
}

/**
 * How far a key moves a handle: a tenth of a second with the arrows, a
 * second with Shift held, five with Page Up and Page Down. Null for a key
 * that is not a step (Home and End go to the bounds instead).
 */
export function trimKeyStep(key: string, shift: boolean): number | null {
  const unit = shift ? 1_000 : 100;
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      return -unit;
    case "ArrowRight":
    case "ArrowUp":
      return unit;
    case "PageDown":
      return -5_000;
    case "PageUp":
      return 5_000;
    default:
      return null;
  }
}

/** Where a time sits along the timeline, from 0 to 100. */
export function timelinePercent(valueMs: number, durationMs: number) {
  if (!(durationMs > 0)) return 0;
  return clamp((valueMs / durationMs) * 100, 0, 100);
}

/** The time under a point of the timeline, from where it is across it. */
export function timelineValue(fraction: number, durationMs: number) {
  return Math.round(clamp(fraction, 0, 1) * Math.max(0, durationMs));
}

/**
 * "0:05,2" in Portuguese and Spanish, "0:05.2" in English; hours when the
 * video has them ("1:02:03,4"). Tenths, because a handle moves by them.
 */
export function formatClipTime(ms: number, lang: UiLang) {
  const tenths = Math.max(0, Math.round(ms / 100));
  const hours = Math.floor(tenths / 36_000);
  const minutes = Math.floor((tenths % 36_000) / 600);
  const seconds = (tenths % 600) / 10;
  const secondsText = new Intl.NumberFormat(lang, {
    minimumIntegerDigits: 2,
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    useGrouping: false,
  }).format(seconds);
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${secondsText}`
    : `${minutes}:${secondsText}`;
}

/** A selection's length: "30,0 s". */
export function formatSpan(ms: number, lang: UiLang) {
  const seconds = Math.max(0, Math.round(ms / 100)) / 10;
  return `${new Intl.NumberFormat(lang, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(seconds)} s`;
}

/** The times a filmstrip of `count` frames shows: the middle of each cell. */
export function filmstripTimes(durationMs: number, count: number) {
  if (!(durationMs > 0) || count < 1) return [];
  const cell = durationMs / count;
  return Array.from({ length: count }, (_, index) =>
    Math.round(cell * index + cell / 2),
  );
}

/**
 * The poster to upload, on the clip's own timeline. The encoder answers the
 * poster it was given, moved onto the clip; a poster moved after the clip was
 * compressed moves by the same amount, so changing only the cover never
 * compresses the video again. Kept inside the clip, as the encoder keeps it.
 */
export function posterForUpload(
  encoded: { posterMs: number; durationMs: number },
  posterAtEncodeMs: number,
  posterNowMs: number,
) {
  const moved = encoded.posterMs + (posterNowMs - posterAtEncodeMs);
  return Math.round(clamp(moved, 0, Math.max(0, encoded.durationMs - 1)));
}
