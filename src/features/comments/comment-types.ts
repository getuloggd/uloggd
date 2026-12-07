import type { CommentScope } from "@/features/privacy/comment-scope";

/**
 * The shapes every comment surface shares: the item threads, the profile
 * wall and the comment page, their API routes and their readers. Plain
 * types and one plain mapping, no server or component code, so all of them
 * import the same names (docs/architecture/public-api.md, "Comments").
 */

/** What a comment belongs to, named as `POST /api/v1/comments` takes it. */
export type CommentOn =
  "review" | "list" | "screenshot" | "diary" | "award" | "profile";

/**
 * A comment's GIF from KLIPY: one rendition, its addresses byte for byte as
 * KLIPY returned them, always on KLIPY's media hosts (`isCommentGif`). At
 * most one per comment, and none on a deleted comment; the database checks
 * both (migration 0140).
 */
export type CommentGif = {
  provider: "klipy";
  /** KLIPY's slug, never its numeric id. */
  slug: string;
  title: string;
  width: number;
  height: number;
  mp4: string;
  webp: string;
  /** The still shown under reduced motion and before the video plays. */
  poster: string;
};

/** One comment as the thread lists it, on an item or on a wall. */
export type CommentRow = {
  id: string;
  public_id: string;
  parent_id: string | null;
  author_id: string;
  body: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  /**
   * The shop frame the author wears (0164). Absent from a build before
   * frames: read as none.
   */
  avatar_frame?: string | null;
  verified: boolean;
  like_count: number;
  liked_by_viewer: boolean;
  /**
   * Marked as a spoiler by its author or by staff (one flag); the text waits
   * behind the spoiler cover.
   */
  contains_spoilers: boolean;
  /**
   * The two marks apart, the author's own and staff's: the edit form's
   * switch starts from the author's (`editSpoilerMark`).
   */
  author_spoilers?: boolean;
  staff_spoilers?: boolean;
  /** Removed by a moderator rather than by its author or the post owner. */
  removed_by_staff: boolean;
  /**
   * Its GIF, or null. Absent from an answer by a build from before GIFs (a
   * replica not yet replaced in a rolling deploy): read as none.
   */
  gif?: CommentGif | null;
};

/** A wall comment as `/profiles/{u}/social` sends it, its author nested. */
export type ProfileComment = Omit<
  CommentRow,
  "username" | "display_name" | "avatar_url" | "avatar_frame" | "verified"
> & {
  author: {
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    avatar_frame?: string | null;
    verified: boolean;
  };
};

/** A wall comment in the thread's flat shape. */
export function fromWallComment(row: ProfileComment): CommentRow {
  const { author, ...comment } = row;
  return {
    ...comment,
    username: author.username,
    display_name: author.display_name,
    avatar_url: author.avatar_url,
    avatar_frame: author.avatar_frame,
    verified: author.verified,
  };
}

/**
 * Where a thread posts: what `POST /api/v1/comments` takes as `on` and `id`
 * (a post's uuid, or the username for a wall), and whose item it is.
 */
export type CommentSource = { on: CommentOn; id: string; ownerId: string };

/** The item a comment belongs to, as `GET /api/v1/comments/{id}` answers it. */
export type CommentTarget = {
  on: CommentOn;
  /** What `POST /api/v1/comments` takes: the post's uuid, or the username. */
  id: string;
  public_id: string | null;
  /** The item's page under `/{lang}/`: `review/<public id>`, `u/<username>`. */
  path: string;
  variant: "shot" | "clip" | "collection" | "tierlist" | "bingo" | null;
  title: string | null;
  game: { igdb_id: number; name: string } | null;
  thumbnail_url: string | null;
  contains_spoilers: boolean;
  sensitive: boolean;
  /** The post's own comment setting; null for awards and walls. */
  comments_scope: CommentScope | null;
  author: {
    id: string;
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    verified: boolean;
    /** Their content comment setting, or the wall's for a wall. */
    comment_scope: string;
  };
  viewer_follows_author: boolean;
};

/** `GET /api/v1/comments/{id}`: the comment, its item, the chain and replies. */
export type CommentConversation = {
  data: CommentRow & { on: CommentOn };
  target: CommentTarget;
  /** Root first; stops at the first comment the reader cannot see. */
  ancestors: CommentRow[];
  /** Every visible descendant, oldest first, flat with `parent_id`. */
  replies: CommentRow[];
};
