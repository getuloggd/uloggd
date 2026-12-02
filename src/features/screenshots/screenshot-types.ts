import type { Visibility } from "@/features/privacy/visibility";

/**
 * The two kinds of the Galeria. A shot is a picture; a clip is a video, whose
 * `image_url` and thumbnail are its poster. Stored as `media_kind` 'image' or
 * 'video' in `public.screenshots`; the API names them shot and clip.
 */
export type ScreenshotKind = "shot" | "clip";

/**
 * A clip's video, as the API answers it. `video_url` is the absolute address
 * of the WebM (VP9 + Opus) or MP4 (H.264 + AAC) file; `audio_codec` is null
 * for a clip without sound.
 */
export type ClipVideo = {
  video_url: string;
  video_container: "webm" | "mp4";
  video_codec: "vp9" | "h264";
  audio_codec: "opus" | "aac" | null;
  duration_ms: number;
  frame_rate: number;
  video_bytes: number;
};

export type ScreenshotPreview = {
  id: string;
  public_id: string;
  igdb_id: number;
  game_slug: string;
  image_url: string;
  /**
   * A WebP of at most 640 pixels across, for grids and cards, with its size.
   * Null on a capture that has none yet (published before thumbnails, or one
   * whose thumbnail could not be made): draw `image_url` then.
   */
  thumbnail_url: string | null;
  thumbnail_width: number | null;
  thumbnail_height: number | null;
  description: string | null;
  /**
   * The description's words as plain text, for an `alt` or a label, or null
   * when it has none. Absent from a replica still on the build before it
   * (the replicas are replaced one at a time): read a missing one as null.
   */
  description_text?: string | null;
  contains_spoilers: boolean;
  // The author marked it, or screening flagged it: veil it behind a warning.
  sensitive: boolean;
  width: number;
  height: number;
  created_at: string;
  /** Who it is shown to. Only in the owner's own gallery. */
  visibility?: Visibility;
  /**
   * Absent from a replica still on the build before clips (the replicas are
   * replaced one at a time): read a missing kind as a shot.
   */
  kind?: ScreenshotKind;
  /** A clip's video and length; null or absent on a shot. */
  video_url?: string | null;
  duration_ms?: number | null;
  /** A clip's sound, null for a clip recorded without any. */
  audio_codec?: ClipVideo["audio_codec"];
  /**
   * The author's gallery folder it is filed in (`GalleryFolder.id`), or null
   * at the gallery's root. Absent from a replica on the build before folders.
   */
  folder_id?: string | null;
};

/**
 * A folder the author files their shots and clips under (migration 0144).
 *
 * It carries no visibility of its own: the counts and the covers are what the
 * reader may see of what is in it, and anybody but the owner is answered only
 * the folders holding something they may see. Covers leave out what is
 * marked as a spoiler or sensitive, since a folder's card draws them bare.
 */
export type GalleryFolder = {
  /** The row's own id, which is what an item points at. */
  id: string;
  /** The short id, which is what an address carries (`?folder=`). */
  public_id: string;
  name: string;
  position: number;
  created_at: string;
  shots: number;
  clips: number;
  /** Up to four of its newest items' pictures, keys as the rows hold them. */
  covers: { image_url: string; thumbnail_url: string | null }[];
};

export type GalleryFolders = {
  data: GalleryFolder[];
  /** What sits at the root, in no folder. */
  unfiled: { shots: number; clips: number };
};

/** How many folders a gallery holds, as the database counts them. */
export const GALLERY_FOLDER_LIMIT = 100;
/**
 * One game of a gallery and how many of the gallery's captures the reader can
 * see of it. `name` is the catalogue's, or null when the catalogue no longer
 * knows the game: name it from its slug then.
 */
export type ScreenshotGalleryGame = {
  igdb_id: number;
  game_slug: string;
  name: string | null;
  count: number;
};
export type ScreenshotGallery = {
  data: ScreenshotPreview[];
  total: number;
  safe_count: number;
  spoiler_count: number;
  /**
   * How many of the gallery's items are shots and how many are clips, for its
   * tabs. Absent from a replica on the build before clips.
   */
  shot_count?: number;
  clip_count?: number;
  matching: number;
  /** Every game in the gallery, not only the page's, ordered by name. */
  games: ScreenshotGalleryGame[];
  likes: { content_id: string; like_count: number; liked_by_viewer: boolean }[];
  comments: { content_id: string; comment_count: number }[];
};
/**
 * The gallery as the browser reads it. The browser can reach a replica still
 * on the build before games were named and counted (the replicas are
 * replaced one at a time), which answers each game with its id and slug
 * alone; typed as it may arrive, a missing name or count cannot be drawn as
 * if it were there.
 */
export type ScreenshotGalleryAnswer = Omit<ScreenshotGallery, "games"> & {
  games: (Pick<ScreenshotGalleryGame, "igdb_id" | "game_slug"> &
    Partial<Pick<ScreenshotGalleryGame, "name" | "count">>)[];
};
