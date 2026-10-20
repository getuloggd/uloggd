import type {
  ClipEncodeOptions,
  ClipEncodeResult,
  ClipEncodeState,
} from "@/features/media/clip-encoder/clip-encoder-protocol";
import type { CommentScope } from "@/features/privacy/comment-scope";
import type { Visibility } from "@/features/privacy/visibility";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { openingTrim, type ClipTrim } from "./clip-trim";

/**
 * The gallery upload form's state, apart from its drawing: which files are
 * in the batch, what each will be published as, and where each one is on its
 * way. A reducer, so every change an item can go through is one action the
 * unit tests can replay.
 *
 * An item moves ready, then waiting while the items before it go, then
 * compressing (a clip only), sending, and published or failed. A failed item
 * keeps everything that was set on it, and goes again from ready or failed;
 * a published one is final. One called back while it was being sent is
 * cancelled: the server may have had all of it, so it is not counted as lost.
 */

/** The most files one batch takes; a sentence under the picker says so. */
export const GALLERY_BATCH_MAX = 10;

/** What a shot may be picked as: the formats the picture pipeline reads. */
export const SHOT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
] as const;

/**
 * Videos are taken by type, and by name when the system gives none: a
 * Matroska file often arrives without a type, or with one under
 * `application/`.
 */
const VIDEO_NAME = /\.(?:mp4|m4v|mov|webm|mkv)$/i;
const VIDEO_TYPES = new Set(["application/x-matroska", "application/mp4"]);

/** The picker's `accept`: the four picture formats and any video. */
export const GALLERY_ACCEPT = [
  ...SHOT_TYPES,
  "video/*",
  ".mp4",
  ".m4v",
  ".mov",
  ".webm",
  ".mkv",
].join(",");

/** What a file would become here, or null when the form does not take it. */
export function galleryFileKind(file: {
  type: string;
  name: string;
}): ScreenshotKind | null {
  if ((SHOT_TYPES as readonly string[]).includes(file.type)) return "shot";
  if (file.type.startsWith("video/")) return "clip";
  if ((!file.type || VIDEO_TYPES.has(file.type)) && VIDEO_NAME.test(file.name))
    return "clip";
  return null;
}

export type GalleryFailure = {
  /**
   * The server's or the encoder's code (`clip_codec`, `busy`,
   * `clip_quota_daily`...), or the form's own: `network`, `unknown`.
   */
  code: string;
  /** Seconds until the daily clip quota frees a slot, when the server said. */
  retryAfter?: number;
  /** Which of the two lifetime clip limits was reached. */
  limit?: "clips" | "bytes";
};

export type GalleryItemStatus =
  | { phase: "ready" }
  | { phase: "waiting" }
  | { phase: "compressing"; state: ClipEncodeState; progress: number }
  /** `progress` is the share of the body sent, 0 to 100; null once it is all there and the server is working. */
  | { phase: "sending"; progress: number | null }
  | { phase: "published"; id: string; kind: ScreenshotKind }
  | { phase: "failed"; failure: GalleryFailure }
  /** Called back while it was being sent; the server may still publish it. */
  | { phase: "cancelled" };

export type ClipSettings = ClipTrim & {
  /** Null until the browser has read the video's length. */
  durationMs: number | null;
  /** The browser cannot show this video: no preview and no trim, the encoder still tries. */
  unplayable: boolean;
  /** Whether the poster was put somewhere, rather than following the middle. */
  posterChosen: boolean;
  removeAudio: boolean;
};

/** A compressed clip, and the settings it was compressed with. */
export type EncodedClip = {
  result: ClipEncodeResult;
  signature: string;
  /** The poster asked for, on the source's timeline. */
  posterMs: number;
};

export type GalleryItem = {
  key: string;
  kind: ScreenshotKind;
  name: string;
  /** Null for the picture a saved draft already holds on the server. */
  file: File | null;
  /** A blob address for a picked file, the media address for a draft's. */
  previewUrl: string;
  description: string;
  spoilers: boolean;
  sensitive: boolean;
  /** Whether the browser's check set `sensitive`, until the author touches it. */
  sensitiveAuto: boolean;
  /** Null follows the batch's setting. */
  visibility: Visibility | null;
  commentsScope: CommentScope | null;
  clip: ClipSettings | null;
  encoded: EncodedClip | null;
  status: GalleryItemStatus;
};

export type GalleryUploadState = { items: GalleryItem[] };

export type GalleryItemEdit = Partial<
  Pick<
    GalleryItem,
    | "description"
    | "spoilers"
    | "sensitive"
    | "sensitiveAuto"
    | "visibility"
    | "commentsScope"
  >
>;

export type GalleryUploadAction =
  | { type: "add"; items: GalleryItem[] }
  | { type: "remove"; key: string }
  | { type: "edit"; key: string; edit: GalleryItemEdit }
  /** The browser's check on a picture: it may set the mark, never clear one the author set. */
  | { type: "screened"; key: string; sensitive: boolean }
  /** What the browser read of a video: its length, or that it cannot show it. */
  | { type: "clipRead"; key: string; durationMs: number | null }
  | { type: "trim"; key: string; trim: ClipTrim; posterChosen?: boolean }
  | { type: "removeAudio"; key: string; removeAudio: boolean }
  | { type: "queue"; keys: string[] }
  | { type: "status"; key: string; status: GalleryItemStatus }
  | { type: "encoded"; key: string; encoded: EncodedClip };

let nextKey = 0;

/** A new item for a picked file, ready to be described. */
export function newGalleryItem(
  file: File,
  kind: ScreenshotKind,
  previewUrl: string,
): GalleryItem {
  nextKey += 1;
  return {
    key: `item-${Date.now().toString(36)}-${nextKey}`,
    kind,
    name: file.name || (kind === "clip" ? "clip" : "shot"),
    file,
    previewUrl,
    description: "",
    spoilers: false,
    sensitive: false,
    sensitiveAuto: false,
    visibility: null,
    commentsScope: null,
    clip:
      kind === "clip"
        ? {
            startMs: 0,
            endMs: 0,
            posterMs: 0,
            durationMs: null,
            unplayable: false,
            posterChosen: false,
            removeAudio: false,
          }
        : null,
    encoded: null,
    status: { phase: "ready" },
  };
}

/** Whether an item may still be changed: not on its way, not published. */
export function editable(item: GalleryItem) {
  return item.status.phase === "ready" || item.status.phase === "failed";
}

/** Whether an item has its own visibility or comments, apart from the batch's. */
export function hasOwnAudience(item: GalleryItem) {
  return item.visibility !== null || item.commentsScope !== null;
}

/**
 * Whether a card shows who sees it and who may comment: whenever the batch
 * holds several, and whenever the item has its own. What a card was given
 * stays in view after the others are removed, since it is what the item is
 * published with; clearing it then instead would publish the item with the
 * batch's setting, which may be more open than the one chosen for it.
 */
export function showsOwnAudience(item: GalleryItem, several: boolean) {
  return several || hasOwnAudience(item);
}

/** Whether an item is somewhere between the queue and the server's answer. */
export function inFlight(item: GalleryItem) {
  return (
    item.status.phase === "waiting" ||
    item.status.phase === "compressing" ||
    item.status.phase === "sending"
  );
}

function update(
  state: GalleryUploadState,
  key: string,
  change: (item: GalleryItem) => GalleryItem,
): GalleryUploadState {
  let changed = false;
  const items = state.items.map((item) => {
    if (item.key !== key) return item;
    const next = change(item);
    if (next !== item) changed = true;
    return next;
  });
  return changed ? { items } : state;
}

export function galleryUploadReducer(
  state: GalleryUploadState,
  action: GalleryUploadAction,
): GalleryUploadState {
  switch (action.type) {
    case "add": {
      const room = GALLERY_BATCH_MAX - state.items.length;
      if (room <= 0 || action.items.length === 0) return state;
      return { items: [...state.items, ...action.items.slice(0, room)] };
    }
    case "remove": {
      // A published item is the gallery's now, and one being sent cannot be
      // called back: the server keeps it whatever the page does.
      const target = state.items.find((item) => item.key === action.key);
      if (
        !target ||
        target.status.phase === "published" ||
        target.status.phase === "sending"
      )
        return state;
      return { items: state.items.filter((item) => item.key !== action.key) };
    }
    case "edit":
      return update(state, action.key, (item) =>
        editable(item) ? { ...item, ...action.edit } : item,
      );
    case "screened":
      return update(state, action.key, (item) =>
        action.sensitive && editable(item) && !item.sensitive
          ? { ...item, sensitive: true, sensitiveAuto: true }
          : item,
      );
    case "clipRead":
      return update(state, action.key, (item) => {
        if (!item.clip || item.clip.durationMs !== null) return item;
        if (action.durationMs === null || !(action.durationMs > 0))
          return { ...item, clip: { ...item.clip, unplayable: true } };
        return {
          ...item,
          clip: {
            ...item.clip,
            ...openingTrim(action.durationMs),
            durationMs: Math.floor(action.durationMs),
            unplayable: false,
          },
        };
      });
    case "trim":
      return update(state, action.key, (item) =>
        item.clip && editable(item)
          ? {
              ...item,
              clip: {
                ...item.clip,
                ...action.trim,
                posterChosen: action.posterChosen ?? item.clip.posterChosen,
              },
            }
          : item,
      );
    case "removeAudio":
      return update(state, action.key, (item) =>
        item.clip && editable(item)
          ? { ...item, clip: { ...item.clip, removeAudio: action.removeAudio } }
          : item,
      );
    case "queue": {
      const keys = new Set(action.keys);
      let changed = false;
      const items = state.items.map((item) => {
        if (!keys.has(item.key) || !editable(item)) return item;
        changed = true;
        return { ...item, status: { phase: "waiting" } as const };
      });
      return changed ? { items } : state;
    }
    case "status":
      return update(state, action.key, (item) =>
        // Published is final; nothing late from a cancelled run undoes it.
        item.status.phase === "published"
          ? item
          : { ...item, status: action.status },
      );
    case "encoded":
      return update(state, action.key, (item) => ({
        ...item,
        encoded: action.encoded,
      }));
  }
}

/**
 * What the encoder is asked for one clip. "Remover áudio" always goes with
 * it: a video whose length the browser has not read (one it cannot preview,
 * or a phone that reads nothing until it plays) is still cut to its opening
 * 30 s and must still lose its sound, and where nothing can encode, the
 * original is refused rather than sent with the sound it was asked to lose.
 * The cut goes only where this browser can cut, and the cut and the poster
 * only once the length is known; before that the encoder takes the opening
 * and its middle.
 */
export function clipEncodeRequest(
  clip: ClipSettings,
  canTrim: boolean,
): Pick<ClipEncodeOptions, "startMs" | "endMs" | "removeAudio" | "posterMs"> {
  const known = clip.durationMs !== null;
  return {
    ...(canTrim && known ? { startMs: clip.startMs, endMs: clip.endMs } : {}),
    removeAudio: clip.removeAudio,
    ...(known ? { posterMs: clip.posterMs } : {}),
  };
}

/**
 * What a compressed clip depends on: the cut, the sound and whether this
 * browser could cut at all, as `clipEncodeRequest` asks for them. The poster
 * is not in it, since moving only the poster never needs the video
 * compressed again (`posterForUpload`).
 */
export function clipSignature(clip: ClipSettings, canTrim: boolean) {
  const sound = clip.removeAudio ? "mute" : "sound";
  if (!canTrim) return clip.removeAudio ? `original-${sound}` : "original";
  return `${clip.startMs}-${clip.endMs}-${sound}`;
}

/**
 * Which item a reopened draft goes to when its own picture is removed: the
 * first shot still listed that has not gone yet, or none, and the next shot
 * added takes it. A clip never does, since a draft holds a picture; one
 * already being sent went without it.
 */
export function draftHeir(items: GalleryItem[], removed: string) {
  return (
    items.find(
      (item) =>
        item.key !== removed &&
        item.kind === "shot" &&
        item.status.phase !== "published" &&
        item.status.phase !== "sending",
    )?.key ?? null
  );
}

/** The items a press of "Publicar" sends, in the order they are listed. */
export function publishable(items: GalleryItem[]) {
  return items.filter(editable).map((item) => item.key);
}

/**
 * Reads the upload route's answer. 201 is `{ id, kind }`; a replica still on
 * the build before clips answers `{ id }` alone, read as the kind sent.
 * Anything else is `{ error }`, with `retry_after` (seconds) for the daily
 * clip quota and `limit` for the lifetime one.
 */
export function readPublishAnswer(
  ok: boolean,
  json: unknown,
  sent: ScreenshotKind,
):
  | { published: { id: string; kind: ScreenshotKind } }
  | { failure: GalleryFailure } {
  const answer =
    typeof json === "object" && json !== null
      ? (json as Record<string, unknown>)
      : {};
  if (ok && typeof answer.id === "string" && answer.id)
    return {
      published: {
        id: answer.id,
        kind:
          answer.kind === "clip" || answer.kind === "shot" ? answer.kind : sent,
      },
    };
  const failure: GalleryFailure = {
    code:
      typeof answer.error === "string" && answer.error
        ? answer.error
        : "unknown",
  };
  const retryAfter = Number(answer.retry_after);
  if (Number.isFinite(retryAfter) && retryAfter > 0)
    failure.retryAfter = Math.ceil(retryAfter);
  if (answer.limit === "clips" || answer.limit === "bytes")
    failure.limit = answer.limit;
  return { failure };
}

/**
 * Which other items a refusal stands for. The hourly limit counts shots and
 * clips together, so after it nothing else in the batch would go; the clip
 * quotas refuse every clip and leave the shots free. A session that ended,
 * or a browser now on another account, refuses everything after it too, and
 * nothing is sent on regardless: the rest must never go up under somebody
 * else. Those items fail with the same reason without being compressed or
 * sent.
 */
export function refusalReach(failure: GalleryFailure): "all" | "clips" | null {
  if (
    failure.code === "rate_limited" ||
    failure.code === "unauthorized" ||
    failure.code === "account_changed"
  )
    return "all";
  if (
    failure.code === "clip_quota_daily" ||
    failure.code === "clip_quota_total"
  )
    return "clips";
  return null;
}

/** Where a published item lives. */
export function publishedHref(
  lang: string,
  published: { id: string; kind: ScreenshotKind },
) {
  return `/${lang}/${published.kind === "clip" ? "clip" : "shot"}/${published.id}`;
}

/**
 * Where the dialog goes once nothing is left on its way: to the item's own
 * page when the batch was one item and it went up; nowhere otherwise, so
 * several items stay listed with their links and a failure stays to retry.
 */
export function landingAfterRun(items: GalleryItem[], lang: string) {
  if (items.length !== 1) return null;
  const [only] = items;
  return only.status.phase === "published"
    ? publishedHref(lang, only.status)
    : null;
}

/**
 * The gallery's tab for what was published: Clips when every published item
 * is a clip, Shots otherwise. Null before anything went up. `/gallery` opens
 * the signed-in account's own and keeps the query.
 */
export function galleryHref(items: GalleryItem[], lang: string) {
  const kinds = items.flatMap((item) =>
    item.status.phase === "published" ? [item.status.kind] : [],
  );
  if (!kinds.length) return null;
  return `/${lang}/gallery?kind=${kinds.every((kind) => kind === "clip") ? "clips" : "shots"}`;
}

/** The count of what is listed, by kind, for the footer's line. */
export function batchCounts(items: GalleryItem[]) {
  let shots = 0;
  let clips = 0;
  for (const item of items) {
    if (item.kind === "clip") clips += 1;
    else shots += 1;
  }
  return { shots, clips };
}
