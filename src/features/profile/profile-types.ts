import type { ProfileLevel } from "./profile-level";
import type { CommentScope } from "@/features/privacy/comment-scope";
import type { Visibility } from "@/features/privacy/visibility";
import type { MineralHolding } from "@/features/wallet/minerals";
import type {
  ClipVideo,
  ScreenshotKind,
} from "@/features/screenshots/screenshot-types";

export type PublicProfile = {
  id: string;
  username: string;
  display_name: string | null;
  pronouns: string | null;
  bio: string | null;
  drawer: string | null;
  thought: string | null;
  avatar_url: string | null;
  /** The shop frame worn around the avatar (0164); null for none. */
  avatar_frame?: string | null;
  banner_url: string | null;
  created_at: string;
  verified: boolean;
  verified_at: string | null;
  is_private: boolean;
  youtube_username: string | null;
  instagram_username: string | null;
  twitter_username: string | null;
  twitch_username: string | null;
  twitch_live_visible: boolean;
  steam_id: string | null;
  steam_username: string | null;
  steam_playing_visible: boolean;
  xbox_gamertag: string | null;
  xbox_playing_visible: boolean;
  profile_comment_scope: CommentScope;
  library_visibility: Visibility;
  /**
   * The mission streak, in days: null when its owner turned it off or the
   * reader may not see it. Since 0161; absent from a replica on the build
   * before.
   */
  mission_streak?: { current: number; best: number } | null;
};

export type ProfileSummary = {
  library: number;
  /**
   * The library's shelves, each counted as the library page filters it, under
   * the reader's view of the library: played is the COMPLETED status (paused
   * and dropped games have shelves of their own); then the playing, backlog
   * and wishlist flags (wishlist also by its old status). A finished game
   * being replayed is both played and playing.
   */
  played: number;
  playing: number;
  backlog: number;
  wishlist: number;
  lists: number;
  reviews: number;
  diary: number;
  journeys: number;
  screenshots: number;
  /** Across how many games, and how many wear a spoiler cover. */
  screenshot_games: number;
  screenshot_spoilers: number;
  followers: number;
  following: number;
  viewer_follows: boolean;
  /** Whether this profile follows the reader. False signed out and on one's own profile. */
  follows_viewer: boolean;
};

export type ProfileResponse = {
  data: PublicProfile;
  suspension: { banned_until: string | null }[];
};

export type ProfileWallet = {
  data: MineralHolding[];
  /**
   * Read by the site only for how near the next draw is (the wallet's bar);
   * no level or points are shown. Deprecated in the API until v2.
   */
  standing: ProfileLevel | null;
  /** Every draw, newest first; `level` is the ledger's key, never shown. */
  grants: {
    level: number;
    mineral: MineralHolding["mineral"];
    created_at: string;
  }[];
};

export type ProfileLibraryRecord = {
  igdb_id: number;
  status:
    "BACKLOG" | "PLAYING" | "COMPLETED" | "DROPPED" | "ON_HOLD" | "WISHLIST";
  playing: boolean;
  backlog: boolean;
  wishlist: boolean;
  liked: boolean;
  quick_rating: number | null;
  custom_cover_url: string | null;
  updated_at: string;
};

/**
 * A year read from everything somebody did in it, not only from their diary.
 *
 * `totals` is counted in the database and is whole; every array beside it is
 * capped, because the page draws with the rows and counts with the totals.
 */
export type ProfileYear = {
  data: {
    sessions: {
      igdb_id: number;
      played_on: string;
      minutes: number | null;
      marks_finish: boolean;
    }[];
    reviews: { igdb_id: number; rating: number | null; created_at: string }[];
    /** Library rows that moved in the year, however they moved. */
    library: {
      igdb_id: number;
      status: string;
      quick_rating: number | null;
      liked: boolean;
      started_at: string | null;
      completed_at: string | null;
      added: boolean;
      /**
       * A game played in the year (finished or started in it, added already
       * played, or still being played), not merely a row that moved:
       * wishlisting or rating again moves a row too.
       */
      played: boolean;
    }[];
    lists: {
      public_id: string;
      name: string;
      kind: string;
      /** A tier list's shape; a replica on the build before 0142 leaves it out. */
      tier_shape?: "ROWS" | "PYRAMID";
      items: number;
      created_at: string;
    }[];
    /**
     * Shots and clips; a clip's `image_url` is its poster, and it carries its
     * video. A replica on the build before clips answers without `kind`,
     * which reads as a shot.
     */
    screenshots: ({
      public_id: string;
      igdb_id: number;
      image_url: string;
      width: number | null;
      height: number | null;
      contains_spoilers: boolean;
      sensitive: boolean;
      created_at: string;
      kind?: ScreenshotKind;
    } & Partial<ClipVideo>)[];
    journeys: {
      public_id: string;
      igdb_id: number;
      title: string;
      created_at: string;
    }[];
    totals: {
      followers: number;
      following: number;
      likes: number;
      comments: number;
      minerals: number;
      screenshots: number;
      lists: number;
    } | null;
  };
};
