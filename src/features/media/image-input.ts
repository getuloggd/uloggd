/**
 * What the upload endpoints take as a picture before decoding it: the five
 * formats the server's decoder reads, and the most bytes it reads at all.
 *
 * Kept here, apart from the server's image pipeline, so a browser can refuse
 * a file the server would refuse without sending it first. The server reads
 * the same values (`server/media/user-image.ts`), so the two cannot drift.
 */
export const IMAGE_INPUT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
] as const;

export const MAX_IMAGE_INPUT_BYTES = 15 * 1024 * 1024;

/** Whether a file's declared type is one the server decodes. */
export function acceptedImageType(type: string) {
  return (IMAGE_INPUT_TYPES as readonly string[]).includes(type);
}
