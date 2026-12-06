import {
  LIBRARY_STATUSES,
  type LibraryStatus,
} from "@/features/games/game-status";
import { formatRating, formatVerdict } from "@/features/reviews/review-rating";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * One row of the game page's "Quem você segue" reader: somebody the viewer
 * follows, with what of theirs about this game the viewer may read. The
 * library columns are null when their library row is out of reach (no row,
 * or a library the viewer may not read); the review columns are null when no
 * review of theirs is.
 */
export type GameFriendRow = {
  profile_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  verified: boolean;
  status: string | null;
  playing: boolean | null;
  backlog: boolean | null;
  wishlist: boolean | null;
  quick_rating: number | null;
  review_id: string | null;
  review_rating: number | null;
  review_rating_mode: string | null;
  review_recommended: boolean | null;
  /** Everybody the reader found, of whom the rows are the newest. */
  total: number;
};

export type GameFriend = {
  profileId: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  verified: boolean;
  /** Their library row is readable, whatever shelf it is on. */
  inLibrary: boolean;
  /** The shelf the game is on for them, or null for none in particular. */
  shelf: LibraryStatus | null;
  /** Their own stars on the library row, 0 to 100. */
  quickRating: number | null;
  /** Their newest review of the game that the viewer may read. */
  review: {
    publicId: string;
    rating: number | null;
    ratingMode: string | null;
    recommended: boolean | null;
  } | null;
};

export type GameFriends = { people: GameFriend[]; total: number };

const LIBRARY_STATUS_SET = new Set<string>(LIBRARY_STATUSES);

/**
 * The one shelf a person's row is named by, read as their library page reads
 * it (`profile-read.ts`): playing and backlog are the flags, wishlist is the
 * flag or the status that came before it, and played, paused and dropped are
 * the status. Playing comes first because it is the most current thing a
 * row can say, and a replay is a played game being played again. A PLAYING
 * or BACKLOG status whose flag was switched off is no shelf at all: the flag
 * is where that lives now, so the game is only in the library.
 */
export function gameFriendShelf(
  row: Pick<GameFriendRow, "status" | "playing" | "backlog" | "wishlist">,
): LibraryStatus | null {
  if (row.status === null || !LIBRARY_STATUS_SET.has(row.status)) return null;
  if (row.playing) return "PLAYING";
  if (
    row.status === "COMPLETED" ||
    row.status === "ON_HOLD" ||
    row.status === "DROPPED"
  )
    return row.status;
  if (row.wishlist || row.status === "WISHLIST") return "WISHLIST";
  if (row.backlog) return "BACKLOG";
  return null;
}

export function gameFriendsFromRows(rows: GameFriendRow[]): GameFriends {
  return {
    total: rows.length ? Number(rows[0].total) : 0,
    people: rows.map((row) => ({
      profileId: row.profile_id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      verified: Boolean(row.verified),
      inLibrary: row.status !== null,
      shelf: gameFriendShelf(row),
      quickRating: row.quick_rating === null ? null : Number(row.quick_rating),
      review: row.review_id
        ? {
            publicId: row.review_id,
            rating:
              row.review_rating === null ? null : Number(row.review_rating),
            ratingMode: row.review_rating_mode,
            recommended: row.review_recommended,
          }
        : null,
    })),
  };
}

/**
 * The score beside a name: the review's verdict in the scale its author
 * chose when they reviewed the game, or the stars they gave it on their
 * library row, as their library card shows them. Null when they gave none.
 */
export function gameFriendVerdict(friend: GameFriend, lang: UiLang) {
  const reviewed = friend.review
    ? formatVerdict(
        friend.review.rating,
        friend.review.ratingMode,
        friend.review.recommended,
        lang,
      )
    : null;
  if (reviewed) return reviewed;
  return friend.quickRating
    ? formatRating(friend.quickRating, "stars_5", lang)
    : null;
}
