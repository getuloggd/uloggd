import {
  acceptedImageType,
  MAX_IMAGE_INPUT_BYTES,
} from "@/features/media/image-input";
import { api, ApiError } from "@/shared/api/api-client";
import { noticeStaleAccount, viewerHeaders } from "@/shared/api/viewer-fetch";

/**
 * The editor's side of the layout media endpoints
 * (`/api/v1/profile/layout/media`): upload with progress, the list with
 * what the quota holds, and removal.
 *
 * Every failure is a `LayoutMediaError` with a `kind` the editor can explain
 * in its own words, read off the API's error code, status and `reason`, so
 * no caller has to know which status carries which refusal.
 */

const PATH = "/profile/layout/media";

export type LayoutMediaUpload = {
  id: string;
  url: string;
  width: number;
  height: number;
  bytes: number;
  animated: boolean;
  created_at: string;
};

export type LayoutMediaItem = LayoutMediaUpload & { in_use: boolean };

export type LayoutMediaQuota = {
  limit: number;
  count: number;
  bytes_limit: number;
  bytes: number;
};

export type LayoutMediaProgress =
  { phase: "sending"; percent: number } | { phase: "processing" };

export type LayoutMediaErrorKind =
  /** The account holds as many images, or as many bytes, as its quota allows (the server says how many). */
  | "quota"
  /** The content check refused the picture. */
  | "sensitive"
  /** Over the input size. */
  | "too_large"
  /** Not a picture this accepts, or a file that could not be read. */
  | "invalid"
  /** An animation that runs longer than a layout's allows. */
  | "animation_too_long"
  /** An animation with more frames than the decoder takes. */
  | "too_many_frames"
  /** More pixels, over all its frames, than the decoder takes. */
  | "too_many_pixels"
  /** Read, but still over the layout's weight once optimized (in practice a long or large animation). */
  | "too_heavy"
  /** An animated PNG or AVIF sequence, which cannot be decoded here. */
  | "unsupported_animation"
  /** Refused as a picture for a reason this build does not know yet. */
  | "unusable"
  /** Processing is full right now; try again in a moment. */
  | "busy"
  /** The account's upload allowance for the window is spent. */
  | "rate_limited"
  /** A layout still names the image; removing needs `force`. */
  | "in_use"
  | "not_found"
  /** The session still owes its second factor. */
  | "mfa_required"
  /** The request never reached the server. */
  | "offline"
  | "cancelled"
  /** The server could not do it right now (storage or screening down). */
  | "unavailable"
  | "unknown";

export class LayoutMediaError extends Error {
  constructor(
    readonly kind: LayoutMediaErrorKind,
    message: string,
    readonly status: number,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "LayoutMediaError";
  }
  /** Seconds to wait, when the server said. */
  get retryAfter() {
    const value = Number(this.extra.retry_after);
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  /**
   * What the quota holds, on a `quota` refusal, as the server counted it;
   * null when the answer did not say, since the limits are the server's to
   * set and nothing here assumes them.
   */
  get quota(): LayoutMediaQuota | null {
    if (this.kind !== "quota") return null;
    const quota = {
      limit: Number(this.extra.limit),
      count: Number(this.extra.count),
      bytes_limit: Number(this.extra.bytes_limit),
      bytes: Number(this.extra.bytes),
    };
    return Object.values(quota).every(Number.isFinite) ? quota : null;
  }
}

/**
 * The server's reasons for refusing a picture it read (`UserImageErrorCode`
 * in `server/media/user-image.ts`), each with words of its own. A format
 * the decoder does not take, or a file it could not read, is "invalid".
 */
const PICTURE_REFUSALS: Readonly<Record<string, LayoutMediaErrorKind>> = {
  sensitive_image: "sensitive",
  too_large: "too_large",
  invalid_format: "invalid",
  invalid_image: "invalid",
  animation_too_long: "animation_too_long",
  too_many_frames: "too_many_frames",
  too_many_pixels: "too_many_pixels",
  too_heavy: "too_heavy",
  unsupported_animation: "unsupported_animation",
};

/**
 * What kind of failure an answer is, from its status, code and `reason`.
 * A 400 with no reason is a request the endpoint could not take as a
 * picture at all ("invalid"); one with a reason this build does not know
 * (a newer server's) is said generally rather than as the wrong thing.
 */
export function layoutMediaErrorKind(
  status: number,
  code: string,
  reason: unknown,
): LayoutMediaErrorKind {
  if (status === 403 && reason === "mfa_required") return "mfa_required";
  if (status === 409 && reason === "quota_exceeded") return "quota";
  if (status === 409 && reason === "in_use") return "in_use";
  if (status === 404) return "not_found";
  if (status === 429) return reason === "busy" ? "busy" : "rate_limited";
  if (status === 400) {
    if (typeof reason !== "string") return "invalid";
    return Object.hasOwn(PICTURE_REFUSALS, reason)
      ? PICTURE_REFUSALS[reason]
      : "unusable";
  }
  if (status >= 500) return "unavailable";
  if (code === "invalid_response") return "unavailable";
  return "unknown";
}

/** Any failure from these calls, as a `LayoutMediaError`. */
export function layoutMediaError(error: unknown): LayoutMediaError {
  if (error instanceof LayoutMediaError) return error;
  if (error instanceof ApiError)
    return new LayoutMediaError(
      layoutMediaErrorKind(error.status, error.code, error.extra.reason),
      error.message,
      error.status,
      error.extra,
    );
  if (error instanceof DOMException && error.name === "AbortError")
    return new LayoutMediaError("cancelled", "Cancelled.", 0);
  return new LayoutMediaError(
    "unknown",
    error instanceof Error ? error.message : "The request failed.",
    0,
  );
}

function fromAnswer(status: number, text: string): LayoutMediaUpload {
  let payload: unknown = null;
  try {
    payload = JSON.parse(text || "null");
  } catch {
    payload = null;
  }
  const body = (payload ?? {}) as {
    data?: LayoutMediaUpload;
    error?: { code?: string; message?: string } & Record<string, unknown>;
  };
  if (status >= 200 && status < 300 && body.data) return body.data;
  if (status >= 200 && status < 300)
    throw new LayoutMediaError(
      "unavailable",
      "The response could not be read.",
      status,
    );
  // A tab left on another account: the page offers the reload.
  noticeStaleAccount(status, payload);
  const { code, message, ...extra } = body.error ?? {};
  throw new LayoutMediaError(
    layoutMediaErrorKind(status, code ?? "internal", extra.reason),
    message ?? "The upload failed.",
    status,
    extra,
  );
}

/**
 * The refusals the server makes before reading a picture, made here instead,
 * so a file it would turn away (an SVG, a HEIC, a video of 200 MB) is not
 * sent in full first. Null when the file may go. The server still checks:
 * this only spares the trip.
 */
export function layoutMediaRefusal(file: File): LayoutMediaError | null {
  if (file.size <= 0)
    return new LayoutMediaError("invalid", "That file is empty.", 0);
  if (!acceptedImageType(file.type))
    return new LayoutMediaError(
      "invalid",
      "image must be a JPEG, PNG, AVIF, GIF or WebP.",
      0,
      { reason: "invalid_format" },
    );
  if (file.size > MAX_IMAGE_INPUT_BYTES)
    return new LayoutMediaError(
      "too_large",
      `image must be under ${Math.round(MAX_IMAGE_INPUT_BYTES / (1024 * 1024))} MB.`,
      0,
      { reason: "too_large" },
    );
  return null;
}

/**
 * Uploads one file for the layout and resolves with its record. A file the
 * server would refuse unread is refused here without a request
 * (`layoutMediaRefusal`).
 *
 * `XMLHttpRequest` rather than `fetch`, because only it reports how much of
 * the body has gone, and a large animated file takes long enough that the
 * editor needs to show something moving. The answer is the API's envelope,
 * read the way the API client reads it.
 */
export function uploadLayoutMedia(
  file: File,
  onProgress?: (progress: LayoutMediaProgress) => void,
  signal?: AbortSignal,
): Promise<LayoutMediaUpload> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new LayoutMediaError("cancelled", "Cancelled.", 0));
      return;
    }
    const refusal = layoutMediaRefusal(file);
    if (refusal) {
      reject(refusal);
      return;
    }
    const body = new FormData();
    body.append("image", file, file.name);
    const request = new XMLHttpRequest();
    request.open("POST", `/api/v1${PATH}`);
    request.responseType = "text";
    request.setRequestHeader("Accept", "application/json");
    // The account this page was rendered for, as the API client names it.
    for (const [name, value] of Object.entries(viewerHeaders()))
      request.setRequestHeader(name, value);
    // Every frame of an animation is checked; a large one can take minutes.
    request.timeout = 600_000;
    const abort = () => request.abort();
    const done = () => signal?.removeEventListener("abort", abort);
    let sent = false;
    const uploaded = () => {
      if (sent) return;
      sent = true;
      onProgress?.({ phase: "processing" });
    };
    request.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      onProgress?.({
        phase: "sending",
        percent: Math.min(100, Math.floor((event.loaded / event.total) * 100)),
      });
      if (event.loaded >= event.total) uploaded();
    };
    request.upload.onload = uploaded;
    request.onload = () => {
      done();
      try {
        resolve(fromAnswer(request.status, request.responseText));
      } catch (error) {
        reject(layoutMediaError(error));
      }
    };
    request.onerror = () => {
      done();
      reject(
        new LayoutMediaError(
          "offline",
          "The upload did not reach the server.",
          0,
        ),
      );
    };
    request.onabort = () => {
      done();
      reject(new LayoutMediaError("cancelled", "Cancelled.", 0));
    };
    request.ontimeout = () => {
      done();
      reject(new LayoutMediaError("unavailable", "The upload timed out.", 0));
    };
    signal?.addEventListener("abort", abort, { once: true });
    request.send(body);
  });
}

/** The owner's images, newest first, and what the quota holds. */
export async function listLayoutMedia(): Promise<{
  items: LayoutMediaItem[];
  quota: LayoutMediaQuota;
}> {
  try {
    const { data, quota } = await api.get<{
      data: LayoutMediaItem[];
      quota: LayoutMediaQuota;
    }>(PATH);
    return { items: data, quota };
  } catch (error) {
    throw layoutMediaError(error);
  }
}

/**
 * Removes an image. Without `force`, one a layout still names is refused
 * with kind `in_use`, so the editor can ask before leaving a gap.
 */
export async function deleteLayoutMedia(id: string, force = false) {
  try {
    await api.delete(
      `${PATH}/${encodeURIComponent(id)}${force ? "?force=true" : ""}`,
    );
  } catch (error) {
    throw layoutMediaError(error);
  }
}
