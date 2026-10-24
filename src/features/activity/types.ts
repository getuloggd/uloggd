import type { Game } from "@/integrations/igdb/igdb";
import type { RatingMode } from "@/features/reviews/review-rating";
import type { JournalImage } from "@/features/journal/journal-images";
import type { Visibility } from "@/features/privacy/visibility";
import type { CommentScope } from "@/features/privacy/comment-scope";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";

export type SocialEntry = {
  id: string;
  publicId?: string;
  kind: "review" | "diary" | "screenshot";
  profileId: string;
  profile: {
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    verified: boolean;
  };
  igdbId: number;
  gameSlug: string;
  game: Game | null;
  rating?: number;
  ratingMode?: RatingMode;
  recommended?: boolean | null;
  title?: string | null;
  aspects?: Array<{
    label: string;
    rating: number;
    note?: string | null;
    custom?: boolean;
  }>;
  mastered?: boolean;
  replay?: boolean;
  platform?: string | null;
  startedOn?: string | null;
  finishedOn?: string | null;
  content?: string | null;
  /**
   * A screenshot's description (its `content`) as plain text, for an `alt`
   * or a label drawn in the browser, or null when it has no words. Absent
   * on other entries and from a replica on the build before it.
   */
  contentText?: string | null;
  imageUrl?: string;
  /** Cover the pictures until the viewer asks. Screenshots and sessions. */
  sensitive?: boolean;
  imageWidth?: number;
  imageHeight?: number;
  /**
   * A capture's WebP of at most 640 pixels across, for a card, with its size.
   * Null on a capture that has none yet: draw `imageUrl` then. Screenshots.
   */
  thumbnailUrl?: string | null;
  thumbnailWidth?: number | null;
  thumbnailHeight?: number | null;
  /**
   * A screenshot's kind: a clip is a video whose `imageUrl` is its poster.
   * Absent on other entries and from a replica on the build before clips.
   */
  mediaKind?: ScreenshotKind;
  /** A clip's absolute video address and length. */
  videoUrl?: string | null;
  durationMs?: number | null;
  images?: JournalImage[];
  playedOn?: string;
  endedOn?: string | null;
  /** Optional wall-clock start of a journal entry, `HH:MM:SS`. */
  startedAt?: string | null;
  minutes?: number | null;
  marksStart?: boolean;
  marksFinish?: boolean;
  journeyId?: string | null;
  journeyTitle?: string | null;
  journeyPublicId?: string | null;
  spoilers: boolean;
  visibility: Visibility;
  commentsScope?: CommentScope;
  createdAt: string;
  updatedAt?: string;
  likes?: number;
  likedByViewer?: boolean;
  /** How many replies the post has, for the feed to say so. */
  comments?: number;
};
