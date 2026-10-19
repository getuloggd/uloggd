import type { ClipEncoderSupport } from "./clip-plan";
import type {
  ClipAudioCodec,
  ClipContainer,
  ClipEncodeErrorCode,
  ClipVideoCodec,
} from "./clip-rules";

/**
 * What the encoder is doing, for the form's label:
 * - `reading`: opening the file and choosing the codecs;
 * - `encoding`: the first pass;
 * - `shrinking`: the result was over 7 MiB, a second pass at a lower bitrate;
 * - `switching`: VP9 or Opus failed mid-way, a pass in H.264 and AAC;
 * - `checking`: reading the result back against the rules.
 */
export type ClipEncodeState =
  "reading" | "encoding" | "shrinking" | "switching" | "checking";

export type ClipEncodeOptions = {
  /**
   * The trim, in milliseconds from the start of the source. Omitted, it is the
   * first 30 s; it never passes 60 s or the source's end. A browser that
   * cannot encode takes the whole original or nothing, so leave both out
   * there.
   */
  startMs?: number;
  endMs?: number;
  removeAudio?: boolean;
  /**
   * The poster frame on the source's timeline; the middle of the trim when
   * omitted. The result gives it back on the clip's own timeline.
   */
  posterMs?: number;
  /** 720p60 instead of 1080p30, for a source above 30 fps trimmed to 15 s or less. */
  highFrameRate?: boolean;
  signal?: AbortSignal;
  /** Progress of the current pass, 0 to 1, with what the pass is. */
  onProgress?: (progress: number, state: ClipEncodeState) => void;
};

export type ClipEncodeResult = {
  /** `video/webm` or `video/mp4`, at most 7,340,032 bytes. */
  blob: Blob;
  container: ClipContainer;
  videoCodec: ClipVideoCodec;
  /** Null when the clip has no audio. */
  audioCodec: ClipAudioCodec | null;
  width: number;
  height: number;
  durationMs: number;
  frameRate: number;
  /** On the clip's own timeline, ready for the upload's `posterMs` field. */
  posterMs: number;
  /**
   * Encoding passes: 1 normally, up to 4 after the size loop and the H.264
   * fallback (each pair gets one smaller pass), 0 when a browser without an
   * encoder kept the original.
   */
  attempts: number;
  /** Wall time in the worker, from opening the file to the checked result. */
  elapsedMs: number;
};

export type ClipWorkerEncodeOptions = Omit<
  ClipEncodeOptions,
  "signal" | "onProgress"
>;

export type ClipWorkerRequest =
  | { type: "support" }
  | { type: "encode"; file: Blob; options: ClipWorkerEncodeOptions }
  | { type: "abort" };

export type ClipWorkerReply =
  | { type: "support"; support: ClipEncoderSupport }
  | { type: "progress"; progress: number; state: ClipEncodeState }
  | { type: "done"; result: ClipEncodeResult }
  | { type: "error"; code: ClipEncodeErrorCode; detail?: string }
  | { type: "aborted" };
