/**
 * One comment cut out of the thread it sits in, as its page and
 * `GET /api/v1/comments/{id}` show it: the chain above it, the comment, and
 * everything that answers it.
 *
 * Plain logic over rows the reader may see, so the route and its tests share
 * it. The rows are whatever the database let the reader read: a comment by a
 * blocked or suspended author is missing from them, and nothing here guesses
 * what it was. So the chain above stops at the first comment that is
 * missing, and an answer below a missing comment cannot be tied to this one
 * and is left out.
 */

type ThreadRow = {
  id: string;
  parent_id: string | null;
  /** An ISO time, or the `Date` the database driver reads it as. */
  created_at: string | Date;
};

export type SlicedConversation<T> = {
  data: T;
  /** Root first; stops at the first comment the reader cannot see. */
  ancestors: T[];
  /** Every answer reachable through comments the reader can see, oldest first. */
  replies: T[];
};

const time = (row: ThreadRow) => new Date(row.created_at).getTime();

/**
 * The comment `focalId`, the chain above it and its replies, out of `rows`;
 * null when the comment is not among them. Tombstones stay where they are:
 * a deleted comment still holds its place in the chain and still has the
 * replies written to it.
 */
export function sliceConversation<T extends ThreadRow>(
  rows: readonly T[],
  focalId: string,
): SlicedConversation<T> | null {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const data = byId.get(focalId);
  if (!data) return null;

  // Bounded by the rows themselves, so a parent pointing back down the chain
  // (which the database does not allow) cannot keep this walking.
  const ancestors: T[] = [];
  const seen = new Set([data.id]);
  let parent = data.parent_id ? byId.get(data.parent_id) : undefined;
  while (parent && !seen.has(parent.id)) {
    seen.add(parent.id);
    ancestors.push(parent);
    parent = parent.parent_id ? byId.get(parent.parent_id) : undefined;
  }
  ancestors.reverse();

  const children = new Map<string, T[]>();
  for (const row of rows)
    if (row.parent_id)
      children.set(row.parent_id, [
        ...(children.get(row.parent_id) ?? []),
        row,
      ]);
  const below = new Set<string>();
  const queue = [data.id];
  while (queue.length) {
    for (const child of children.get(queue.shift()!) ?? [])
      if (!below.has(child.id) && child.id !== data.id) {
        below.add(child.id);
        queue.push(child.id);
      }
  }
  // Oldest first whatever order the rows came in; rows written in the same
  // instant keep the order they were given.
  const replies = rows
    .filter((row) => below.has(row.id))
    .map((row, index) => ({ row, index }))
    .sort((a, b) => time(a.row) - time(b.row) || a.index - b.index)
    .map(({ row }) => row);

  return { data, ancestors, replies };
}
