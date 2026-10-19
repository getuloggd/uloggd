import {
  CLIP_CODECS,
  CLIP_DEFAULT_FRAME_RATE,
  CLIP_DEFAULT_TRIM_MS,
  CLIP_DURATION_SLACK_MS,
  CLIP_MAX_BYTES,
  CLIP_MAX_DURATION_MS,
  CLIP_MAX_LONG_SIDE,
  CLIP_MIN_DURATION_MS,
  CLIP_MIN_SIDE,
  CLIP_TARGET_BYTES,
  ClipEncodeError,
  type ClipAudioCodec,
  type ClipContainer,
  type ClipVideoCodec,
} from "./clip-rules";

/** What `isConfigSupported` said about each encoder, in the encoder's worker. */
export type ClipEncoderSupport = {
  vp9: boolean;
  opus: boolean;
  h264: boolean;
  aac: boolean;
};

export type ClipCodecPair = "vp9+opus" | "h264+aac";

/**
 * The pair a clip with sound gets: VP9 and Opus in WebM, else H.264 and AAC
 * in MP4, else none. A browser with a video encoder and no audio encoder
 * (Safari before 26) still encodes clips whose audio is removed or copied.
 */
export function clipCodecPair(
  support: ClipEncoderSupport,
): ClipCodecPair | "none" {
  if (support.vp9 && support.opus) return "vp9+opus";
  if (support.h264 && support.aac) return "h264+aac";
  return "none";
}

/** The source's audio track as the container describes it. */
export type ClipSourceAudio = {
  /** Mediabunny's codec name ("aac", "opus", "mp3"...), null when unknown. */
  codec: string | null;
  channels: number;
  /** Bits per second, null when neither the container nor the packets say. */
  bitrate: number | null;
};

export type ClipAudioPlan =
  | { mode: "none" }
  | { mode: "encode"; codec: ClipAudioCodec }
  | { mode: "copy"; codec: ClipAudioCodec; bitrate: number };

export type ClipCodecChoice = {
  container: ClipContainer;
  videoCodec: ClipVideoCodec;
  audio: ClipAudioPlan;
};

/**
 * A source track already in the target codec is copied rather than encoded
 * again, when it is stereo or mono and no heavier than this. Phone recordings
 * are AAC, so the MP4 fallback usually keeps the original sound untouched.
 */
export const CLIP_COPY_MAX_AUDIO_BITRATE = 128_000;

function audioFor(
  container: ClipContainer,
  support: ClipEncoderSupport,
  audio: ClipSourceAudio | null,
  removeAudio: boolean,
): ClipAudioPlan | null {
  if (removeAudio || !audio) return { mode: "none" };
  const codec = CLIP_CODECS[container].audio;
  const canEncode = support[codec];
  const copyable = audio.codec === codec && audio.channels <= 2;
  const light =
    audio.bitrate !== null && audio.bitrate <= CLIP_COPY_MAX_AUDIO_BITRATE;
  // Without an encoder, copying is the only way to keep the sound, whatever
  // its weight; the plan takes the copied bitrate out of the video's budget.
  if (copyable && (light || !canEncode))
    return {
      mode: "copy",
      codec,
      bitrate: audio.bitrate ?? CLIP_COPY_MAX_AUDIO_BITRATE,
    };
  if (canEncode) return { mode: "encode", codec };
  return null;
}

/**
 * VP9 and Opus in WebM first; H.264 High and AAC in MP4 when VP9 cannot be
 * encoded or the audio cannot reach a WebM; null when neither works. After a
 * VP9 failure mid-way, the encoder asks again with `vp9: false`.
 */
export function chooseClipCodec(
  support: ClipEncoderSupport,
  audio: ClipSourceAudio | null,
  removeAudio: boolean,
): ClipCodecChoice | null {
  for (const container of ["webm", "mp4"] as const) {
    const videoCodec = CLIP_CODECS[container].video;
    if (!support[videoCodec]) continue;
    const plan = audioFor(container, support, audio, removeAudio);
    if (plan) return { container, videoCodec, audio: plan };
  }
  return null;
}

/** The size table: video bitrate and audio by codec, per trimmed duration. */
const TIERS = [
  {
    maxMs: 15_000,
    videoBitrate: 3_200_000,
    audioBitrate: { opus: 96_000, aac: 128_000 },
    standard: { shortSide: 1080, frameRate: 30 },
    high: { shortSide: 720, frameRate: 60 },
  },
  {
    maxMs: 30_000,
    videoBitrate: 1_600_000,
    audioBitrate: { opus: 64_000, aac: 96_000 },
    standard: { shortSide: 720, frameRate: 30 },
    high: null,
  },
  {
    maxMs: CLIP_MAX_DURATION_MS,
    videoBitrate: 750_000,
    audioBitrate: { opus: 48_000, aac: 96_000 },
    standard: { shortSide: 540, frameRate: 30 },
    high: null,
  },
] as const;

/** A smaller source gets a proportionally smaller bitrate, down to a quarter. */
const MIN_BITRATE_SHARE = 0.25;
const MIN_VIDEO_BITRATE = 150_000;
/** Above this the source counts as high frame rate (a 30.3 measurement does not). */
const HIGH_FRAME_RATE_FLOOR = CLIP_DEFAULT_FRAME_RATE + 0.5;

export type ClipPlanInput = {
  /** Display size of the source, after rotation. */
  width: number;
  height: number;
  /** The source's frame rate (Mediabunny's best guess); 30 when unknown. */
  frameRate: number;
  /** The whole source's duration. */
  durationMs: number;
  /** Trim on the source's timeline; the default is the first 30 s. */
  startMs?: number;
  endMs?: number;
  /** Ask for 720p60 instead of 1080p30 where the table allows it. */
  highFrameRate?: boolean;
  videoCodec: ClipVideoCodec;
  audio: ClipAudioPlan;
};

export type ClipPlan = {
  startMs: number;
  endMs: number;
  durationMs: number;
  /** Even, never above the source's, inside the tier's box, at least 16 px. */
  width: number;
  height: number;
  /** The clip's frame rate: the source's, capped at the tier's. */
  frameRate: number;
  /** Whether frames are dropped to reach `frameRate`. */
  resampleFrameRate: boolean;
  /** Whether 60 fps can be asked for this source and trim. */
  highFrameRateAvailable: boolean;
  videoBitrate: number;
  /** 0 without audio; the source's bitrate when it is copied. */
  audioBitrate: number;
  /** What the bitrates add up to, before container overhead. */
  expectedBytes: number;
};

function evenWithin(value: number, limit: number) {
  return Math.max(
    2,
    Math.min(2 * Math.round(value / 2), 2 * Math.floor(limit / 2)),
  );
}

/**
 * Fits the source in the tier's box (1920x1080, 1280x720 or 960x540, either
 * way round) without upscaling. A very wide or tall source may use more of
 * the 1920 px long side to keep its short side at 16 px; one that cannot is
 * refused, as is a source under 16 px.
 */
function fitDimensions(width: number, height: number, shortSide: number) {
  const refuse = () =>
    new ClipEncodeError("clip_dimensions", `${width}x${height}`);
  if (!(Math.min(width, height) >= CLIP_MIN_SIDE)) throw refuse();
  const longSide = Math.round((shortSide * 16) / 9);
  const landscape = width >= height;
  const boxed = Math.min(
    (landscape ? longSide : shortSide) / width,
    (landscape ? shortSide : longSide) / height,
  );
  const scale = Math.min(
    1,
    CLIP_MAX_LONG_SIDE / Math.max(width, height),
    Math.max(boxed, CLIP_MIN_SIDE / Math.min(width, height)),
  );
  const fitted = {
    width: evenWithin(width * scale, width),
    height: evenWithin(height * scale, height),
  };
  if (Math.min(fitted.width, fitted.height) < CLIP_MIN_SIDE) throw refuse();
  return fitted;
}

/**
 * The trim the encoder will cut: clamped to the source and to 60 s less the
 * slack the encoders' last packets take.
 */
export function clipTrim(durationMs: number, startMs?: number, endMs?: number) {
  const start = Math.max(0, Math.round(startMs ?? 0));
  const end = Math.min(
    Math.round(endMs ?? start + CLIP_DEFAULT_TRIM_MS),
    Math.floor(durationMs),
    start + CLIP_MAX_DURATION_MS - CLIP_DURATION_SLACK_MS,
  );
  if (!Number.isFinite(end) || end - start < CLIP_MIN_DURATION_MS)
    throw new ClipEncodeError(
      "clip_trim",
      `${start}-${end} ms of ${durationMs} ms`,
    );
  return { startMs: start, endMs: end, durationMs: end - start };
}

/**
 * Picks the clip's size, frame rate and bitrates from the trimmed duration and
 * the source, following the size table: up to 15 s at about 3.2 Mbps in
 * 1080p30 (or 720p60 when asked), up to 30 s at 1.6 Mbps in 720p30, up to
 * 60 s at 0.75 Mbps in 540p30. Each tier adds up to about 6.3 MB, under the
 * 7 MiB cap with room for rate control to overshoot. Throws `clip_trim` for a
 * trim it cannot cut and `clip_dimensions` for a source that cannot keep
 * 16 px on each side.
 */
export function planClip(input: ClipPlanInput): ClipPlan {
  const trim = clipTrim(input.durationMs, input.startMs, input.endMs);
  const tier =
    TIERS.find((candidate) => trim.durationMs <= candidate.maxMs) ??
    TIERS[TIERS.length - 1];
  const sourceRate =
    Number.isFinite(input.frameRate) && input.frameRate > 0
      ? input.frameRate
      : CLIP_DEFAULT_FRAME_RATE;
  const highFrameRateAvailable =
    tier.high !== null && sourceRate > HIGH_FRAME_RATE_FLOOR;
  const mode =
    input.highFrameRate && highFrameRateAvailable && tier.high
      ? tier.high
      : tier.standard;
  const { width, height } = fitDimensions(
    input.width,
    input.height,
    mode.shortSide,
  );
  const resampleFrameRate = sourceRate > mode.frameRate + 0.5;
  const frameRate = Math.min(
    Math.round(sourceRate * 100) / 100,
    mode.frameRate,
  );

  const audioBitrate =
    input.audio.mode === "none"
      ? 0
      : input.audio.mode === "copy"
        ? input.audio.bitrate
        : tier.audioBitrate[input.audio.codec];
  const reference =
    Math.round((mode.shortSide * 16) / 9) * mode.shortSide * mode.frameRate;
  const share = Math.min(
    1,
    Math.max(MIN_BITRATE_SHARE, (width * height * frameRate) / reference),
  );
  const seconds = trim.durationMs / 1000;
  const budget = (CLIP_TARGET_BYTES * 8) / seconds - audioBitrate;
  const videoBitrate = Math.round(
    Math.max(MIN_VIDEO_BITRATE, Math.min(tier.videoBitrate * share, budget)),
  );

  return {
    ...trim,
    width,
    height,
    frameRate,
    resampleFrameRate,
    highFrameRateAvailable,
    videoBitrate,
    audioBitrate,
    expectedBytes: Math.round(((videoBitrate + audioBitrate) * seconds) / 8),
  };
}

/**
 * The poster on the clip's own timeline, from a time on the source's: the
 * middle of the trim when none (or no number) is given, and always inside
 * the clip.
 */
export function clipPosterMs(
  trim: { startMs: number; durationMs: number },
  posterMs: number | undefined,
) {
  const requested =
    posterMs !== undefined && Number.isFinite(posterMs)
      ? posterMs
      : trim.startMs + trim.durationMs / 2;
  const onClip = Math.round(requested - trim.startMs);
  return Math.min(Math.max(0, onClip), Math.max(0, trim.durationMs - 1));
}

/**
 * The size loop: a result over the cap is encoded once more at
 * `bitrate x cap / size x 0.95`. Only the video shrinks, so with audio the
 * factor is taken on the video's share: its bytes are scaled to fit what
 * `cap x 0.95` leaves after the audio's. Returns 0 when the audio alone
 * leaves no room.
 */
export function shrinkVideoBitrate(
  videoBitrate: number,
  bytes: number,
  audioBytes = 0,
) {
  // Written as cap x 0.95 less the audio, in this order, so that without
  // audio it is exactly `bitrate x cap / size x 0.95`.
  const room = CLIP_MAX_BYTES - audioBytes / 0.95;
  const videoBytes = bytes - audioBytes;
  if (!(room > 0 && videoBytes > 0)) return 0;
  return Math.floor(videoBitrate * (room / videoBytes) * 0.95);
}
