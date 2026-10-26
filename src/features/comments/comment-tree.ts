import type { CommentRow } from "./comment-types";
import {
  COLLAPSE_AFTER,
  COLLAPSED_SHOWN,
  COMMENT_LEVELS,
  INLINE_LEVELS,
} from "./comments";

/**
 * A conversation's flat rows as a thread draws them, the same on an item's
 * page, on a wall and under an opened comment (`CommentThread`). Plain
 * logic, apart from the components, so the rules below are tested as rules.
 *
 * - A reply whose parent the reader cannot see (a blocked or suspended
 *   author) hangs under a placeholder for that parent, on the thread's first
 *   level; it used to become a comment of its own at the top.
 * - A removed comment stays as a tombstone while a reply under it is still
 *   there, and goes once none is.
 * - `INLINE_LEVELS` levels are drawn in place. A comment on the last of them
 *   draws none of its replies and counts them instead, for "Continuar
 *   conversa · N respostas", a link to its own page.
 * - More than `COLLAPSE_AFTER` replies fold after the first
 *   `COLLAPSED_SHOWN`, behind "Mostrar mais N respostas", until the reader
 *   opens them or a link to one of them opens the way.
 * - What the reader has just posted is drawn wherever it lands, past a fold
 *   or below the last level.
 * - The first level may be ordered by the reader's choice (`sort`, the
 *   comment page's "Ordenar respostas"), measured as the order was taken
 *   (`replyCounts`) so it holds still while the reader likes and replies;
 *   the levels under it keep the thread's order, oldest first.
 */

export type ThreadNode = {
  /** The comment's id, or, for a placeholder, the id of the hidden parent. */
  id: string;
  /** The comment; null where this stands in for a parent the reader cannot see. */
  row: CommentRow | null;
  /** Levels under the thread's first: 0 for a comment that starts it. */
  level: number;
  /** The replies drawn, oldest first, past a fold the ones always drawn. */
  replies: ThreadNode[];
  /** How many replies come before the fold's "Mostrar mais" row. */
  foldAt: number;
  /** Direct replies folded away; 0 when there is no fold. */
  folded: number;
  /** Replies below the last level drawn in place, every level down. */
  continued: number;
};

/**
 * How a reader orders the replies to a comment ("Ordenar respostas", on the
 * comment page): `relevant`, the default, `recent` or `liked`.
 */
export type ReplySort = "relevant" | "recent" | "liked";

export const REPLY_SORTS: readonly ReplySort[] = [
  "relevant",
  "recent",
  "liked",
];

export const DEFAULT_REPLY_SORT: ReplySort = "relevant";

export function isReplySort(value: unknown): value is ReplySort {
  return (
    typeof value === "string" &&
    (REPLY_SORTS as readonly string[]).includes(value)
  );
}

/**
 * The first level ordered by the reader's choice, in place of `order`. Only
 * the first level moves: each reply's own branch keeps the thread's order
 * inside, oldest first.
 */
export type ThreadSort = {
  by: ReplySort;
  /**
   * Who wrote the comment the first level answers: under `relevant` their
   * own replies come first, as Twitter shows the author's.
   */
  author?: string | null;
  /**
   * The first level's measures as they stood when the order was taken
   * (`replyCounts`: the page loading, or the reader choosing an order).
   * Ranked by these, a like or a reply read in after a write moves nothing
   * under the reader's eyes; a reply missing from them (one that arrived
   * since) is measured as it is now.
   */
  counts?: ReadonlyMap<string, ReplyCounts>;
};

/** A first-level reply's likes and the live replies in its branch. */
export type ReplyCounts = {
  likes: number;
  /** Live replies in its branch, every level down. */
  branch: number;
};

/** What a reply on the first level is ordered by. */
export type ReplyRank = ReplyCounts & {
  id: string;
  /** When it was written, an ISO time. */
  at: string;
  /** Written by the author of the comment it answers. */
  byAuthor: boolean;
  /** Just posted by the reader. */
  pinned: boolean;
};

/** `relevant`'s measure: the likes, and each reply in the branch twice. */
export const replyScore = (rank: ReplyRank) => rank.likes + 2 * rank.branch;

/** The newer first; two written in the same instant keep one order. */
const newer = (a: ReplyRank, b: ReplyRank) =>
  b.at.localeCompare(a.at) || b.id.localeCompare(a.id);

/**
 * The comparison each sort orders the first level by. A reply the reader
 * has just posted leads under every sort, the newest of them first, where
 * they can see it, until the conversation is next loaded (Twitter's way);
 * then:
 * - `relevant`: the answered comment's author's own replies first, then by
 *   `replyScore`, high first, a tie to the newer;
 * - `recent`: newest first;
 * - `liked`: likes, high first, a tie to the newer.
 */
export function compareReplies(by: ReplySort) {
  return (a: ReplyRank, b: ReplyRank): number => {
    if (a.pinned || b.pinned)
      return a.pinned === b.pinned ? newer(a, b) : a.pinned ? -1 : 1;
    switch (by) {
      case "recent":
        return newer(a, b);
      case "liked":
        return b.likes - a.likes || newer(a, b);
      case "relevant":
        if (a.byAuthor !== b.byAuthor) return a.byAuthor ? -1 : 1;
        return replyScore(b) - replyScore(a) || newer(a, b);
    }
  };
}

export type ThreadOptions = {
  /**
   * The comment the thread's first level answers: none on an item or a
   * wall, the opened comment on its page.
   */
  rootParent?: string | null;
  /** The first level's order; replies are always oldest first. */
  order?: "newest-first" | "oldest-first";
  /** The reader's order for the first level, which replaces `order`. */
  sort?: ThreadSort;
  /** Comments whose folded replies are open. */
  open?: ReadonlySet<string>;
  /** Comments drawn wherever they are: the ones the reader has just posted. */
  pinned?: ReadonlySet<string>;
};

const NONE: ReadonlySet<string> = new Set();

const byTime = (a: CommentRow, b: CommentRow) =>
  a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);

/** The rows grouped under the comment each answers, oldest first. */
function index(rows: readonly CommentRow[], rootParent: string | null) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const children = new Map<string, CommentRow[]>();
  const roots: CommentRow[] = [];
  const orphans = new Map<string, CommentRow[]>();
  for (const row of rows) {
    if (row.parent_id === rootParent) roots.push(row);
    else if (row.parent_id === null) continue;
    else if (byId.has(row.parent_id)) {
      const list = children.get(row.parent_id) ?? [];
      list.push(row);
      children.set(row.parent_id, list);
    } else {
      const list = orphans.get(row.parent_id) ?? [];
      list.push(row);
      orphans.set(row.parent_id, list);
    }
  }
  for (const list of [roots, ...children.values(), ...orphans.values()])
    list.sort(byTime);
  return { byId, children, roots, orphans };
}

/** Live replies under a comment, every level down, each counted once. */
function liveCounter(children: ReadonlyMap<string, CommentRow[]>) {
  const below = new Map<string, number>();
  const liveBelow = (id: string): number => {
    const known = below.get(id);
    if (known !== undefined) return known;
    below.set(id, 0);
    let count = 0;
    for (const kid of children.get(id) ?? [])
      count += (kid.deleted_at ? 0 : 1) + liveBelow(kid.id);
    below.set(id, count);
    return count;
  };
  return liveBelow;
}

/**
 * A first-level reply's measures: `row` (none for a hidden comment's
 * placeholder) and the replies `under` it.
 */
function measure(
  row: CommentRow | null,
  under: readonly CommentRow[],
  liveBelow: (id: string) => number,
): ReplyCounts {
  return {
    // The list sends a count as text where the database counts in bigint;
    // a tombstone's likes no longer count for it.
    likes: row && !row.deleted_at ? Number(row.like_count) || 0 : 0,
    branch: under.reduce(
      (sum, reply) => sum + (reply.deleted_at ? 0 : 1) + liveBelow(reply.id),
      0,
    ),
  };
}

/**
 * The measures of the replies on the first level under `rootParent`, by id
 * (a hidden comment's placeholder by the hidden comment's), as they stand in
 * `rows`: what a reader's order is taken with (`ThreadSort.counts`).
 */
export function replyCounts(
  rows: readonly CommentRow[],
  rootParent: string | null = null,
): ReadonlyMap<string, ReplyCounts> {
  const { children, roots, orphans } = index(rows, rootParent);
  const liveBelow = liveCounter(children);
  const counts = new Map<string, ReplyCounts>();
  for (const row of roots)
    counts.set(row.id, measure(row, children.get(row.id) ?? [], liveBelow));
  for (const [parent, replies] of orphans)
    counts.set(parent, measure(null, replies, liveBelow));
  return counts;
}

export function buildThread(
  rows: readonly CommentRow[],
  {
    rootParent = null,
    order = "newest-first",
    sort,
    open = NONE,
    pinned = NONE,
  }: ThreadOptions = {},
): ThreadNode[] {
  const { children, roots, orphans } = index(rows, rootParent);
  const kids = (id: string) => children.get(id) ?? [];

  // Live replies under a comment, every level down.
  const liveBelow = liveCounter(children);
  const keeps = (row: CommentRow) => !row.deleted_at || liveBelow(row.id) > 0;

  // Whether a reply the reader has just posted is under a comment.
  const holds = new Map<string, boolean>();
  const holdsPinned = (id: string): boolean => {
    const known = holds.get(id);
    if (known !== undefined) return known;
    holds.set(id, false);
    const found = kids(id).some(
      (kid) => pinned.has(kid.id) || holdsPinned(kid.id),
    );
    holds.set(id, found);
    return found;
  };

  const drawnLive = (node: ThreadNode): number =>
    (node.row && !node.row.deleted_at ? 1 : 0) +
    node.replies.reduce((sum, reply) => sum + drawnLive(reply), 0);

  function grow(
    id: string,
    row: CommentRow | null,
    level: number,
    replies: CommentRow[],
  ): ThreadNode {
    const kept = replies.filter(keeps);
    if (level >= INLINE_LEVELS - 1) {
      // The last level drawn in place: only what the reader just posted.
      const drawn = kept
        .filter((reply) => pinned.has(reply.id))
        .map((reply) => grow(reply.id, reply, level + 1, kids(reply.id)));
      const total = kept.reduce(
        (sum, reply) => sum + (reply.deleted_at ? 0 : 1) + liveBelow(reply.id),
        0,
      );
      const shown = drawn.reduce((sum, node) => sum + drawnLive(node), 0);
      return {
        id,
        row,
        level,
        replies: drawn,
        foldAt: drawn.length,
        folded: 0,
        continued: Math.max(0, total - shown),
      };
    }
    const folds = kept.length > COLLAPSE_AFTER && !open.has(id);
    const shown = folds
      ? kept.filter(
          (reply, position) =>
            position < COLLAPSED_SHOWN ||
            pinned.has(reply.id) ||
            holdsPinned(reply.id),
        )
      : kept;
    const folded = kept.length - shown.length;
    return {
      id,
      row,
      level,
      replies: shown.map((reply) =>
        grow(reply.id, reply, level + 1, kids(reply.id)),
      ),
      foldAt: folded ? Math.min(COLLAPSED_SHOWN, shown.length) : shown.length,
      folded,
      continued: 0,
    };
  }

  const firsts: { node: ThreadNode; at: string; under: CommentRow[] }[] = [];
  for (const row of roots)
    if (keeps(row))
      firsts.push({
        node: grow(row.id, row, 0, kids(row.id)),
        at: row.created_at,
        under: kids(row.id),
      });
  for (const [parent, replies] of orphans) {
    const kept = replies.filter(keeps);
    if (!kept.length) continue;
    // Placed by its first reply: the hidden comment came before it.
    firsts.push({
      node: grow(parent, null, 0, replies),
      at: kept[0].created_at,
      under: replies,
    });
  }
  if (sort) {
    const author = sort.author ?? null;
    const ranked = firsts.map((first) => {
      const row = first.node.row;
      const live = row !== null && !row.deleted_at;
      const rank: ReplyRank = {
        id: first.node.id,
        at: first.at,
        ...(sort.counts?.get(first.node.id) ??
          measure(row, first.under, liveBelow)),
        byAuthor: live && author !== null && row.author_id === author,
        pinned: live && pinned.has(row.id),
      };
      return { node: first.node, rank };
    });
    const compare = compareReplies(sort.by);
    ranked.sort((a, b) => compare(a.rank, b.rank));
    return ranked.map(({ node }) => node);
  }
  firsts.sort((a, b) =>
    order === "newest-first"
      ? b.at.localeCompare(a.at)
      : a.at.localeCompare(b.at),
  );
  return firsts.map(({ node }) => node);
}

/**
 * Where a link to one comment (`#comment-<public id>`) lands in a thread:
 * - `thread`, drawn in place once the folds on its way (`open`) are open;
 * - `page`, its own page, for a comment below the levels drawn in place, or
 *   one a partial thread (a wall's thirty newest) has not loaded;
 * - `none`, nowhere here: not in a whole thread, or removed with nothing
 *   left under it.
 */
export type CommentLanding =
  { kind: "thread"; open: string[] } | { kind: "page" } | { kind: "none" };

export function commentLanding(
  rows: readonly CommentRow[],
  publicId: string,
  {
    rootParent = null,
    complete = true,
  }: { rootParent?: string | null; complete?: boolean } = {},
): CommentLanding {
  const row = rows.find((candidate) => candidate.public_id === publicId);
  if (!row) return complete ? { kind: "none" } : { kind: "page" };
  const { byId, children } = index(rows, rootParent);
  const live = (id: string): boolean =>
    (children.get(id) ?? []).some((kid) => !kid.deleted_at || live(kid.id));
  if (row.deleted_at && !live(row.id)) return { kind: "none" };

  // Up to the thread's first level, opening every fold on the way.
  const open: string[] = [];
  let current = row;
  while (current.parent_id !== rootParent) {
    if (current.parent_id === null) return { kind: "none" };
    open.push(current.parent_id);
    const parent = byId.get(current.parent_id);
    // A hidden parent is drawn as a placeholder on the first level.
    if (!parent) break;
    current = parent;
    if (open.length > rows.length) return { kind: "none" };
  }
  return open.length >= INLINE_LEVELS
    ? { kind: "page" }
    : { kind: "thread", open };
}

/**
 * Whether the database takes a reply to a comment `depth` levels down (0 for
 * one answered by none): it refuses one below the last of `COMMENT_LEVELS`.
 */
export function canReplyAt(kind: keyof typeof COMMENT_LEVELS, depth: number) {
  return depth < COMMENT_LEVELS[kind] - 1;
}
