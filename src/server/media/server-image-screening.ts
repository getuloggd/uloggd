import { acquireImageSlot, loadSharp } from "./image-processing";
import {
  processUserImageInSlot,
  InvalidUserImageError,
  type ImageProcessingOptions,
} from "./user-image";
import { verdictFor } from "@/features/media/image-sensitivity";
import {
  screeningViews,
  SCREENING_INPUT,
  type ScreeningFrame,
} from "./server-image-views";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join, sep } from "node:path";

const MAX_PIXELS = 40_000_000;
export const PROFILE_SCREENING_VERSION =
  "mobilenet-v2-nsfwjs-4.3-views7-policy-v1";

type Model = Awaited<ReturnType<(typeof import("nsfwjs"))["load"]>>;
let modelPromise: Promise<Model> | null = null;
type Verdict = Awaited<ReturnType<typeof classifyAnimation>>;
const verifiedImages = new Map<string, { verdict: Verdict; expires: number }>();
const analyses = new Map<string, Promise<Verdict>>();

/** Only verdicts computed here are reusable. Client predictions are never trusted. */
async function verifiedVerdict(
  processed: Buffer,
  onFrame?: () => void,
  force = false,
): Promise<Verdict> {
  // Benchmarks can explicitly perform real inference on repeat samples.
  // No request input is ever mapped to this server option.
  if (force) return classifyAnimation(processed, onFrame);
  const key =
    PROFILE_SCREENING_VERSION +
    ":" +
    createHash("sha256").update(processed).digest("hex");
  const cached = verifiedImages.get(key);
  if (cached && cached.expires > Date.now()) {
    verifiedImages.delete(key);
    verifiedImages.set(key, cached);
    return {
      ...cached.verdict,
      metrics: {
        ...cached.verdict.metrics,
        decodeMs: 0,
        screenMs: 0,
        screeningInputs: 0,
        cacheHit: true,
      },
    };
  }
  const pending = analyses.get(key);
  if (pending) return pending;
  const analysis = classifyAnimation(processed, onFrame)
    .then((verdict) => {
      verifiedImages.set(key, {
        verdict,
        expires: Date.now() + 15 * 60 * 1000,
      });
      while (verifiedImages.size > 512)
        verifiedImages.delete(verifiedImages.keys().next().value!);
      return verdict;
    })
    .finally(() => analyses.delete(key));
  analyses.set(key, analysis);
  return analysis;
}

/**
 * The folder holding the wasm backend's binaries: beside the package as Node
 * resolves it from the server's directory, wherever the dependencies are.
 *
 * It used to be `process.cwd()/node_modules/...`, the standalone tree's own
 * copy. On 2026-10-23 the replicas came back from a restart without that copy
 * and with the dependencies installed at the app's root: every module still
 * loaded, since Node looks up the tree, but this one joined path did not
 * exist, so every avatar, banner and shot was refused as "processing
 * unavailable".
 */
export function wasmBackendDirectory(from = process.cwd()) {
  const entry = createRequire(join(from, "package.json")).resolve(
    "@tensorflow/tfjs-backend-wasm",
  );
  return dirname(entry) + sep;
}

async function loadModel() {
  if (!modelPromise)
    modelPromise = (async () => {
      const tf = await import("@tensorflow/tfjs");
      if (process.env.NODE_ENV === "production") tf.enableProdMode();
      // SIMD inference avoids the slow JavaScript CPU backend and native addons.
      const wasm = await import("@tensorflow/tfjs-backend-wasm");
      wasm.setWasmPaths(wasmBackendDirectory());
      wasm.setThreadsCount(2);
      // Without the wasm binaries the JavaScript CPU backend still screens,
      // seconds slower per image, rather than refusing every upload.
      if (!(await tf.setBackend("wasm").catch(() => false))) {
        console.error("media.screening.backend", { fallback: "cpu" });
        if (!(await tf.setBackend("cpu")))
          throw new Error("image screening backend unavailable");
      }
      await tf.ready();
      const nsfw = await import("nsfwjs");
      return nsfw.load("MobileNetV2");
    })().catch((error) => {
      modelPromise = null;
      throw error;
    });
  return modelPromise;
}

async function classifyNormalizedImage(
  processed: Buffer | ScreeningFrame,
  seenInputs?: Set<string>,
  countInput: () => void = () => {},
) {
  const tf = await import("@tensorflow/tfjs");
  const model = await loadModel();
  for await (const raw of screeningViews(processed, seenInputs)) {
    const image = tf.tensor3d(
      Int32Array.from(raw),
      [SCREENING_INPUT, SCREENING_INPUT, 3],
      "int32",
    );
    try {
      countInput();
      const predictions = await model.classify(image);
      const classes = new Set<string>(
        predictions.map((prediction) => prediction.className),
      );
      if (
        predictions.length !== 5 ||
        classes.size !== 5 ||
        !["Porn", "Hentai", "Sexy", "Neutral", "Drawing"].every((name) =>
          classes.has(name),
        ) ||
        predictions.some(
          ({ probability }) =>
            !Number.isFinite(probability) || probability < 0 || probability > 1,
        )
      ) {
        throw new Error("invalid image screening predictions");
      }
      const verdict = verdictFor(predictions);
      if (verdict.sensitive) return verdict;
    } finally {
      image.dispose();
    }
  }
  return { sensitive: false, reason: null, checked: true };
}

/** Frames classified in an animation; a still image is one frame. */
export const ANIMATION_SAMPLE_FRAMES = 6;

/**
 * Which frames of an animation are classified: the first, the last and
 * evenly spaced ones between them, in order, without repeats.
 */
export function sampleFrames(pages: number, size = ANIMATION_SAMPLE_FRAMES) {
  const count = Math.max(1, Math.min(pages, size));
  if (count === 1) return [0];
  return [
    ...new Set(
      Array.from({ length: count }, (_, index) =>
        Math.round((index * (pages - 1)) / (count - 1)),
      ),
    ),
  ];
}

/** Classify a sample of the frames that will be published. */
async function classifyAnimation(processed: Buffer, onFrame?: () => void) {
  const started = performance.now();
  let screeningInputs = 0;
  const sharp = await loadSharp();
  const metadata = await sharp(processed, { animated: true }).metadata();
  const pages = metadata.pages ?? 1;
  const swap = pages === 1 && (metadata.orientation ?? 0) >= 5;
  const width = (swap ? metadata.height : metadata.width) ?? 0;
  const height =
    (swap ? metadata.width : (metadata.pageHeight ?? metadata.height)) ?? 0;
  if (
    !metadata.width ||
    !metadata.height ||
    pages > 300 ||
    width * height * pages > MAX_PIXELS
  )
    throw new InvalidUserImageError("image or animation too large");
  // A sample, not every frame: a long GIF classified frame by frame took
  // minutes. The first and last frames and evenly spaced ones between them
  // (at most ANIMATION_SAMPLE_FRAMES) are decoded one at a time and
  // classified; anything the sample misses is left to reports.
  const stride = width * height * 4;
  const sample = sampleFrames(pages);
  let decodeMs = 0;
  const seen = new Set<string>();
  const seenInputs = new Set<string>();
  for (const first of sample) {
    const count = 1;
    const decodeStarted = performance.now();
    const decoded = await sharp(processed, {
      page: first,
      pages: count,
      limitInputPixels: MAX_PIXELS,
    })
      .rotate()
      .toColourspace("srgb")
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    decodeMs += Math.round(performance.now() - decodeStarted);
    if (decoded.info.width !== width || decoded.info.height !== height * count)
      throw new InvalidUserImageError("invalid animation dimensions");
    for (let page = 0; page < count; page += 1) {
      onFrame?.();
      const frame = decoded.data.subarray(page * stride, (page + 1) * stride);
      const digest = createHash("sha256").update(frame).digest("hex");
      if (seen.has(digest)) continue;
      seen.add(digest);
      const verdict = await classifyNormalizedImage(
        { data: frame, width, height, channels: 4 },
        seenInputs,
        () => {
          screeningInputs++;
        },
      );
      if (verdict.sensitive)
        return {
          verdict,
          metrics: {
            decodeMs,
            screenMs: Math.round(performance.now() - started),
            screeningInputs,
            cacheHit: false,
          },
        };
    }
  }
  return {
    verdict: { sensitive: false, reason: null, checked: true },
    metrics: {
      decodeMs,
      screenMs: Math.round(performance.now() - started),
      screeningInputs,
      cacheHit: false,
    },
  };
}

/**
 * Classify frames decoded from something about to be published, a clip's
 * keyframes and its poster (user-clip.ts): each with the views a picture
 * gets, in order, stopping at the first sensitive one. Identical frames,
 * and identical model inputs across them, are classified once. Runs in the
 * caller's slot (the clip slot), not the image one.
 */
export async function classifyFrames(frames: ScreeningFrame[]) {
  const started = performance.now();
  let screeningInputs = 0;
  const seen = new Set<string>();
  const seenInputs = new Set<string>();
  const metrics = () => ({
    screenMs: Math.round(performance.now() - started),
    screeningInputs,
    frames: seen.size,
  });
  for (const frame of frames) {
    const digest = createHash("sha256").update(frame.data).digest("hex");
    if (seen.has(digest)) continue;
    seen.add(digest);
    const verdict = await classifyNormalizedImage(frame, seenInputs, () => {
      screeningInputs++;
    });
    if (verdict.sensitive) return { verdict, metrics: metrics() };
  }
  return {
    verdict: { sensitive: false, reason: null, checked: true },
    metrics: metrics(),
  };
}

/** Classify the exact bytes that an upload route is about to publish. */
export async function classifyPublishedImage(processed: Buffer) {
  const release = await acquireImageSlot({ timeoutMs: 2000, maxQueued: 2 });
  try {
    return (await verifiedVerdict(processed)).verdict;
  } finally {
    release();
  }
}

export { InvalidUserImageError as InvalidProfileImageError };

/**
 * The kinds a profile page shows whole and cannot veil: a sensitive verdict
 * is a refusal (the route answers 422), not a flag as on a screenshot.
 */
export type ScreenedImageKind = "avatar" | "banner" | "layout";

/** Decode once, publish only the normalized bytes that were classified. */
export async function screenProfileImage(
  input: Buffer,
  kind: ScreenedImageKind,
  mime?: string,
  options: ImageProcessingOptions = {},
) {
  const queueStarted = performance.now();
  const release = await acquireImageSlot({ timeoutMs: 2000, maxQueued: 2 });
  const queueMs = Math.round(performance.now() - queueStarted);
  try {
    const image = await processUserImageInSlot(input, kind, mime, options);
    options.onPhase?.("screening");
    const screening = await verifiedVerdict(
      image.buffer,
      () => options.onPhase?.("screening"),
      options.forceScreening,
    );
    console.info("media.screen.complete", {
      kind,
      animated: image.animated,
      frames: image.frames,
      queueMs,
      ...screening.metrics,
    });
    return {
      processed: image.buffer,
      image,
      verdict: screening.verdict,
      screening: { ...screening.metrics, queueMs },
    };
  } finally {
    release();
  }
}
