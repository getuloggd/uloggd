export type ProfileImageKind = "avatar" | "banner";
export type ProfileCrop = {
  x: number;
  y: number;
  width: number;
  height: number;
};
export const PROFILE_IMAGE_ASPECT = { avatar: 1, banner: 8 / 3 } as const;

export function parseProfileCrop(value: unknown): ProfileCrop {
  if (!value || typeof value !== "object") throw new Error("invalid_crop");
  const { x, y, width, height } = value as ProfileCrop;
  if (
    ![x, y, width, height].every(
      (v) => typeof v === "number" && Number.isFinite(v),
    ) ||
    x < 0 ||
    y < 0 ||
    width <= 0 ||
    height <= 0 ||
    x + width > 1.000001 ||
    y + height > 1.000001
  )
    throw new Error("invalid_crop");
  return { x, y, width, height };
}

export function profileCropPixels(
  crop: ProfileCrop,
  width: number,
  height: number,
  kind: ProfileImageKind,
) {
  const left = Math.min(width - 1, Math.round(crop.x * width));
  const top = Math.min(height - 1, Math.round(crop.y * height));
  const w = Math.min(width - left, Math.max(1, Math.round(crop.width * width)));
  const h = Math.min(
    height - top,
    Math.max(1, Math.round(crop.height * height)),
  );
  const aspect = PROFILE_IMAGE_ASPECT[kind];
  if (Math.abs(w - h * aspect) > Math.max(2, w * 0.01))
    throw new Error("invalid_crop");
  return { left, top, width: w, height: h };
}
