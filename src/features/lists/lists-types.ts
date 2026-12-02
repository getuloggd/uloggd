import type { Visibility } from "@/features/privacy/visibility";
export type ListVisibility = Visibility;

/**
 * What a list is, fixed when it is made (migration 0142): a collection of
 * games, a tier list's board, or a 5x5 bingo card. `kind` in every list
 * answer of the API is one of these, and the API's versioning page tells
 * clients to treat a kind they do not know as a list they cannot draw.
 */
export const LIST_KINDS = ["COLLECTION", "TIERLIST", "BINGO"] as const;
export type ListKind = (typeof LIST_KINDS)[number];

/**
 * How a tier list's rows are laid out, fixed when it is made. A pyramid is
 * still kind TIERLIST, so every reader of tier lists treats it as one: it has
 * exactly five rows, the k-th from the top (by position) holding at most k
 * games, which `save_tierlist` enforces. Every other list is ROWS.
 */
export const TIER_SHAPES = ["ROWS", "PYRAMID"] as const;
export type TierShape = (typeof TIER_SHAPES)[number];

/** A pyramid's rows, and how many games the k-th (from 1) holds: k. */
export const PYRAMID_ROWS = 5;

/**
 * A bingo card: 25 cells read row by row, 0 to 24. The centre is FREE, never
 * holds a game and is always marked, so a card holds at most 24 games.
 */
export const BINGO_CELLS = 25;
export const BINGO_FREE_CELL = 12;
export const BINGO_GAMES = 24;

/**
 * The shapes a list comes in, as the filters name them.
 *
 * `COLLECTION` used to mean "not ranked", which is true of a tierlist too, so
 * filtering for a plain list handed back boards as well. Each of these now
 * names one thing: a list, a list whose order is the point, a board (rows or
 * pyramid), and a bingo card.
 */
export type ListMode = "COLLECTION" | "RANKED" | "TIERLIST" | "BINGO";
export type ListSort = "recent" | "oldest" | "name" | "size" | "likes";

export type ListPreview = {
  id: string;
  publicId: string;
  name: string;
  description: string | null;
  visibility: ListVisibility;
  ranked: boolean;
  kind: ListKind;
  /** ROWS on everything but a pyramid tier list. */
  tierShape: TierShape;
  /** Being made: private until its owner publishes it. */
  draft?: boolean;
  /**
   * Miniature tier rows for the tierlist card; absent on the other kinds.
   * Rows boards drop their empty rows and keep four at most; a pyramid keeps
   * all five in order, empty ones included, the k-th holding at most k.
   */
  tierRows?: {
    label: string;
    color: string;
    covers: { url: string; fallbackUrl: string }[];
  }[];
  /**
   * A bingo card's 25 cells in order (`BINGO_CELLS`), each its game's cover
   * or null when empty; the centre (`BINGO_FREE_CELL`) is always null, since
   * it is FREE. Absent on the other kinds.
   */
  bingoCells?: ({ url: string; fallbackUrl: string; name: string } | null)[];
  count: number;
  covers: { url: string; fallbackUrl: string; name: string }[];
  likes: number;
  /**
   * Whether the reader is one of them.
   *
   * The count alone was all a card had, so it drew an outlined heart come
   * what may, and a list the reader had liked looked exactly like one they
   * had not. The definer function behind the count has always answered this
   * too; only the read dropped it on the way out.
   */
  likedByViewer: boolean;
  /** Replies, so a card can say a conversation is happening on it. */
  comments: number;
  updatedAt: string;
  /**
   * The folders it is filed in (`ListFolder.id`), on a listing of one
   * account's own lists; absent elsewhere (search, the shared tab).
   */
  folderIds?: string[];
  /**
   * Whose list it is, on listings that span more than one account: search and
   * the public directory. A listing of one person's lists leaves it out, since
   * their name is already above every card in it.
   */
  owner?: {
    id: string;
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    verified: boolean;
  } | null;
};

export type ListFilters = {
  visibility?: ListVisibility | "ALL";
  mode?: ListMode | "ALL";
  sort?: ListSort;
  /**
   * One folder, or the ones in none.
   *
   * "NONE" rather than an empty string, because "no folder" is a real answer
   * and the absence of the parameter is a different one: the first means the
   * unfiled lists, the second means all of them.
   */
  folder?: string;
};

/**
 * The folder a listing of one account's own lists asks the API for, the same
 * on the server's first page and in the browser after it: the open folder,
 * or at the root "NONE", the lists in no folder (the root of a file manager
 * holds its folders and what is in none of them). A search or a filter at
 * the root looks through every folder instead (""), so a list is found
 * wherever it is filed; the order alone does not. Shared lists are other
 * people's, in nobody's folders here.
 */
export function listFolderToAsk(view: {
  folder?: string;
  q?: string;
  mode?: string;
  visibility?: string;
  scope?: string;
}) {
  if (view.scope === "shared") return "";
  if (view.folder && view.folder !== "NONE") return view.folder;
  const narrowed =
    Boolean(view.q) ||
    (view.mode ?? "ALL") !== "ALL" ||
    (view.visibility ?? "ALL") !== "ALL";
  return narrowed ? "" : "NONE";
}

/**
 * A heading the owner put over some of their lists.
 *
 * It carries no visibility of its own: filing a private list does not publish
 * it and filing a public one does not hide it. Two privacy controls on one
 * object is how people publish things by accident.
 */
export type ListFolder = {
  /** The row's own id, which is what a list points at. */
  id: string;
  /** The short id, which is what a link carries. */
  public_id: string;
  name: string;
  position: number;
  lists: number;
};

export const LIST_PAGE_SIZE = 24;
export const LIST_PAGE_SIZE_MAX = 48;

export type ProfileLists = {
  data: ListPreview[];
  matching: number;
  total: number;
  public: number;
  /** Lists this account helps build on other people's lists. */
  shared?: number;
  games: number;
};
