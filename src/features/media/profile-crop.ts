export type ProfileImageKind = "avatar" | "banner";
export type ProfileCrop = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * The shapes the cropper draws and the server cuts. The banner is 8:3 so it
 * matches its 1600 x 600 output exactly; the avatar is square for 512 x 512.
 * Each is an exact ratio of small integers, which is what lets the server
 * cut a rectangle of exactly that shape out of any selection.
 */
export const PROFILE_IMAGE_ASPECT = { avatar: 1, banner: 8 / 3 } as const;
const ASPECT_PARTS = {
  avatar: { width: 1, height: 1 },
  banner: { width: 8, height: 3 },
} as const;

/** Floating-point noise, not geometry: about a millionth of the image. */
const EPSILON = 1e-6;

/**
 * Crop geometry as fractions of the (oriented) image, 0..1.
 *
 * The cropper reports its selection in percent of the displayed image, and
 * percent arithmetic leaves noise like 1.0000000000002 at an edge. That much
 * is clamped onto the image; anything further outside, negative, empty or not
 * a number is refused.
 */
export function parseProfileCrop(value: unknown): ProfileCrop {
  if (!value || typeof value !== "object") throw new Error("invalid_crop");
  const { x, y, width, height } = value as ProfileCrop;
  if (
    ![x, y, width, height].every(
      (v) => typeof v === "number" && Number.isFinite(v),
    )
  )
    throw new Error("invalid_crop");
  const edges = {
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
  };
  for (const edge of Object.values(edges))
    if (edge < -EPSILON || edge > 1 + EPSILON) throw new Error("invalid_crop");
  const left = Math.min(1, Math.max(0, edges.left));
  const top = Math.min(1, Math.max(0, edges.top));
  const right = Math.min(1, Math.max(0, edges.right));
  const bottom = Math.min(1, Math.max(0, edges.bottom));
  if (right - left <= EPSILON || bottom - top <= EPSILON)
    throw new Error("invalid_crop");
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * The integer rectangle cut from an image `width` x `height` pixels.
 *
 * The selection's edges are placed on the real pixels first, and only whole
 * pixels inside them are kept, so the cut never reaches past the selection
 * or the image. Inside that, the largest rectangle of exactly the required
 * shape (8k x 3k for a banner, k x k for an avatar) is taken, centred: a
 * selection that rounding left a pixel or two off the ratio loses those
 * pixels instead of being refused. A selection that is not that shape at all
 * (more than 1% off, which the cropper cannot draw) is still refused.
 */
export function profileCropPixels(
  crop: ProfileCrop,
  width: number,
  height: number,
  kind: ProfileImageKind,
) {
  const x0 = crop.x * width;
  const y0 = crop.y * height;
  const x1 = (crop.x + crop.width) * width;
  const y1 = (crop.y + crop.height) * height;
  const aspect = PROFILE_IMAGE_ASPECT[kind];
  if (Math.abs(x1 - x0 - (y1 - y0) * aspect) > Math.max(2, (x1 - x0) * 0.01))
    throw new Error("invalid_crop");
  // Whole pixels inside the selection, with float noise forgiven so an edge
  // at 199.9999999 still reaches pixel 200.
  const left = Math.max(0, Math.ceil(x0 - EPSILON));
  const top = Math.max(0, Math.ceil(y0 - EPSILON));
  const right = Math.min(width, Math.floor(x1 + EPSILON));
  const bottom = Math.min(height, Math.floor(y1 + EPSILON));
  const parts = ASPECT_PARTS[kind];
  const units = Math.min(
    Math.floor((right - left) / parts.width),
    Math.floor((bottom - top) / parts.height),
  );
  if (units < 1) throw new Error("invalid_crop");
  const w = units * parts.width;
  const h = units * parts.height;
  return {
    left: left + Math.floor((right - left - w) / 2),
    top: top + Math.floor((bottom - top - h) / 2),
    width: w,
    height: h,
  };
}

/**
 * The geometry sent for a selection the cropper reports in percent. Percent
 * is the canonical form: it is relative to the image itself, so it does not
 * depend on the displayed size, which the browser rounds.
 */
export function cropFromPercent(percent: {
  x: number;
  y: number;
  width: number;
  height: number;
}): ProfileCrop {
  return {
    x: percent.x / 100,
    y: percent.y / 100,
    width: percent.width / 100,
    height: percent.height / 100,
  };
}
