import { loadSharp } from "./image-processing";
import { createHash } from "node:crypto";

export const SCREENING_INPUT = 224;
export type ScreeningFrame = {
  data: Buffer;
  width: number;
  height: number;
  channels: 3 | 4;
};

/** Bounded, sequential views of the published bytes, never replacement uploads. */
async function* candidateViews(processed: Buffer | ScreeningFrame) {
  const sharp = await loadSharp();
  const input = Buffer.isBuffer(processed)
    ? sharp(processed, { limitInputPixels: 40_000_000 }).rotate()
    : sharp(processed.data, {
        raw: {
          width: processed.width,
          height: processed.height,
          channels: processed.channels,
        },
      });
  const source = await input
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .resize({
      width: 768,
      height: 768,
      fit: "inside",
      withoutEnlargement: true,
    })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = source.info;
  const fromSource = () =>
    sharp(source.data, { raw: { width, height, channels } });
  const raw = (image: ReturnType<typeof sharp>) =>
    image
      .resize(SCREENING_INPUT, SCREENING_INPUT, { fit: "fill" })
      .toColourspace("srgb")
      .removeAlpha()
      .raw()
      .toBuffer();

  yield await raw(fromSource());
  // Large uniform borders must not shrink the actual content out of view.
  if (width >= 3 && height >= 3) {
    const trimmed = await fromSource()
      .trim({ threshold: 10 })
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (
      trimmed.info.width > 1 &&
      trimmed.info.height > 1 &&
      (trimmed.info.width < width || trimmed.info.height < height)
    )
      yield await raw(
        sharp(trimmed.data, {
          raw: {
            width: trimmed.info.width,
            height: trimmed.info.height,
            channels: trimmed.info.channels,
          },
        }),
      );
  }
  // Colour casts and mild loss of contrast should not be the only view.
  yield await raw(fromSource().normalise().sharpen({ sigma: 1 }));
  const monochrome = await fromSource()
    .greyscale()
    .normalise()
    .sharpen({ sigma: 1 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  yield await raw(
    sharp(monochrome.data, {
      raw: {
        width: monochrome.info.width,
        height: monochrome.info.height,
        channels: monochrome.info.channels,
      },
    }),
  );
  const side = Math.min(width, height);
  if (width !== height)
    yield await raw(
      fromSource().extract({
        left: Math.floor((width - side) / 2),
        top: Math.floor((height - side) / 2),
        width: side,
        height: side,
      }),
    );
  // Panoramas and tall collages otherwise shrink local content into a sliver.
  if (Math.max(width, height) / side >= 1.5) {
    for (const end of [0, 1]) {
      yield await raw(
        fromSource()
          .extract({
            left: width > height ? end * (width - side) : 0,
            top: height > width ? end * (height - side) : 0,
            width: side,
            height: side,
          })
          .normalise()
          .sharpen({ sigma: 1 }),
      );
    }
  }
}

/** At most seven views; identical model inputs only require one inference. */
export async function* screeningViews(
  processed: Buffer | ScreeningFrame,
  seen = new Set<string>(),
) {
  for await (const raw of candidateViews(processed)) {
    const digest = createHash("sha256").update(raw).digest("hex");
    if (seen.has(digest)) continue;
    seen.add(digest);
    yield raw;
  }
}
