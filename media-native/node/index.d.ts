// The types of index.js, written with media-native/node/src/lib.rs.

/** Why a clip is refused: `error.code` on what probeClip, sanitizeClip and clipFrames throw. */
export type ClipErrorCode =
  | "clip_container"
  | "clip_codec"
  | "clip_tracks"
  | "clip_duration"
  | "clip_size"
  | "clip_dimensions"
  | "clip_keyframes"
  | "clip_corrupt";

export interface ClipProbe {
  container: "webm" | "mp4";
  videoCodec: "vp9" | "h264";
  audioCodec: "opus" | "aac" | null;
  /** The coded picture, after cropping. */
  width: number;
  height: number;
  /** As a player shows it: pixel aspect ratio and rotation applied. */
  displayWidth: number;
  displayHeight: number;
  /** Clockwise degrees: 0, 90, 180 or 270. */
  rotation: number;
  durationMs: number;
  /** Frames a second on average, to two decimals, at most 60. */
  frameRate: number;
  keyframeIntervalMaxMs: number;
  bytes: number;
}

export interface ClipFrame {
  /** When the decoded keyframe is shown. */
  ptsMs: number;
  width: number;
  height: number;
  /** width × height × 4 bytes, upright, at the display aspect ratio. */
  rgba: Buffer;
}

/** Parses a clip and checks every rule; nothing is decoded. */
export function probeClip(bytes: Buffer): ClipProbe;
/** The clip remuxed without re-encoding and without metadata; it probes the same. */
export function sanitizeClip(bytes: Buffer): Buffer;
/**
 * The keyframe shown at or before each moment (1 to 16 of them), scaled so
 * its longer side is at most maxSide (16 to 1920), one per moment in order.
 * Decoded off the JavaScript thread.
 */
export function clipFrames(
  bytes: Buffer,
  timestampsMs: number[],
  maxSide: number,
): Promise<ClipFrame[]>;
/** Decodes two clips built into the module; answers "vp9+h264" or throws. */
export function selfTest(): string;
