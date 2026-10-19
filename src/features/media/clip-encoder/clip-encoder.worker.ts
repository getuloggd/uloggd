/**
 * The clip encoder's module Worker: Mediabunny demuxes the picked file,
 * WebCodecs decodes and encodes it, and the result comes back as one Blob.
 * Nothing here runs on the page's thread, so a 60 s 4K source never blocks
 * the form. Mediabunny closes every VideoFrame it creates and waits on the
 * decoder's and encoder's queue sizes, which is the back-pressure.
 */
import {
  BlobSource,
  BufferTarget,
  Conversion,
  ConversionCanceledError,
  EncodedPacketSink,
  Input,
  MATROSKA,
  MP4,
  Mp4OutputFormat,
  Output,
  QTFF,
  Quality,
  WEBM,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
  type ConversionAudioOptions,
  type ConversionVideoOptions,
  type InputVideoTrack,
  type VideoSample,
} from "mediabunny";
import type {
  ClipEncodeResult,
  ClipEncodeState,
  ClipWorkerEncodeOptions,
  ClipWorkerReply,
  ClipWorkerRequest,
} from "./clip-encoder-protocol";
import {
  chooseClipCodec,
  planClip,
  shrinkVideoBitrate,
  type ClipCodecChoice,
  type ClipEncoderSupport,
  type ClipPlan,
  type ClipSourceAudio,
} from "./clip-plan";
import {
  CLIP_KEYFRAME_INTERVAL_MS,
  CLIP_MAX_BYTES,
  ClipEncodeError,
  clipRuleBroken,
  type ClipContainer,
  type ClipFacts,
  type ClipVideoCodec,
} from "./clip-rules";

type WorkerScope = {
  postMessage(message: ClipWorkerReply): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<ClipWorkerRequest>) => void,
  ): void;
};

const scope = self as unknown as WorkerScope;
const SOURCE_FORMATS = [MP4, QTFF, WEBM, MATROSKA];
const AUDIO_SAMPLE_RATE = 48_000;
const WHOLE_FILE_TOLERANCE_MS = 250;

class Aborted extends Error {}

let aborted = false;
let running: Conversion | null = null;

function post(message: ClipWorkerReply) {
  scope.postMessage(message);
}

function checkAborted() {
  if (aborted) throw new Aborted();
}

async function supported(check: () => Promise<boolean>) {
  try {
    return await check();
  } catch {
    return false;
  }
}

/** Asked at 720p30 and the table's audio bitrates; each pass checks its own size again. */
async function detectSupport(): Promise<ClipEncoderSupport> {
  if (typeof VideoEncoder === "undefined")
    return { vp9: false, opus: false, h264: false, aac: false };
  const video = (bitrate: number) => ({
    width: 1280,
    height: 720,
    frameRate: 30,
    quality: new Quality({ bitrate, bitrateMode: "variable" }),
  });
  const audio = (bitrate: number) => ({
    numberOfChannels: 2,
    sampleRate: AUDIO_SAMPLE_RATE,
    quality: new Quality({ bitrate }),
  });
  const hasAudioEncoder = typeof AudioEncoder !== "undefined";
  const [vp9, h264, opus, aac] = await Promise.all([
    supported(() => canEncodeVideo("vp9", video(1_600_000))),
    supported(() => canEncodeVideo("avc", video(1_600_000))),
    hasAudioEncoder
      ? supported(() => canEncodeAudio("opus", audio(96_000)))
      : false,
    hasAudioEncoder
      ? supported(() => canEncodeAudio("aac", audio(128_000)))
      : false,
  ]);
  return { vp9, opus, h264, aac };
}

function containerOf(format: unknown): ClipContainer | null {
  if (format === WEBM) return "webm";
  if (format === MP4) return "mp4";
  return null;
}

function videoCodecOf(codec: string | null): ClipVideoCodec | null {
  if (codec === "vp9") return "vp9";
  if (codec === "avc") return "h264";
  return null;
}

/** The longest stretch without a keyframe, from the track's start to its end. */
async function keyframeGapMs(track: InputVideoTrack) {
  const sink = new EncodedPacketSink(track);
  const options = { metadataOnly: true } as const;
  const start = await track.getFirstTimestamp();
  const end = await track.computeDuration();
  let previous = start;
  let gap = 0;
  let packet = await sink.getFirstKeyPacket(options);
  while (packet) {
    checkAborted();
    gap = Math.max(gap, packet.timestamp - previous);
    previous = Math.max(previous, packet.timestamp);
    packet = await sink.getNextKeyPacket(packet, options);
  }
  return Math.round(Math.max(gap, end - previous) * 1000);
}

type Source = {
  input: Input;
  video: InputVideoTrack;
  facts: ClipFacts;
  audio: ClipSourceAudio | null;
  /** The source's first timestamp, in seconds; the form's times start there. */
  origin: number;
  hdr: boolean;
};

/** Reads a file's container: everything `clipRuleBroken` needs except, unless asked, the keyframes. */
async function readSource(
  file: Blob,
  { keyframes }: { keyframes: boolean },
): Promise<Source> {
  const input = new Input({
    source: new BlobSource(file),
    formats: SOURCE_FORMATS,
  });
  try {
    let format: unknown;
    try {
      format = await input.getFormat();
    } catch {
      throw new ClipEncodeError("clip_unreadable");
    }
    const tracks = await input.getTracks();
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new ClipEncodeError("clip_no_video");
    const audioTrack = await input.getPrimaryAudioTrack();
    const origin = await input.getFirstTimestamp();
    const end = await input.computeDuration();
    const audio = audioTrack
      ? {
          codec: await audioTrack.getCodec(),
          channels: await audioTrack.getNumberOfChannels(),
          bitrate:
            (await audioTrack.getBitrate()) ??
            ((await audioTrack.computePacketStats(256)).averageBitrate || null),
        }
      : null;
    const facts: ClipFacts = {
      container: containerOf(format),
      videoCodec: videoCodecOf(await video.getCodec()),
      audioCodec: audio ? (audio.codec ?? "unknown") : null,
      videoTracks: tracks.filter((track) => track.isVideoTrack()).length,
      audioTracks: tracks.filter((track) => track.isAudioTrack()).length,
      otherTracks: tracks.filter(
        (track) => !track.isVideoTrack() && !track.isAudioTrack(),
      ).length,
      width: await video.getDisplayWidth(),
      height: await video.getDisplayHeight(),
      durationMs: Math.round(Math.max(0, end - origin) * 1000),
      frameRate: (await video.computeFrameRateMetrics()).bestGuessFrameRate,
      maxKeyframeGapMs: keyframes ? await keyframeGapMs(video) : 0,
      bytes: file.size,
    };
    return {
      input,
      video,
      facts,
      audio,
      origin,
      hdr: await video.hasHighDynamicRange(),
    };
  } catch (error) {
    input.dispose();
    throw error;
  }
}

/**
 * The canvas path for HDR: drawing a 10-bit HLG or PQ frame on an sRGB 2D
 * canvas converts it to SDR, so the encoder only ever sees 8-bit frames.
 * Mediabunny already resizes through a canvas, so this is only needed when
 * the size stays the same.
 */
function sdrCanvas(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", {
    alpha: false,
    colorSpace: "srgb",
  });
  if (!context)
    throw new ClipEncodeError("clip_encode_failed", "no 2d context");
  return (sample: VideoSample) => {
    sample.drawWithFit(context, { fit: "fill" });
    return canvas;
  };
}

/** VP9 or the browser's encoders failed in a way H.264 may not. */
class CodecFailed extends Error {}

function videoOptions(
  source: Source,
  choice: ClipCodecChoice,
  plan: ClipPlan,
): ConversionVideoOptions {
  const sameSize =
    plan.width === source.facts.width && plan.height === source.facts.height;
  return {
    codec: choice.videoCodec === "vp9" ? "vp9" : "avc",
    quality: new Quality({
      bitrate: plan.videoBitrate,
      bitrateMode: "variable",
    }),
    keyFrameInterval: CLIP_KEYFRAME_INTERVAL_MS / 1000,
    forceTranscode: true,
    // Rotation is baked into the frames, so the clip needs no matrix.
    allowTransformationMetadata: false,
    alpha: "discard",
    frameRate: plan.resampleFrameRate ? plan.frameRate : undefined,
    ...(source.hdr && sameSize
      ? {
          process: sdrCanvas(plan.width, plan.height),
          processedWidth: plan.width,
          processedHeight: plan.height,
        }
      : { width: plan.width, height: plan.height, fit: "fill" as const }),
  };
}

function audioOptions(
  source: Source,
  choice: ClipCodecChoice,
  plan: ClipPlan,
): ConversionAudioOptions {
  const audio = choice.audio;
  if (audio.mode === "none" || !source.audio) return { discard: true };
  // No quality and the same codec: Mediabunny copies the packets.
  if (audio.mode === "copy") return { codec: audio.codec };
  return {
    codec: audio.codec,
    quality: new Quality({ bitrate: plan.audioBitrate }),
    numberOfChannels: Math.min(2, Math.max(1, source.audio.channels)),
    sampleRate: AUDIO_SAMPLE_RATE,
    forceTranscode: true,
  };
}

const RELEVANT_DROPS = new Set([
  "unknown_source_codec",
  "undecodable_source_codec",
  "no_encodable_target_codec",
  "cannot_copy",
]);

/** One encoding pass of the trim, into memory. */
async function encodePass(
  source: Source,
  choice: ClipCodecChoice,
  plan: ClipPlan,
  onProgress: (progress: number) => void,
) {
  const output = new Output({
    format:
      choice.container === "webm"
        ? new WebMOutputFormat()
        : new Mp4OutputFormat({ fastStart: "in-memory" }),
    target: new BufferTarget(),
  });
  const conversion = await Conversion.init({
    input: source.input,
    output,
    tracks: "primary",
    trim: {
      start: source.origin + plan.startMs / 1000,
      end: source.origin + plan.endMs / 1000,
    },
    // Copied audio never reaches outside the trim.
    copy: { boundaryPolicy: "shrink" },
    // The server strips metadata again; nothing of the source's (GPS,
    // device) needs to travel at all.
    tags: {},
    showWarnings: false,
    video: videoOptions(source, choice, plan),
    audio: audioOptions(source, choice, plan),
  });
  running = conversion;
  try {
    checkAborted();
    for (const drop of conversion.discardedTracks) {
      if (!RELEVANT_DROPS.has(drop.reason)) continue;
      const undecodable =
        drop.reason === "undecodable_source_codec" ||
        drop.reason === "unknown_source_codec";
      if (drop.track.isVideoTrack()) {
        if (undecodable) throw new ClipEncodeError("clip_undecodable");
        throw new CodecFailed(`video: ${drop.reason}`);
      }
      if (drop.track.isAudioTrack() && choice.audio.mode !== "none") {
        if (undecodable) throw new ClipEncodeError("clip_audio_unsupported");
        throw new CodecFailed(`audio: ${drop.reason}`);
      }
    }
    if (!conversion.isValid) throw new CodecFailed("invalid conversion");
    conversion.onProgress = onProgress;
    try {
      await conversion.execute();
    } catch (error) {
      if (error instanceof ConversionCanceledError || aborted)
        throw new Aborted();
      throw new CodecFailed(
        error instanceof Error ? error.message : String(error),
      );
    }
    const buffer = output.target.buffer;
    if (!buffer) throw new CodecFailed("empty output");
    return new Blob([buffer], { type: output.format.mimeType });
  } finally {
    running = null;
  }
}

function progressReporter() {
  let state: ClipEncodeState = "reading";
  let lastValue = -1;
  let lastAt = 0;
  return {
    set(next: ClipEncodeState, progress = 0) {
      state = next;
      lastValue = progress;
      lastAt = Date.now();
      post({ type: "progress", progress, state });
    },
    pass(progress: number) {
      const now = Date.now();
      if (progress - lastValue < 0.01 && now - lastAt < 250) return;
      lastValue = progress;
      lastAt = now;
      post({ type: "progress", progress: Math.min(1, progress), state });
    },
  };
}

/** The poster on the clip's own timeline; the middle of the trim by default. */
function posterOnClip(
  trim: { startMs: number; durationMs: number },
  posterMs: number | undefined,
) {
  const requested = posterMs ?? trim.startMs + trim.durationMs / 2;
  const onClip = Math.round(requested - trim.startMs);
  return Math.min(Math.max(0, onClip), Math.max(0, trim.durationMs - 1));
}

/**
 * Where nothing can encode (Firefox on Android, Safari before 16.4), the
 * original goes up only if it already is a clip: the right codecs and
 * container, 60 s, 7 MiB, 1920 px, 60 fps and keyframes every 2.5 s. It
 * cannot be trimmed or lose its audio here.
 */
async function keepOriginal(
  file: Blob,
  options: ClipWorkerEncodeOptions,
  started: number,
): Promise<ClipEncodeResult> {
  const source = await readSource(file, { keyframes: false });
  try {
    let broken = clipRuleBroken({ ...source.facts, maxKeyframeGapMs: 0 });
    if (!broken) {
      source.facts.maxKeyframeGapMs = await keyframeGapMs(source.video);
      broken = clipRuleBroken(source.facts);
    }
    // A player's duration can differ from the container's by a frame, so a
    // trim within a quarter second of either end still means the whole file.
    const cuts =
      (options.startMs ?? 0) > WHOLE_FILE_TOLERANCE_MS ||
      (options.endMs ?? Infinity) <
        source.facts.durationMs - WHOLE_FILE_TOLERANCE_MS ||
      (options.removeAudio === true && source.facts.audioCodec !== null);
    const container = source.facts.container;
    const videoCodec = source.facts.videoCodec;
    if (broken || cuts || !container || !videoCodec)
      throw new ClipEncodeError(
        "clip_browser_unsupported",
        broken ?? "trim or audio removal needs an encoder",
      );
    return {
      blob: file.slice(
        0,
        file.size,
        container === "webm" ? "video/webm" : "video/mp4",
      ),
      container,
      videoCodec,
      audioCodec:
        source.facts.audioCodec === "opus" || source.facts.audioCodec === "aac"
          ? source.facts.audioCodec
          : null,
      width: source.facts.width,
      height: source.facts.height,
      durationMs: source.facts.durationMs,
      frameRate: Math.min(60, Math.round(source.facts.frameRate * 100) / 100),
      posterMs: posterOnClip(
        { startMs: 0, durationMs: source.facts.durationMs },
        options.posterMs,
      ),
      attempts: 0,
      elapsedMs: Math.round(performance.now() - started),
    };
  } finally {
    source.input.dispose();
  }
}

async function encode(
  file: Blob,
  options: ClipWorkerEncodeOptions,
): Promise<ClipEncodeResult> {
  const started = performance.now();
  const progress = progressReporter();
  progress.set("reading");
  let support = await detectSupport();
  checkAborted();
  if (!support.vp9 && !support.h264)
    return keepOriginal(file, options, started);

  const source = await readSource(file, { keyframes: false });
  try {
    checkAborted();
    const removeAudio = options.removeAudio === true;
    const first = chooseClipCodec(support, source.audio, removeAudio);
    if (!first) throw new ClipEncodeError("clip_audio_unsupported");
    let choice: ClipCodecChoice = first;
    const plan = (next: ClipCodecChoice, videoBitrate?: number) => {
      const planned = planClip({
        width: source.facts.width,
        height: source.facts.height,
        frameRate: source.facts.frameRate,
        durationMs: source.facts.durationMs,
        startMs: options.startMs,
        endMs: options.endMs,
        highFrameRate: options.highFrameRate,
        videoCodec: next.videoCodec,
        audio: next.audio,
      });
      return videoBitrate ? { ...planned, videoBitrate } : planned;
    };
    let current = plan(choice);
    let shrunk = false;
    let attempts = 0;
    let state: ClipEncodeState = "encoding";

    for (;;) {
      attempts += 1;
      progress.set(state);
      let blob: Blob;
      try {
        blob = await encodePass(source, choice, current, (value) =>
          progress.pass(value),
        );
      } catch (error) {
        if (!(error instanceof CodecFailed)) throw error;
        if (choice.container !== "webm")
          throw new ClipEncodeError("clip_encode_failed", error.message);
        // VP9 or Opus could not finish: the H.264 and AAC pair, once.
        support = { ...support, vp9: false };
        const fallback = chooseClipCodec(support, source.audio, removeAudio);
        if (!fallback)
          throw new ClipEncodeError("clip_encode_failed", error.message);
        choice = fallback;
        current = plan(choice, shrunk ? current.videoBitrate : undefined);
        state = "switching";
        continue;
      }

      progress.set("checking", 1);
      const result = await readSource(blob, { keyframes: true });
      result.input.dispose();
      // The size is the loop's business; every other rule must already hold,
      // and the audio must be there exactly when it was meant to be.
      const broken =
        clipRuleBroken({ ...result.facts, bytes: 1 }) ??
        ((result.facts.audioCodec !== null) !== (choice.audio.mode !== "none")
          ? "clip_tracks"
          : null);
      if (broken)
        throw new ClipEncodeError(
          "clip_encode_failed",
          `the result breaks ${broken}`,
        );
      if (blob.size > CLIP_MAX_BYTES) {
        if (shrunk)
          throw new ClipEncodeError(
            "clip_too_large",
            `${blob.size} bytes after ${attempts} passes`,
          );
        shrunk = true;
        current = {
          ...current,
          videoBitrate: shrinkVideoBitrate(current.videoBitrate, blob.size),
        };
        state = "shrinking";
        continue;
      }
      return {
        blob,
        container: choice.container,
        videoCodec: choice.videoCodec,
        audioCodec: choice.audio.mode === "none" ? null : choice.audio.codec,
        width: result.facts.width,
        height: result.facts.height,
        durationMs: result.facts.durationMs,
        frameRate: Math.min(60, Math.round(result.facts.frameRate * 100) / 100),
        posterMs: posterOnClip(current, options.posterMs),
        attempts,
        elapsedMs: Math.round(performance.now() - started),
      };
    }
  } finally {
    source.input.dispose();
  }
}

scope.addEventListener("message", (event) => {
  const request = event.data;
  if (request.type === "abort") {
    aborted = true;
    void running?.cancel();
    return;
  }
  if (request.type === "support") {
    void detectSupport().then((support) => post({ type: "support", support }));
    return;
  }
  void encode(request.file, request.options).then(
    (result) => post({ type: "done", result }),
    (error: unknown) => {
      if (error instanceof Aborted || aborted) post({ type: "aborted" });
      else if (error instanceof ClipEncodeError)
        post({ type: "error", code: error.code, detail: error.detail });
      else
        post({
          type: "error",
          code: "clip_encode_failed",
          detail: error instanceof Error ? error.message : String(error),
        });
    },
  );
});
