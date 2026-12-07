import "server-only";
import type { PoolClient } from "pg";
import { getGamesByIds } from "@/integrations/igdb/igdb";
import { ApiFailure } from "@/server/api/route";
import { UUID } from "@/server/api/path";
import { plainTextField } from "@/server/api/plain-text-field";
import { contentKey } from "@/shared/utils/public-id";
import { sliceConversation } from "@/features/comments/comment-conversation";
import { isCommentGif } from "@/features/comments/comment-gif";
import { postPath } from "@/features/comments/comment-paths";
import { normalizeCommentBody } from "@/features/comments/comments";
import type {
  CommentConversation,
  CommentGif,
  CommentOn,
  CommentRow,
  CommentTarget,
} from "@/features/comments/comment-types";

/**
 * What the comment routes read and take, in one place: the rows of a thread
 * (`GET /api/v1/comments`), one comment with its chain, its replies and its
 * item (`GET /api/v1/comments/{id}`, the comment page), and the GIF and the
 * words `POST` and `PATCH` accept.
 *
 * Everything is read as the caller, so the database decides what is shown:
 * `get_content_comments` checks `content_comments_visible` and hides blocked
 * and suspended authors, the wall's rows and every item pass through their
 * read policies, and a row the reader may not see is simply not there. A
 * comment, or the item it sits under, that the reader cannot see is "not
 * found", never "forbidden", so its existence is not told either.
 */

type PostOn = Exclude<CommentOn, "profile">;

/**
 * A post's thread, tombstones included.
 *
 * Deleted comments used to be filtered out. The thread is a tree, so a
 * removed comment that had replies has to stay in the list or its replies
 * come back as roots, and the count under the thread counted rows rather
 * than surviving ones. The body is the part that is actually gone: it is
 * blanked here rather than sent and hidden, because a deleted comment's
 * text should not leave the database at all. Its GIF goes the same way;
 * the database already clears it on every deletion (migration 0140), and
 * the row says so again here.
 *
 * Flags ride along. `contains_spoilers` says a reply gives something away,
 * so a reader can be asked before it opens; it is either of two marks, the
 * author's own (`author_spoilers`) and a moderator's (`staff_spoilers`),
 * kept apart so an author editing a reply can neither clear the moderator's
 * nor mistake it for theirs. `removed_by_staff` tells a tombstone that
 * moderation made from one its author, or the owner of what it sits under,
 * made: "removed by moderation" and "deleted" are different things to say
 * about somebody's words.
 */
const POST_ROW = `id, public_id, parent_id, author_id,
  case when deleted_at is null then body else '' end as body,
  deleted_at, created_at,
  updated_at, like_count, liked_by_viewer,
  username, display_name, avatar_url, avatar_frame, verified,
  contains_spoilers, removed_by_staff, author_spoilers, staff_spoilers,
  case when deleted_at is null then gif end as gif`;

/** A post's whole thread, oldest first. */
export async function readPostComments(
  client: PoolClient,
  on: PostOn,
  contentId: string,
) {
  const { rows } = await client.query<CommentRow>(
    `select ${POST_ROW} from public.get_content_comments(
       target_type => $1, target_id => $2)`,
    [on, contentId],
  );
  return rows;
}

/**
 * A wall's rows in the thread's flat shape. Read from the table as the
 * caller: its read policy hides blocked and suspended authors, and a wall
 * whose owner is hidden from the reader.
 */
const WALL_ROW = `comment.id, comment.public_id, comment.parent_id,
  comment.author_id,
  case when comment.deleted_at is null then comment.body else '' end as body,
  comment.deleted_at, comment.created_at, comment.updated_at,
  count(likes.profile_id)::int as like_count,
  coalesce(bool_or(likes.profile_id = private.current_profile_id()), false)
    as liked_by_viewer,
  author.username, author.display_name, author.avatar_url,
  author.avatar_frame, author.verified, comment.contains_spoilers,
  comment.removed_by_staff, comment.author_spoilers,
  comment.staff_spoilers,
  case when comment.deleted_at is null then comment.gif end as gif
  from public.profile_comments comment
  join public.profiles author on author.id = comment.author_id
  left join public.content_likes likes
    on likes.content_type = 'profile_comment'
   and likes.content_id = comment.id`;
const WALL_ORDER = `group by comment.id, author.username, author.display_name,
           author.avatar_url, author.avatar_frame, author.verified
  order by comment.created_at`;

/** A whole wall, oldest first. */
export async function readWallComments(client: PoolClient, profileId: string) {
  const { rows } = await client.query<CommentRow>(
    `select ${WALL_ROW} where comment.profile_id = $1 ${WALL_ORDER}`,
    [profileId],
  );
  return rows;
}

/**
 * The thread a wall comment sits in: up from it to the highest comment the
 * reader can see, then all of that one's replies. A wall holds six levels
 * (`create_profile_comment`), so eight steps either way is a bound, not a
 * limit anybody meets.
 */
async function readWallThread(client: PoolClient, commentId: string) {
  const { rows } = await client.query<CommentRow>(
    `with recursive up as (
       select comment.id, comment.parent_id, 0 as depth
         from public.profile_comments comment where comment.id = $1
       union all
       select comment.id, comment.parent_id, up.depth + 1
         from up join public.profile_comments comment on comment.id = up.parent_id
        where up.depth < 8
     ), head as (
       select id from up order by depth desc limit 1
     ), down as (
       select head.id, 0 as depth from head
       union all
       select comment.id, down.depth + 1
         from down join public.profile_comments comment on comment.parent_id = down.id
        where down.depth < 8
     )
     select ${WALL_ROW} where comment.id in (select id from down) ${WALL_ORDER}`,
    [commentId],
  );
  return rows;
}

/** Where a comment's address is read: its uuid or its public id. */
export type CommentKey = { column: "id" | "public_id"; value: string };

/**
 * A comment's uuid, or the ten characters its links carry (`contentKey`);
 * null for anything else, which the route answers 400.
 */
export function commentKey(raw: string): CommentKey | null {
  if (UUID.test(raw)) return { column: "id", value: raw };
  return contentKey(raw)?.[0] === "public_id"
    ? { column: "public_id", value: raw }
    : null;
}

/**
 * Which table a comment is in, what it sits under, and its uuid. Deleted
 * comments are found too: a removed comment that has replies keeps its
 * page. Public ids are unique within each table, not across the two, so
 * the lookup prefers a post's comment (docs/architecture/public-api.md).
 */
export async function locateComment(client: PoolClient, key: CommentKey) {
  const { rows } = await client.query<{
    id: string;
    kind: CommentOn;
    item_id: string;
  }>(
    `select id, kind, item_id from (
       select comment.id, comment.content_type as kind,
              comment.content_id as item_id, 0 as rank
         from public.content_comments comment where comment.${key.column} = $1
       union all
       select comment.id, 'profile', comment.profile_id, 1
         from public.profile_comments comment where comment.${key.column} = $1
     ) found
     order by rank limit 1`,
    [key.value],
  );
  const found = rows[0];
  return found ? { id: found.id, on: found.kind, itemId: found.item_id } : null;
}

type TargetRow = {
  id: string;
  public_id: string | null;
  igdb_id: number | null;
  own_title: string | null;
  contains_spoilers: boolean;
  sensitive: boolean;
  comments_scope: CommentTarget["comments_scope"];
  thumbnail_url: string | null;
  variant: CommentTarget["variant"];
  author_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  verified: boolean;
  comment_scope: string;
  viewer_follows_author: boolean;
};

/**
 * Each kind of item as the target reads it, under one set of names. A
 * deleted screenshot keeps its row for moderators, so it is left out here,
 * as its own page leaves it out; a session still open is hidden by its read
 * policy, which makes its comments 404 like the session itself.
 */
const ITEMS: Record<PostOn, string> = {
  review: `select item.id, item.public_id, item.profile_id, item.igdb_id,
      item.title::text as own_title, item.contains_spoilers,
      false as sensitive, item.comments_scope,
      null::text as thumbnail_url, null::text as variant
    from public.reviews item where item.id = $1`,
  list: `select item.id, item.public_id, item.profile_id,
      null::integer as igdb_id, item.name::text as own_title,
      false as contains_spoilers, false as sensitive, item.comments_scope,
      null::text as thumbnail_url,
      case item.kind when 'TIERLIST' then 'tierlist' when 'BINGO' then 'bingo'
        else 'collection' end as variant
    from public.game_lists item where item.id = $1`,
  screenshot: `select item.id, item.public_id, item.profile_id, item.igdb_id,
      item.description::text as own_title, item.contains_spoilers,
      item.sensitive, item.comments_scope,
      coalesce(item.thumbnail_url, item.image_url) as thumbnail_url,
      case when item.media_kind = 'video' then 'clip' else 'shot' end
        as variant
    from public.screenshots item
    where item.id = $1 and item.deleted_at is null`,
  diary: `select item.id, item.public_id, item.profile_id, item.igdb_id,
      null::text as own_title, item.contains_spoilers, item.sensitive,
      item.comments_scope, null::text as thumbnail_url, null::text as variant
    from public.diary_entries item where item.id = $1`,
  // An award has no comment setting of its own: its author's decides.
  award: `select item.id, item.public_id, item.profile_id,
      null::integer as igdb_id, item.name as own_title,
      false as contains_spoilers, false as sensitive,
      null::text as comments_scope, null::text as thumbnail_url,
      null::text as variant
    from public.game_awards item where item.id = $1`,
};

const AUTHOR = `author.id as author_id, author.username::text as username,
  author.display_name::text as display_name,
  author.avatar_url::text as avatar_url, author.verified,
  exists(select 1 from public.follows follow
          where follow.follower_id = private.current_profile_id()
            and follow.following_id = author.id) as viewer_follows_author`;

/**
 * The item a comment belongs to, read as the caller: null when the reader
 * may not see it. Its game's name and cover come from the catalogue, as
 * the notifications' do, and only when the catalogue still has the game.
 */
export async function readCommentTarget(
  client: PoolClient,
  on: CommentOn,
  itemId: string,
): Promise<CommentTarget | null> {
  const { rows } = await client.query<TargetRow>(
    on === "profile"
      ? `select author.id, null::text as public_id, null::integer as igdb_id,
           null::text as own_title, false as contains_spoilers,
           false as sensitive, null::text as comments_scope,
           author.avatar_url::text as thumbnail_url, null::text as variant,
           author.profile_comment_scope as comment_scope, ${AUTHOR}
           from public.profiles author
          where author.id = $1 and author.username is not null`
      : `with item as (${ITEMS[on]})
         select item.id, item.public_id, item.igdb_id, item.own_title,
                item.contains_spoilers, item.sensitive, item.comments_scope,
                item.thumbnail_url, item.variant,
                author.content_comment_scope as comment_scope, ${AUTHOR}
           from item join public.profiles author on author.id = item.profile_id`,
    [itemId],
  );
  const row = rows[0];
  if (!row) return null;

  const [game] =
    row.igdb_id && row.igdb_id > 0
      ? await getGamesByIds([row.igdb_id]).catch(() => [])
      : [];
  const gameName = game?.name ?? null;
  // The item's own name, else its game's. A shot's or clip's is its
  // description's words, unless it is marked as a spoiler: the card shows
  // that before anything is opened.
  const own =
    on === "screenshot"
      ? row.contains_spoilers
        ? null
        : plainTextField(row.own_title, "caption")
      : on === "profile"
        ? row.display_name || row.username
        : row.own_title?.trim() || null;

  return {
    on,
    id: on === "profile" ? row.username : row.id,
    public_id: row.public_id,
    path: postPath(
      on,
      on === "profile" ? row.username : (row.public_id ?? row.id),
      row.variant,
    ),
    variant: row.variant,
    title: own ?? gameName,
    game: game ? { igdb_id: game.id, name: game.name } : null,
    thumbnail_url:
      on === "review" || on === "diary"
        ? game?.coverUrl || null
        : row.thumbnail_url,
    contains_spoilers: row.contains_spoilers,
    sensitive: row.sensitive,
    comments_scope: row.comments_scope,
    author: {
      id: row.author_id,
      username: row.username,
      display_name: row.display_name,
      avatar_url: row.avatar_url,
      verified: row.verified,
      comment_scope: row.comment_scope,
    },
    viewer_follows_author: row.viewer_follows_author,
  };
}

/**
 * One comment with the chain above it, its replies and its item, or null
 * when the reader may see the comment or its item not at all.
 *
 * A post's thread is read whole through `get_content_comments`, the reader
 * the list uses, and cut here; a wall's is read from the comment up to the
 * top of its thread and down again, since a wall holds every thread its
 * owner was ever written on.
 */
export async function readCommentConversation(
  client: PoolClient,
  key: CommentKey,
): Promise<CommentConversation | null> {
  const found = await locateComment(client, key);
  if (!found) return null;
  const target = await readCommentTarget(client, found.on, found.itemId);
  if (!target) return null;
  const rows =
    found.on === "profile"
      ? await readWallThread(client, found.id)
      : await readPostComments(client, found.on, found.itemId);
  // A post's count arrives as PostgreSQL's bigint, which the driver reads as
  // text; this answer says it as the number it is, as the wall's rows do.
  const sliced = sliceConversation(
    rows.map((row) => ({ ...row, like_count: Number(row.like_count) })),
    found.id,
  );
  if (!sliced) return null;
  return {
    data: { ...sliced.data, on: found.on },
    target,
    ancestors: sliced.ancestors,
    replies: sliced.replies,
  };
}

/**
 * Control characters, which a title on one line or an address never holds.
 * The shape's rules let them through; jsonb then refuses a NUL outright, as
 * it does half of a surrogate pair, and that refusal is not one the routes
 * translate, so it would come back as a 500 rather than as the caller's
 * mistake.
 */
const CONTROLS = /[\u0000-\u001f]/;
const storable = (gif: CommentGif) =>
  [gif.title, gif.mp4, gif.webp, gif.poster].every(
    (text) => text.isWellFormed() && !CONTROLS.test(text),
  );

/**
 * The GIF a `POST` or `PATCH` sent: null when it sent none, or null.
 * Anything else that is not KLIPY's, in exactly the stored shape, is
 * refused here with the same rules the database repeats, and with what
 * jsonb cannot keep.
 */
export function commentGifInput(body: Record<string, unknown>) {
  const value = body.gif;
  if (value === undefined || value === null) return null;
  if (!isCommentGif(value) || !storable(value))
    throw new ApiFailure(
      "invalid_request",
      "gif must be one GIF from KLIPY with exactly provider, slug, title, width, height, mp4, webp and poster, its addresses on KLIPY's media hosts over https.",
    );
  return value as CommentGif;
}

/**
 * A comment's words as the routes hand them on: null when none were sent,
 * "" when only spaces, tabs or line breaks were, which the database takes
 * as "no words" only on a comment that has a GIF.
 */
export function commentWords(said: string | null) {
  if (said === null) return null;
  return normalizeCommentBody(said) === "" ? "" : said;
}
