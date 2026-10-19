import {
  CLIP_DURATION_TOLERANCE_MS,
  MAX_CLIP_BYTES,
  MAX_CLIP_DURATION_MS,
  MAX_CLIP_FRAME_RATE,
  MAX_CLIP_KEYFRAME_INTERVAL_MS,
  MAX_CLIP_SIDE,
  MAX_CLIP_START_DELAY_MS,
  MIN_CLIP_SIDE,
  type ClipErrorCode,
} from "@/features/media/clip-limits";

/**
 * What a clip is before it is uploaded: the limits of the gallery's Clips and
 * the names of every way a file can break them.
 *
 * The server's numbers and codes come from `clip-limits.ts`, the one copy the
 * upload route, the server's probe and this encoder share (held equal to the
 * native module's by `clip-limits.test.mts`); what is the encoder's own (the
 * sanitize margin, the target, the trim's defaults) is set here.
 */

export type ClipContainer = "webm" | "mp4";
export type ClipVideoCodec = "vp9" | "h264";
export type ClipAudioCodec = "opus" | "aac";

/** 7 MiB, the most a clip may weigh after compression. */
export const CLIP_MAX_BYTES = MAX_CLIP_BYTES;
/**
 * The server's sanitize copy adds a few hundred bytes (WebM cues, an MP4
 * movie box moved to the front), and it must still fit in 7 MiB, so the
 * browser lets nothing out within this much of the cap.
 */
export const CLIP_SANITIZE_MARGIN_BYTES = 16 * 1024;
/** The most the browser uploads: 7 MiB less the sanitize margin. */
export const CLIP_UPLOAD_MAX_BYTES =
  CLIP_MAX_BYTES - CLIP_SANITIZE_MARGIN_BYTES;
/** What the encoder aims at, leaving room for rate-control overshoot. */
export const CLIP_TARGET_BYTES = 6_300_000;
export const CLIP_MAX_DURATION_MS = MAX_CLIP_DURATION_MS;
/** How far the declared duration may be from where the timestamps end. */
export { CLIP_DURATION_TOLERANCE_MS };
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
export const CLIP_MAX_LONG_SIDE = MAX_CLIP_SIDE;
/** Every side, coded and shown, is at least this; a smaller source is refused, never upscaled. */
export const CLIP_MIN_SIDE = MIN_CLIP_SIDE;
export const CLIP_MAX_FRAME_RATE = MAX_CLIP_FRAME_RATE;
export const CLIP_DEFAULT_FRAME_RATE = 30;
/** The encoder puts a keyframe every 2 s; the server accepts gaps up to 2.5 s. */
export const CLIP_KEYFRAME_INTERVAL_MS = 2_000;
export const CLIP_MAX_KEYFRAME_GAP_MS = MAX_CLIP_KEYFRAME_INTERVAL_MS;
/**
 * The server takes one empty edit this long at the start of an MP4 track.
 * The encoder never writes one: its own clips start at zero.
 */
export const CLIP_MAX_LEADING_EMPTY_EDIT_MS = MAX_CLIP_START_DELAY_MS;

/** Which audio codec goes with each container, and which video codec. */
export const CLIP_CODECS = {
  webm: { video: "vp9", audio: "opus" },
  mp4: { video: "h264", audio: "aac" },
} as const satisfies Record<
  ClipContainer,
  { video: ClipVideoCodec; audio: ClipAudioCodec }
>;

/** A rule the server's probe holds a clip to, by the code it refuses with. */
export type ClipRuleCode = ClipErrorCode;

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

/** What a file is, read from its container and its keyframes without decoding a frame. */
export type ClipFacts = {
  /**
   * Null for anything but an ISO MP4 brand or a WebM document (MOV and MKV
   * included), and for an MP4 whose layout the server refuses: fragmented,
   * unexpected top-level boxes, or an edit list other than one plain edit
   * after at most one empty one.
   */
  container: ClipContainer | null;
  /** Null for any other codec. */
  videoCodec: ClipVideoCodec | null;
  /**
   * Null when there is no audio track; any codec name otherwise. AAC other
   * than AAC-LC (HE-AAC) carries another name, as the server refuses it.
   */
  audioCodec: string | null;
  /** 0 without audio. */
  audioChannels: number;
  videoTracks: number;
  audioTracks: number;
  /** Subtitles and anything else that is neither video nor audio. */
  otherTracks: number;
  /** Display size, after rotation. */
  width: number;
  height: number;
  /** The coded picture, before the pixel aspect ratio and rotation. */
  codedWidth: number;
  codedHeight: number;
  /** Where the timestamps end, from zero: the later of the video and the audio. */
  durationMs: number;
  /** What the container declares (MP4 movie header, WebM segment), null when nothing. */
  declaredDurationMs: number | null;
  /** The first video packet's time; negative video is never shown. */
  videoStartMs: number;
  /** The longest empty edit an MP4 track opens with; 0 without one, and for WebM. */
  leadingEmptyEditMs: number;
  frameRate: number;
  /** Whether the first video packet is a keyframe. */
  startsOnKeyframe: boolean;
  /** The longest stretch without a keyframe, from zero and the tail included. */
  maxKeyframeGapMs: number;
  /**
   * What the coded stream's configuration and keyframes break, null when
   * nothing: a VP9 profile other than 0, H.264 other than 8-bit 4:2:0
   * progressive Baseline, Main or High with one parameter set, or a packet
   * marked as a keyframe that is not one.
   */
  streamBroken: ClipRuleCode | null;
  bytes: number;
};

/**
 * The first rule a file breaks, or null when it is a clip the server takes as
 * it is (within the sanitize margin). The encoder checks its own output with
 * `clipResultBroken`, and a browser that cannot encode accepts an original
 * only when this passes. The order follows the server's probe.
 */
export function clipRuleBroken(facts: ClipFacts): ClipRuleCode | null {
  if (facts.container === null) return "clip_container";
  const codecs = CLIP_CODECS[facts.container];
  if (facts.videoCodec !== codecs.video) return "clip_codec";
  if (
    facts.audioCodec !== null &&
    (facts.audioCodec !== codecs.audio || facts.audioChannels > 2)
  )
    return "clip_codec";
  if (
    facts.videoTracks !== 1 ||
    facts.audioTracks > 1 ||
    facts.otherTracks > 0 ||
    (facts.audioTracks === 0) !== (facts.audioCodec === null)
  )
    return "clip_tracks";
  if (facts.streamBroken) return facts.streamBroken;
  if (!(facts.bytes > 0) || facts.bytes > CLIP_UPLOAD_MAX_BYTES)
    return "clip_size";
  if (facts.leadingEmptyEditMs > CLIP_MAX_LEADING_EMPTY_EDIT_MS)
    return "clip_container";
  if (!facts.startsOnKeyframe) return "clip_keyframes";
  if (!(facts.videoStartMs >= 0)) return "clip_corrupt";
  const sides = [
    facts.width,
    facts.height,
    facts.codedWidth,
    facts.codedHeight,
  ];
  if (
    !sides.every((side) => side >= CLIP_MIN_SIDE && side <= CLIP_MAX_LONG_SIDE)
  )
    return "clip_dimensions";
  if (
    !(facts.durationMs >= CLIP_MIN_DURATION_MS) ||
    facts.durationMs > CLIP_MAX_DURATION_MS ||
    facts.declaredDurationMs === null ||
    !(
      Math.abs(facts.declaredDurationMs - facts.durationMs) <=
      CLIP_DURATION_TOLERANCE_MS
    )
  )
    return "clip_duration";
  // A measured 59.94 can read 60.01; half a frame is not a faster clip.
  if (!(facts.frameRate > 0) || facts.frameRate > CLIP_MAX_FRAME_RATE + 0.5)
    return "clip_dimensions";
  if (!(facts.maxKeyframeGapMs <= CLIP_MAX_KEYFRAME_GAP_MS))
    return "clip_keyframes";
  return null;
}

/**
 * What the encoder holds its own output to: every rule, and a timeline that
 * starts at zero. The video's first frame is at most half a frame late and no
 * MP4 track opens with an empty edit, so a clip never leans on the server's
 * tolerance for one.
 */
export function clipResultBroken(facts: ClipFacts): ClipRuleCode | null {
  const broken = clipRuleBroken(facts);
  if (broken) return broken;
  if (facts.leadingEmptyEditMs > 0) return "clip_container";
  if (facts.videoStartMs > 500 / facts.frameRate) return "clip_container";
  return null;
}
