import type { Visibility } from "@/features/privacy/visibility";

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
  contains_spoilers: boolean;
  // The author marked it, or screening flagged it: veil it behind a warning.
  sensitive: boolean;
  width: number;
  height: number;
  created_at: string;
  /** Who it is shown to. Only in the owner's own gallery. */
  visibility?: Visibility;
};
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
