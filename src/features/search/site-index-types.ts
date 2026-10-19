import type {
  ClipVideo,
  ScreenshotKind,
} from "@/features/screenshots/screenshot-types";

export type IndexProfile = {
  username: string;
  is_private: boolean | null;
  library_visibility: string | null;
};
export type IndexItem = {
  public_id: string;
  game_slug: string | null;
  updated_at: string;
  created_at: string;
  profiles: IndexProfile | null;
  journeys: { public_id: string; updated_at: string } | null;
  /**
   * A screenshot's kind, whose page is `/shot/` or `/clip/`; only the
   * screenshots carry it, and a replica on the build before clips answers
   * without it, which reads as a shot.
   */
  kind?: ScreenshotKind;
};
export type SiteIndex = {
  data: {
    reviews: IndexItem[];
    entries: IndexItem[];
    lists: IndexItem[];
    /** A clip also carries its video (`ClipVideo`), as every read of one. */
    screenshots: (IndexItem & Partial<ClipVideo>)[];
  };
};
