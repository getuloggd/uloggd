import { getMediaUrl } from "@/features/media/media-url";
import type {
  ClipVideo,
  ScreenshotKind,
} from "@/features/screenshots/screenshot-types";

/**
 * What a screenshot row is, as every read of one answers it.
 *
 * The table says `media_kind` 'image' or 'video' and keeps a clip's video in
 * seven columns; the API says `kind` "shot" or "clip" and carries those
 * seven only on a clip, so a shot reads exactly as it did before clips
 * existed, with one field more. `video_url` is answered absolute (it is a
 * key in the row), `frame_rate` as a number (PostgreSQL's numeric arrives as
 * text, "30.00"). A clip's `image_url` and thumbnail are its poster, and
 * need nothing here.
 *
 * No `server-only` marker: it reads values and holds nothing, and the unit
 * tests import it.
 */

/** The columns a read selects beside its own, for `withScreenshotKind`. */
export const SCREENSHOT_KIND_COLUMNS = [
  "media_kind",
  "video_url",
  "video_container",
  "video_codec",
  "audio_codec",
  "duration_ms",
  "frame_rate",
  "video_bytes",
] as const;

/** The columns as a select list, each under `alias` when one is given. */
export function screenshotKindColumns(alias?: string) {
  return SCREENSHOT_KIND_COLUMNS.map((column) =>
    alias ? `${alias}.${column}` : column,
  ).join(",");
}

type StoredKind = {
  [column in (typeof SCREENSHOT_KIND_COLUMNS)[number]]?: unknown;
};

/** 'video' is a clip; anything else, a missing value included, a shot. */
export function screenshotKind(mediaKind: unknown): ScreenshotKind {
  return mediaKind === "video" ? "clip" : "shot";
}

/** The fields a clip carries, or null for a shot. */
export function clipVideo(stored: object): ClipVideo | null {
  const row = stored as StoredKind;
  if (row.media_kind !== "video" || typeof row.video_url !== "string")
    return null;
  return {
    video_url: getMediaUrl(row.video_url),
    video_container: row.video_container as ClipVideo["video_container"],
    video_codec: row.video_codec as ClipVideo["video_codec"],
    audio_codec: (row.audio_codec ?? null) as ClipVideo["audio_codec"],
    duration_ms: Number(row.duration_ms),
    frame_rate: Number(row.frame_rate),
    video_bytes: Number(row.video_bytes),
  };
}

/**
 * The row as the API answers it: the stored columns replaced by `kind` and,
 * on a clip, its video.
 */
export function withScreenshotKind<T extends object>(
  row: T,
): Omit<T, keyof StoredKind> & { kind: ScreenshotKind } & Partial<ClipVideo> {
  const rest = { ...row } as Record<string, unknown>;
  for (const column of SCREENSHOT_KIND_COLUMNS) delete rest[column];
  return {
    ...(rest as Omit<T, keyof StoredKind>),
    kind: screenshotKind((row as StoredKind).media_kind),
    ...clipVideo(row),
  };
}
