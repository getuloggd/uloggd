/**
 * What a clip may be, for the browser that encodes it and the server that
 * checks it. The server's checks are the native module's
 * (media-native/core/src/clip.rs, the same numbers, held equal by a unit
 * test) and the database's (migration 0136); this is what lets a browser
 * refuse a file before sending it.
 */
export const MAX_CLIP_BYTES = 7 * 1024 * 1024;
export const MAX_CLIP_DURATION_MS = 60_000;
/** The longer side, in pixels, as the clip is shown. */
export const MAX_CLIP_SIDE = 1920;
export const MIN_CLIP_SIDE = 16;
export const MAX_CLIP_FRAME_RATE = 60;
/** The longest stretch without a keyframe the server accepts. */
export const MAX_CLIP_KEYFRAME_INTERVAL_MS = 2_500;
/** How far the declared duration may be from where the timestamps end. */
export const CLIP_DURATION_TOLERANCE_MS = 250;
/**
 * The longest a track may wait for the other at the start of an MP4 (an
 * empty edit): what an encoder's start offsets and AAC priming add up to.
 */
export const MAX_CLIP_START_DELAY_MS = 250;

/**
 * Why the server refuses a clip, as the native module throws it and the
 * upload routes answer it.
 */
export const CLIP_ERROR_CODES = [
  "clip_container",
  "clip_codec",
  "clip_tracks",
  "clip_duration",
  "clip_size",
  "clip_dimensions",
  "clip_keyframes",
  "clip_corrupt",
] as const;
export type ClipErrorCode = (typeof CLIP_ERROR_CODES)[number];

export function isClipErrorCode(value: unknown): value is ClipErrorCode {
  return (
    typeof value === "string" &&
    (CLIP_ERROR_CODES as readonly string[]).includes(value)
  );
}
