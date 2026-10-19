import { MAX_CLIP_BYTES } from "@/features/media/clip-limits";
import { MAX_IMAGE_INPUT_BYTES } from "@/features/media/image-input";

/**
 * How large an upload's body may be, checked from its declared length before
 * anything reads it.
 *
 * Next buffers each /api request's body for the proxy up to
 * `proxyClientMaxBodySize` (16 MiB, next.config.ts) and cuts the rest
 * without an error, so a body over a route's limit is refused here, before
 * `formData()` parses it into a file and the route copies that into a
 * buffer: a few megabytes of work per refusal instead of tens.
 */

/** A form's own bytes beside its file: boundaries, part headers and the text fields (a description is at most 2,200 characters). */
export const FORM_OVERHEAD_BYTES = 256 * 1024;
/** A 15 MiB picture and its form. */
export const IMAGE_UPLOAD_BODY_BYTES =
  MAX_IMAGE_INPUT_BYTES + FORM_OVERHEAD_BYTES;
/** A 7 MiB clip and its form. */
export const CLIP_UPLOAD_BODY_BYTES = MAX_CLIP_BYTES + FORM_OVERHEAD_BYTES;

/**
 * Whether a request declares a body over `limit` bytes, or a Content-Length
 * that is not a length. A request without one passes: a body sent in chunks
 * is still cut at the proxy's limit, and the form then fails to parse.
 */
export function declaresBodyOver(request: Request, limit: number) {
  const declared = request.headers.get("content-length");
  if (declared === null) return false;
  const value = declared.trim();
  return !/^\d{1,15}$/.test(value) || Number(value) > limit;
}
