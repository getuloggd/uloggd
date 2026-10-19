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
  type InputAudioTrack,
  type InputTrack,
  type InputVideoTrack,
  type VideoSample,
} from "mediabunny";
import {
  avcConfig,
  avcConfigBroken,
  avcKeyPacketBroken,
  vp9KeyPacketBroken,
  type AvcConfig,
} from "./clip-bitstream";
import type {
  ClipEncodeResult,
  ClipEncodeState,
  ClipWorkerEncodeOptions,
  ClipWorkerReply,
  ClipWorkerRequest,
} from "./clip-encoder-protocol";
import {
  chooseClipCodec,
  clipPosterMs,
  planClip,
  shrinkVideoBitrate,
  type ClipCodecChoice,
  type ClipEncoderSupport,
  type ClipPlan,
  type ClipSourceAudio,
} from "./clip-plan";
import { blobReader, readMp4Layout } from "./clip-mp4";
import {
  CLIP_KEYFRAME_INTERVAL_MS,
  CLIP_UPLOAD_MAX_BYTES,
  ClipEncodeError,
  clipResultBroken,
  clipRuleBroken,
  type ClipContainer,
  type ClipFacts,
  type ClipRuleCode,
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
/**
 * How far the cut may move to start on a copied audio packet. A packet is 20
 * to 120 ms; audio that only starts later than this starts late in the source,
 * which no shift fixes.
 */
const AUDIO_ALIGN_MAX_S = 0.25;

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

/** The server takes AAC-LC only (what WebCodecs encodes and phones record); HE-AAC is another codec to it. */
async function audioCodecName(track: InputAudioTrack) {
  const codec = await track.getCodec();
  if (codec !== "aac") return codec;
  const parameters = await track.getCodecParameterString();
  return parameters !== null && /^mp4a\.40\.0?2$/.test(parameters)
    ? "aac"
    : `aac (${parameters ?? "unknown profile"})`;
}

type Source = {
  input: Input;
  file: Blob;
  video: InputVideoTrack;
  audioTrack: InputAudioTrack | null;
  audio: ClipSourceAudio | null;
  /**
   * Where the form's times start, in seconds: the video's first timestamp,
   * never before zero. Not the file's first timestamp: AAC priming puts the
   * audio about 21 ms before zero, and a cut from there starts the video
   * 21 ms late, which an MP4 can only say with an empty edit before it. The
   * encoder's clips never have one.
   */
  origin: number;
  /** From the origin to where the last track ends. */
  durationMs: number;
  /** Display size, after rotation. */
  width: number;
  height: number;
  frameRate: number;
  hdr: boolean;
};

/** Opens a file and reads what planning a clip needs; nothing is decoded. */
async function readSource(file: Blob): Promise<Source> {
  const input = new Input({
    source: new BlobSource(file),
    formats: SOURCE_FORMATS,
  });
  try {
    try {
      await input.getFormat();
    } catch {
      throw new ClipEncodeError("clip_unreadable");
    }
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new ClipEncodeError("clip_no_video");
    const audioTrack = await input.getPrimaryAudioTrack();
    const origin = Math.max(0, await video.getFirstTimestamp());
    const end = await input.computeDuration();
    const audio = audioTrack
      ? {
          codec: await audioCodecName(audioTrack),
          channels: await audioTrack.getNumberOfChannels(),
          bitrate:
            (await audioTrack.getBitrate()) ??
            ((await audioTrack.computePacketStats(256)).averageBitrate || null),
        }
      : null;
    return {
      input,
      file,
      video,
      audioTrack,
      audio,
      origin,
      durationMs: Math.round(Math.max(0, end - origin) * 1000),
      width: await video.getDisplayWidth(),
      height: await video.getDisplayHeight(),
      frameRate: (await video.computeFrameRateMetrics()).bestGuessFrameRate,
      hdr: await video.hasHighDynamicRange(),
    };
  } catch (error) {
    input.dispose();
    throw error;
  }
}

function bytesOf(source: AllowSharedBufferSource) {
  return ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source);
}

/**
 * The video's keyframes from zero to its end, as the server reads them: the
 * longest gap, and the first rule the codec configuration or a keyframe's
 * header breaks.
 */
async function scanVideo(
  track: InputVideoTrack,
  codec: ClipVideoCodec | null,
): Promise<{ maxGapMs: number; broken: ClipRuleCode | null }> {
  let broken: ClipRuleCode | null = null;
  let avc: AvcConfig | null = null;
  if (codec === "h264") {
    const description = (await track.getDecoderConfig())?.description;
    avc = description ? avcConfig(bytesOf(description)) : null;
    broken = avcConfigBroken(avc);
  }
  const sink = new EncodedPacketSink(track);
  const options = { metadataOnly: codec !== "vp9" && !avc };
  const end = await track.computeDuration();
  let previous = 0;
  let gap = 0;
  let packet = await sink.getFirstKeyPacket(options);
  while (packet) {
    checkAborted();
    gap = Math.max(gap, packet.timestamp - previous);
    previous = Math.max(previous, packet.timestamp);
    if (!broken && codec === "vp9") broken = vp9KeyPacketBroken(packet.data);
    else if (!broken && avc) broken = avcKeyPacketBroken(packet.data, avc);
    packet = await sink.getNextKeyPacket(packet, options);
  }
  return {
    maxGapMs: Math.round(Math.max(gap, end - previous) * 1000),
    broken,
  };
}

/**
 * Everything the rules ask of a file that would be uploaded as it is: an
 * encoded result, or an original kept where nothing can encode. Reads the
 * MP4 layout and every keyframe, so it is only asked of files under 7 MiB.
 */
async function readClipFacts(source: Source): Promise<ClipFacts> {
  const { input, file, video } = source;
  let container = containerOf(await input.getFormat());
  let declaredDurationMs: number | null;
  let leadingEmptyEditMs = 0;
  if (container === "mp4") {
    const layout = await readMp4Layout(blobReader(file), file.size);
    if (layout.refused) container = null;
    declaredDurationMs = layout.declaredDurationMs;
    leadingEmptyEditMs = layout.leadingEmptyEditMs;
  } else {
    const declared = await input.getDurationFromMetadata();
    declaredDurationMs = declared === null ? null : Math.round(declared * 1000);
  }
  const tracks = await input.getTracks();
  const videoCodec = videoCodecOf(await video.getCodec());
  const scan = await scanVideo(video, videoCodec);
  const first = await new EncodedPacketSink(video).getFirstPacket({
    metadataOnly: true,
  });
  const end = await input.computeDuration();
  return {
    container,
    videoCodec,
    audioCodec: source.audio ? (source.audio.codec ?? "unknown") : null,
    audioChannels: source.audio?.channels ?? 0,
    videoTracks: tracks.filter((track) => track.isVideoTrack()).length,
    audioTracks: tracks.filter((track) => track.isAudioTrack()).length,
    otherTracks: tracks.filter(
      (track) => !track.isVideoTrack() && !track.isAudioTrack(),
    ).length,
    width: source.width,
    height: source.height,
    codedWidth: await video.getCodedWidth(),
    codedHeight: await video.getCodedHeight(),
    durationMs: Math.round(Math.max(0, end) * 1000),
    declaredDurationMs,
    videoStartMs: (first?.timestamp ?? 0) * 1000,
    leadingEmptyEditMs,
    frameRate: source.frameRate,
    startsOnKeyframe: first?.type === "key",
    maxKeyframeGapMs: scan.maxGapMs,
    streamBroken: scan.broken,
    bytes: file.size,
  };
}

/** What a track's packets weigh together. */
async function trackBytes(track: InputTrack) {
  let bytes = 0;
  const sink = new EncodedPacketSink(track);
  for await (const packet of sink.packets(undefined, undefined, {
    metadataOnly: true,
  }))
    bytes += packet.byteLength;
  return bytes;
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
  const sameSize = plan.width === source.width && plan.height === source.height;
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

/**
 * Where the cut starts, in seconds on the source. Copied audio starts on its
 * first whole packet at or after the asked start, so the cut moves there (by
 * a packet at most): the audio then starts at zero with the video, rather
 * than a few milliseconds after it, which an MP4 can only say with an empty
 * edit.
 */
async function cutStart(
  source: Source,
  choice: ClipCodecChoice,
  start: number,
) {
  if (choice.audio.mode !== "copy" || !source.audioTrack) return start;
  const sink = new EncodedPacketSink(source.audioTrack);
  const options = { metadataOnly: true } as const;
  let packet =
    (await sink.getPacket(start, options)) ??
    (await sink.getFirstPacket(options));
  while (packet && packet.timestamp < start)
    packet = await sink.getNextPacket(packet, options);
  return packet && packet.timestamp - start <= AUDIO_ALIGN_MAX_S
    ? packet.timestamp
    : start;
}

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
      start: await cutStart(
        source,
        choice,
        source.origin + plan.startMs / 1000,
      ),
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

/**
 * Where nothing can encode (Firefox on Android, Safari before 16.4), the
 * original goes up only if it already is a clip the server takes as it is:
 * the codecs, profiles and container layout, 60 s, 7 MiB less the sanitize
 * margin, 16 to 1920 px, 60 fps and keyframes every 2.5 s from zero. It
 * cannot be trimmed or lose its audio here.
 */
async function keepOriginal(
  file: Blob,
  options: ClipWorkerEncodeOptions,
  started: number,
): Promise<ClipEncodeResult> {
  // Heavier than the cap: refused before a byte of it is read.
  if (file.size > CLIP_UPLOAD_MAX_BYTES)
    throw new ClipEncodeError("clip_browser_unsupported", "clip_size");
  const source = await readSource(file);
  try {
    const facts = await readClipFacts(source);
    const broken = clipRuleBroken(facts);
    // A player's duration can differ from the container's by a frame, so a
    // trim within a quarter second of either end still means the whole file.
    const cuts =
      (options.startMs ?? 0) > WHOLE_FILE_TOLERANCE_MS ||
      (options.endMs ?? Infinity) <
        source.durationMs - WHOLE_FILE_TOLERANCE_MS ||
      (options.removeAudio === true && facts.audioCodec !== null);
    const container = facts.container;
    const videoCodec = facts.videoCodec;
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
        facts.audioCodec === "opus" || facts.audioCodec === "aac"
          ? facts.audioCodec
          : null,
      width: facts.width,
      height: facts.height,
      durationMs: facts.durationMs,
      frameRate: Math.min(60, Math.round(facts.frameRate * 100) / 100),
      // The form's times start at the video's first frame; the file's own
      // timeline, which the server reads, starts at zero.
      posterMs: clipPosterMs(
        {
          startMs: -Math.round(source.origin * 1000),
          durationMs: facts.durationMs,
        },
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

  const source = await readSource(file);
  try {
    checkAborted();
    const removeAudio = options.removeAudio === true;
    const first = chooseClipCodec(support, source.audio, removeAudio);
    if (!first) throw new ClipEncodeError("clip_audio_unsupported");
    let choice: ClipCodecChoice = first;
    const plan = (next: ClipCodecChoice, videoBitrate?: number) => {
      const planned = planClip({
        width: source.width,
        height: source.height,
        frameRate: source.frameRate,
        durationMs: source.durationMs,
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
        // H.264 starts from the smaller bitrate when VP9 already needed one,
        // and gets a size retry of its own.
        current = plan(choice, shrunk ? current.videoBitrate : undefined);
        shrunk = false;
        state = "switching";
        continue;
      }

      progress.set("checking", 1);
      const over = blob.size > CLIP_UPLOAD_MAX_BYTES;
      const result = await readSource(blob);
      let facts: ClipFacts;
      let audioBytes = 0;
      try {
        facts = await readClipFacts(result);
        if (over && result.audioTrack)
          audioBytes = await trackBytes(result.audioTrack);
      } finally {
        result.input.dispose();
      }
      // The size is the loop's business; every other rule must already hold,
      // and the audio must be there exactly when it was meant to be.
      const broken =
        clipResultBroken({ ...facts, bytes: 1 }) ??
        ((facts.audioCodec !== null) !== (choice.audio.mode !== "none")
          ? "clip_tracks"
          : null);
      if (broken)
        throw new ClipEncodeError(
          "clip_encode_failed",
          `the result breaks ${broken}`,
        );
      if (over) {
        const videoBitrate = shrinkVideoBitrate(
          current.videoBitrate,
          blob.size,
          audioBytes,
        );
        if (shrunk || !videoBitrate)
          throw new ClipEncodeError(
            "clip_too_large",
            `${blob.size} bytes after ${attempts} passes`,
          );
        shrunk = true;
        current = { ...current, videoBitrate };
        state = "shrinking";
        continue;
      }
      return {
        blob,
        container: choice.container,
        videoCodec: choice.videoCodec,
        audioCodec: choice.audio.mode === "none" ? null : choice.audio.codec,
        width: facts.width,
        height: facts.height,
        durationMs: facts.durationMs,
        frameRate: Math.min(60, Math.round(facts.frameRate * 100) / 100),
        posterMs: clipPosterMs(current, options.posterMs),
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
