/**
 * What a clip is before it is uploaded: the limits of the gallery's Clips and
 * the names of every way a file can break them.
 *
 * Kept apart from the encoder so the upload route and the server's probe can
 * read the same numbers (like `image-input.ts` for pictures). The rule codes
 * are the ones the server's probe throws, so one text module labels both.
 */

export type ClipContainer = "webm" | "mp4";
export type ClipVideoCodec = "vp9" | "h264";
export type ClipAudioCodec = "opus" | "aac";

/** 7 MiB, the most a clip may weigh after compression. */
export const CLIP_MAX_BYTES = 7 * 1024 * 1024;
/** What the encoder aims at, leaving room for rate-control overshoot. */
export const CLIP_TARGET_BYTES = 6_300_000;
export const CLIP_MAX_DURATION_MS = 60_000;
/**
 * Encoders end on whole frames and packets (a video frame, 20 ms of Opus,
 * 21 ms of AAC), so a cut comes out up to a few tens of milliseconds longer
 * than asked. The trim stops this much short of 60 s to stay under it.
 */
export const CLIP_DURATION_SLACK_MS = 100;
/** The trim opens on the first 30 seconds. */
export const CLIP_DEFAULT_TRIM_MS = 30_000;
/** A shorter trim is a frame, not a clip. */
export const CLIP_MIN_DURATION_MS = 1_000;
export const CLIP_MAX_LONG_SIDE = 1920;
export const CLIP_MAX_FRAME_RATE = 60;
export const CLIP_DEFAULT_FRAME_RATE = 30;
/** The encoder puts a keyframe every 2 s; the server accepts gaps up to 2.5 s. */
export const CLIP_KEYFRAME_INTERVAL_MS = 2_000;
export const CLIP_MAX_KEYFRAME_GAP_MS = 2_500;

/** Which audio codec goes with each container, and which video codec. */
export const CLIP_CODECS = {
  webm: { video: "vp9", audio: "opus" },
  mp4: { video: "h264", audio: "aac" },
} as const satisfies Record<
  ClipContainer,
  { video: ClipVideoCodec; audio: ClipAudioCodec }
>;

export type ClipRuleCode =
  | "clip_container"
  | "clip_codec"
  | "clip_tracks"
  | "clip_duration"
  | "clip_size"
  | "clip_dimensions"
  | "clip_keyframes";

export type ClipEncodeErrorCode =
  | ClipRuleCode
  /** Not a video file the browser can read. */
  | "clip_unreadable"
  /** The file holds no video track. */
  | "clip_no_video"
  /** The browser cannot decode this video's codec (often HEVC). */
  | "clip_undecodable"
  /** The audio can be neither encoded nor copied here; removing it works. */
  | "clip_audio_unsupported"
  /** The trim is empty, shorter than a second or past the end. */
  | "clip_trim"
  /** Still over 7 MiB after the second, smaller pass. */
  | "clip_too_large"
  /** Every encoder this browser has failed on this file. */
  | "clip_encode_failed"
  /** No encoder here, and the original does not already meet the rules. */
  | "clip_browser_unsupported";

/** `code` names what the user can do; `detail` is for logs, never for the page. */
export class ClipEncodeError extends Error {
  readonly code: ClipEncodeErrorCode;
  readonly detail: string | undefined;

  constructor(code: ClipEncodeErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "ClipEncodeError";
    this.code = code;
    this.detail = detail;
  }
}

/** What a file is, read from its container without decoding a frame. */
export type ClipFacts = {
  /** Null for anything but an ISO MP4 brand or a WebM document (MOV and MKV included). */
  container: ClipContainer | null;
  /** Null for any other codec. */
  videoCodec: ClipVideoCodec | null;
  /** Null when there is no audio track; any codec name otherwise. */
  audioCodec: string | null;
  videoTracks: number;
  audioTracks: number;
  /** Subtitles and anything else that is neither video nor audio. */
  otherTracks: number;
  /** Display size, after rotation. */
  width: number;
  height: number;
  durationMs: number;
  frameRate: number;
  /** The longest stretch without a keyframe, the tail included. */
  maxKeyframeGapMs: number;
  bytes: number;
};

/**
 * The first rule a file breaks, or null when it is a clip the server takes as
 * it is. The encoder checks its own output with this, and a browser that
 * cannot encode accepts an original only when this passes.
 */
export function clipRuleBroken(facts: ClipFacts): ClipRuleCode | null {
  if (facts.container === null) return "clip_container";
  const codecs = CLIP_CODECS[facts.container];
  if (facts.videoCodec !== codecs.video) return "clip_codec";
  if (facts.audioCodec !== null && facts.audioCodec !== codecs.audio)
    return "clip_codec";
  if (
    facts.videoTracks !== 1 ||
    facts.audioTracks > 1 ||
    facts.otherTracks > 0 ||
    (facts.audioTracks === 0) !== (facts.audioCodec === null)
  )
    return "clip_tracks";
  if (
    !(facts.durationMs >= CLIP_MIN_DURATION_MS) ||
    facts.durationMs > CLIP_MAX_DURATION_MS
  )
    return "clip_duration";
  if (!(facts.bytes > 0) || facts.bytes > CLIP_MAX_BYTES) return "clip_size";
  // A measured 59.94 can read 60.01; half a frame is not a faster clip.
  if (
    !(facts.width > 0 && facts.height > 0) ||
    Math.max(facts.width, facts.height) > CLIP_MAX_LONG_SIDE ||
    !(facts.frameRate > 0) ||
    facts.frameRate > CLIP_MAX_FRAME_RATE + 0.5
  )
    return "clip_dimensions";
  if (!(facts.maxKeyframeGapMs <= CLIP_MAX_KEYFRAME_GAP_MS))
    return "clip_keyframes";
  return null;
}
