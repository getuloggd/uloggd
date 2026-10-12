import {
  acceptedImageType,
  MAX_IMAGE_INPUT_BYTES,
} from "@/features/media/image-input";
import { api, ApiError } from "@/shared/api/api-client";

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
  /** The account holds its 40 images or 100 MB already. */
  | "quota"
  /** The content check refused the picture. */
  | "sensitive"
  /** Over the input size. */
  | "too_large"
  /** Not a picture this accepts, or a file that could not be read. */
  | "invalid"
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
  /** What the quota holds, on a `quota` refusal. */
  get quota(): LayoutMediaQuota | null {
    if (this.kind !== "quota") return null;
    const { limit, count, bytes_limit, bytes } = this.extra;
    return {
      limit: Number(limit),
      count: Number(count),
      bytes_limit: Number(bytes_limit),
      bytes: Number(bytes),
    };
  }
}

function kindOf(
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
    if (reason === "sensitive_image") return "sensitive";
    if (reason === "too_large") return "too_large";
    return "invalid";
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
      kindOf(error.status, error.code, error.extra.reason),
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
  const { code, message, ...extra } = body.error ?? {};
  throw new LayoutMediaError(
    kindOf(status, code ?? "internal", extra.reason),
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
    return new LayoutMediaError("too_large", "image must be under 15 MB.", 0, {
      reason: "too_large",
    });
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
