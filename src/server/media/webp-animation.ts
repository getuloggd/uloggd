import { createHash } from "node:crypto";
import type sharp from "sharp";

function chunk(name: string, payload: Buffer) {
  const header = Buffer.alloc(8);
  header.write(name, 0, "ascii");
  header.writeUInt32LE(payload.length, 4);
  return Buffer.concat([
    header,
    payload,
    ...(payload.length % 2 ? [Buffer.alloc(1)] : []),
  ]);
}

function frameChunks(encoded: Buffer) {
  if (
    encoded.toString("ascii", 0, 4) !== "RIFF" ||
    encoded.toString("ascii", 8, 12) !== "WEBP" ||
    encoded.readUInt32LE(4) + 8 !== encoded.length
  )
    throw new Error("Invalid encoded WebP frame");
  const parts: Buffer[] = [];
  let alpha = false;
  let bitstreams = 0;
  for (let offset = 12; offset < encoded.length;) {
    if (offset + 8 > encoded.length) throw new Error("Incomplete WebP chunk");
    const name = encoded.toString("ascii", offset, offset + 4);
    const size = encoded.readUInt32LE(offset + 4);
    const end = offset + 8 + size + (size % 2);
    if (end > encoded.length) throw new Error("Incomplete WebP payload");
    if (name === "ALPH" || name === "VP8 " || name === "VP8L") {
      parts.push(encoded.subarray(offset, end));
      if (name === "ALPH") alpha = true;
      else {
        bitstreams++;
        if (name === "VP8L") {
          if (size < 5) throw new Error("Incomplete lossless WebP header");
          alpha ||= Boolean(encoded.readUInt32LE(offset + 9) & (1 << 28));
        }
      }
    }
    offset = end;
  }
  if (bitstreams !== 1) throw new Error("Expected one encoded WebP frame");
  return { data: Buffer.concat(parts), alpha };
}

/**
 * libwebp merges consecutive identical frames. In that case, reuse the already
 * decoded pixels and mux full replacement frames to retain every delay/frame.
 * Container layout: https://developers.google.com/speed/webp/docs/riff_container
 * Only trusted Sharp output is parsed here, never the original uploaded file.
 */
export async function encodeWebpWithExactFrames(
  codec: typeof sharp,
  pixels: Buffer,
  options: {
    width: number;
    height: number;
    channels: 3 | 4;
    delay: number[];
    loop: number;
    quality: number;
    effort: number;
    maxBytes: number;
  },
): Promise<Buffer | null> {
  const { width, height, channels, delay, loop, quality, effort, maxBytes } =
    options;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 0x1000000 ||
    height > 0x1000000 ||
    delay.length < 2 ||
    delay.length > 300 ||
    !Number.isInteger(loop) ||
    loop < 0 ||
    loop > 65535 ||
    delay.some((ms) => !Number.isInteger(ms) || ms < 1 || ms > 0xffffff) ||
    pixels.length !== width * height * channels * delay.length
  )
    throw new Error("Invalid animation geometry");
  const encodedFrames = new Map<string, ReturnType<typeof frameChunks>>();
  const frames: Buffer[] = [];
  const stride = width * height * channels;
  let alpha = false;
  let length = 12 + 18 + 14;
  for (let index = 0; index < delay.length; index++) {
    const raw = pixels.subarray(index * stride, (index + 1) * stride);
    const key = createHash("sha256").update(raw).digest("hex");
    let encoded = encodedFrames.get(key);
    if (!encoded) {
      encoded = frameChunks(
        await codec(raw, { raw: { width, height, channels } })
          .webp({ quality, effort, alphaQuality: 100, smartSubsample: true })
          .toBuffer(),
      );
      encodedFrames.set(key, encoded);
    }
    alpha ||= encoded.alpha;
    const header = Buffer.alloc(16);
    header.writeUIntLE(width - 1, 6, 3);
    header.writeUIntLE(height - 1, 9, 3);
    header.writeUIntLE(delay[index], 12, 3);
    header[15] = 0x02; // Replace the whole canvas; preserve transparent pixels.
    const frame = chunk("ANMF", Buffer.concat([header, encoded.data]));
    length += frame.length;
    if (length > maxBytes) return null;
    frames.push(frame);
  }
  const extended = Buffer.alloc(10);
  extended[0] = 0x02 | (alpha ? 0x10 : 0);
  extended.writeUIntLE(width - 1, 4, 3);
  extended.writeUIntLE(height - 1, 7, 3);
  const animation = Buffer.alloc(6);
  animation.writeUInt16LE(loop, 4);
  const riff = Buffer.alloc(12);
  riff.write("RIFF", 0, "ascii");
  riff.writeUInt32LE(length - 8, 4);
  riff.write("WEBP", 8, "ascii");
  return Buffer.concat(
    [riff, chunk("VP8X", extended), chunk("ANIM", animation), ...frames],
    length,
  );
}
