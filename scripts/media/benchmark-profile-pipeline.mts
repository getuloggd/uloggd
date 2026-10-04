import sharp from "sharp";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { availableParallelism } from "node:os";
import nextEnv from "@next/env";
import { screenProfileImage } from "../../src/server/media/server-image-screening";
import { processUserImage } from "../../src/server/media/user-image";

const argument = (name: string, fallback: number) =>
  Math.max(
    1,
    Math.min(
      12,
      Number(
        process.argv
          .find((value) => value.startsWith(name + "="))
          ?.split("=")[1],
      ) || fallback,
    ),
  );
const samples = argument("--samples", 3),
  concurrency = Math.min(2, argument("--concurrency", 1));
const screening = process.argv.includes("--screen"),
  blob = process.argv.includes("--blob");
nextEnv.loadEnvConfig(process.cwd(), true);
const selected = process.argv
  .find((value) => value.startsWith("--select="))
  ?.slice(9)
  .split(",");
const wanted = (name: string) => !selected || selected.includes(name);
if (concurrency === 2 && Number(process.env.IMAGE_PROCESSING_CONCURRENCY) !== 2)
  throw new Error(
    "Set IMAGE_PROCESSING_CONCURRENCY=2 for a concurrency-two benchmark",
  );
type Fixture = { name: string; mime: string; bytes: Buffer };
const fixtures: Fixture[] = [];
for (const [name, format, width, height, alpha] of [
  ["jpeg-small", "jpeg", 256, 256, 1],
  ["png-large", "png", 2400, 1600, 1],
  ["transparent-png", "png", 512, 512, 0.4],
  ["avif", "avif", 512, 512, 1],
] as const) {
  if (!wanted(name)) continue;
  const bytes = await sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 35, g: 115, b: 175, alpha },
    },
  })
    [format]()
    .toBuffer();
  fixtures.push({ name, mime: "image/" + format, bytes });
}
const animations = [
  ["gif-10", 320, 240, 10, "gif", false, 100],
  ["gif-50", 320, 240, 50, "gif", false, 100],
  ["gif-100", 320, 240, 100, "gif", false, 100],
  ["gif-hires", 800, 600, 50, "gif", false, 100],
  ["gif-duplicates", 320, 240, 100, "gif", true, 100],
  ["gif-short-delay", 320, 240, 10, "gif", false, 20],
  ["webp-50", 320, 240, 50, "webp", false, 100],
  ...(process.argv.includes("--stress")
    ? [["gif-max-pixels", 360, 360, 300, "gif", true, 20] as const]
    : []),
] as const;
for (const [
  name,
  width,
  height,
  frames,
  format,
  duplicates,
  delay,
] of animations) {
  if (!wanted(name)) continue;
  const pixels = Buffer.alloc(width * height * frames * 4, 255);
  for (let frame = 0; frame < frames; frame++)
    for (let y = 20; y < 60; y++)
      for (
        let x = 20 + (duplicates ? frame % 2 : frame);
        x < 60 + (duplicates ? frame % 2 : frame);
        x++
      ) {
        const offset = ((frame * height + y) * width + x) * 4;
        pixels[offset] = 30;
        pixels[offset + 1] = 85;
        pixels[offset + 2] = 155;
      }
  const source = sharp(pixels, {
    animated: true,
    raw: { width, height: height * frames, pageHeight: height, channels: 4 },
  });
  const bytes =
    format === "gif"
      ? await source
          .gif({
            delay: Array(frames).fill(delay),
            loop: 2,
            keepDuplicateFrames: true,
          })
          .toBuffer()
      : await source
          .webp({ delay: Array(frames).fill(delay), loop: 2 })
          .toBuffer();
  if ((await sharp(bytes).metadata()).pages !== frames)
    throw new Error("Benchmark fixture lost frames");
  fixtures.push({ name, mime: "image/" + format, bytes });
}
const supplied = process.argv
  .find((value) => value.startsWith("--input="))
  ?.slice(8);
if (supplied && wanted("supplied-gif"))
  fixtures.push({
    name: "supplied-gif",
    mime: "image/gif",
    bytes: await readFile(supplied),
  });
if (!fixtures.length) throw new Error("No selected benchmark fixtures");
const percentile = (rows: number[], fraction: number) =>
  rows.toSorted((a, b) => a - b)[
    Math.min(rows.length - 1, Math.floor(rows.length * fraction))
  ];
const report: {
  sample: string;
  measurements: Record<string, number | boolean | null>[];
  p50Ms: number;
  p95Ms: number;
}[] = [];
const directory = ".migration-artifacts/infrastructure-media";
await mkdir(directory, { recursive: true });
const owner = randomUUID();
for (const fixture of fixtures) {
  const measurements: Record<string, number | boolean | null>[] = [];
  for (let iteration = 0; iteration < samples; iteration++) {
    const runs = Array.from({ length: concurrency }, async () => {
      const started = performance.now();
      const result = screening
        ? await screenProfileImage(fixture.bytes, "avatar", fixture.mime, {
            forceScreening: true,
          })
        : null;
      if (result?.verdict.sensitive)
        throw new Error("Benign benchmark fixture rejected");
      const image =
        result?.image ??
        (await processUserImage(fixture.bytes, "avatar", fixture.mime));
      let blobMs = 0;
      if (blob) {
        const storage =
          await import("../../src/integrations/square/square-blob");
        const started = performance.now();
        const uploaded = await storage.uploadImage(image, owner, "avatar");
        blobMs = performance.now() - started;
        await storage.removeImage(uploaded.key, owner);
      }
      return {
        totalMs: Math.round(performance.now() - started),
        processMs: image.processingMs,
        ...image.timings,
        frames: image.frames,
        inputBytes: fixture.bytes.length,
        outputBytes: image.optimizedBytes,
        ...(result?.screening ?? {}),
        blobMs: Math.round(blobMs),
        peakRssBytes: process.resourceUsage().maxRSS * 1024,
      };
    });
    measurements.push(...(await Promise.all(runs)));
  }
  const times = measurements.map((row) => Number(row.totalMs));
  const row = {
    sample: fixture.name,
    measurements,
    p50Ms: Math.round(percentile(times, 0.5)),
    p95Ms: Math.round(percentile(times, 0.95)),
  };
  report.push(row);
  console.info("media.benchmark.sample", row);
  const label = selected
    ? "-" + selected.join("-").replace(/[^a-z0-9-]/gi, "")
    : "";
  await writeFile(
    directory +
      `/media-suite-c${concurrency}-s${process.env.SHARP_CONCURRENCY ?? 2}-${screening ? "screen" : "encode"}${label}.json`,
    JSON.stringify(
      {
        platform: process.platform,
        runtime: process.version,
        cores: availableParallelism(),
        samples,
        concurrency,
        sharpConcurrency: Number(process.env.SHARP_CONCURRENCY) || 2,
        screening,
        blob,
        includesDeleteTimeInTotal: blob,
        report,
      },
      null,
      2,
    ),
  );
}
