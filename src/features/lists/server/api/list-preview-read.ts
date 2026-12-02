import "server-only";
import type { PoolClient } from "pg";
import {
  BINGO_CELLS,
  LIST_KINDS,
  type ListFilters,
  type ListKind,
  type ListPreview,
  type ListVisibility,
  type TierShape,
} from "@/features/lists/lists-types";
import { getGamesByIds } from "@/integrations/igdb/igdb";
import { resolveGameCover } from "@/features/games/game-cover";
import { getTierlistPreviews } from "@/features/tierlists/server/api/tierlist-read";
import { series } from "@/features/series/server/api/series";

export type PreviewOptions = ListFilters & {
  limit: number;
  offset: number;
  before?: string;
  query?: string;
  /** One kind, or several: the search's Lists tab is collections and cards. */
  kind?: ListKind | ListKind[];
  /**
   * The lists this account helps build on other people's lists, rather than
   * its own. The reader's policies still decide which of them it may see.
   */
  shared?: boolean;
};
export async function readListPreviews(
  client: PoolClient,
  ownerId: string | null,
  viewerId: string | null,
  options: PreviewOptions,
) {
  const args: unknown[] = [ownerId];
  const where = [
    options.shared
      ? "id in (select shared.list_id from public.list_collaborators shared where shared.profile_id = $1)"
      : "($1::uuid is null or profile_id = $1)",
  ];
  const arg = (v: unknown) => {
    args.push(v);
    return `$${args.length}`;
  };
  if (options.kind)
    where.push(`kind = any(${arg([options.kind].flat())}::text[])`);
  if (options.visibility && options.visibility !== "ALL")
    where.push(`visibility = ${arg(options.visibility)}`);
  if (options.mode && options.mode !== "ALL")
    where.push(
      options.mode === "TIERLIST" || options.mode === "BINGO"
        ? `kind = ${arg(options.mode)}`
        : `kind = 'COLLECTION' and ranked = ${arg(options.mode === "RANKED")}`,
    );
  // A folder is a heading, so filtering by one is filtering by a column. The
  // word rather than an id for the unfiled: "no folder" is a real answer, and
  // leaving the filter out entirely is a different one.
  // A list can be in several folders, so this is a question about rows in the
  // join table rather than about a column. "NONE" is the lists in no folder
  // at all, which is a different answer from not asking.
  // Folders are the owner's own shelving; shared lists belong to other people.
  if (options.shared) {
    // nothing to filter by folder
  } else if (options.folder === "NONE")
    where.push(
      `not exists (select 1 from public.list_folder_items item
                    where item.list_id = game_lists.id)`,
    );
  else if (options.folder)
    // By the short id the address carries. The subquery runs under the
    // reader's own policies, so a folder they cannot see matches nothing
    // rather than leaking which lists are in it.
    where.push(
      `exists (select 1 from public.list_folder_items item
                 join public.list_folders folder on folder.id = item.folder_id
                where item.list_id = game_lists.id
                  and folder.public_id = ${arg(options.folder)})`,
    );
  if (options.query)
    where.push(
      `name ilike ${arg(`%${options.query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)}`,
    );
  // A filter on the last change, which is a cursor only for the recent order
  // it shares a key with. Every order pages correctly by offset.
  if (options.before)
    where.push(`updated_at < ${arg(options.before)}::timestamptz`);
  const filter = where.join(" and ");
  // "Most games" counts what each card says it holds: the games on a
  // collection, and on a tier list the ranked games its board still draws
  // (tierlist_live_ids, the reconciliation getTierlistPreviews counts with).
  // It was sorted page by page after the read, so the first page was the
  // lists changed most recently, in size order, rather than the biggest ones.
  const size =
    options.sort === "size"
      ? `case when kind = 'TIERLIST'
           then (select count(*) from public.tierlist_live_ids(target_list => game_lists.id))
           else (select count(*) from public.game_list_items item where item.list_id = game_lists.id)
         end`
      : "null::bigint";
  const order =
    options.sort === "name"
      ? "name asc"
      : options.sort === "likes"
        ? "(select count(*) from public.content_likes liked where liked.content_type='list' and liked.content_id=filtered.id) desc, updated_at desc"
        : options.sort === "size"
          ? "size desc, updated_at desc"
          : `updated_at ${options.sort === "oldest" ? "asc" : "desc"}`;
  // The page, how many match, and the owner's totals, in one round trip. They
  // were three queries in a row, and with the database a round trip away
  // (55ms from Brazil to its region) every listing of lists paid for each.
  const summary = await client.query<{
    rows: {
      id: string;
      public_id: string;
      name: string;
      description: string | null;
      visibility: ListVisibility;
      ranked: boolean | null;
      kind: string | null;
      tier_shape: TierShape | null;
      draft: boolean | null;
      updated_at: string;
      folders?: string[];
      owner: {
        id: string;
        username: string;
        display_name: string | null;
        avatar_url: string | null;
        verified: boolean;
      } | null;
    }[];
    matching: number;
    total: number;
    public: number;
    shared: number;
    games: number;
  }>(
    `with filtered as (
        select id,public_id,name,description,visibility,ranked,kind,tier_shape,draft,updated_at,
          ${
            // Whose list it is, for a listing that spans more than one person.
            // A listing of one account's lists says the name once, above them
            // all, and repeating it on every card there would be noise.
            ownerId === null || options.shared
              ? `(select jsonb_build_object('id',owner.id,'username',owner.username,
                   'display_name',owner.display_name,'avatar_url',owner.avatar_url,
                   'verified',owner.verified)
                  from public.profiles owner where owner.id = game_lists.profile_id)`
              : "null::jsonb"
          } as owner,
          ${
            // The folders each of one account's own lists is filed in, read
            // under the folders' policy, for the file browser's "Mover para
            // pasta" and its drops (the owner's menu ticks where it is).
            ownerId === null || options.shared
              ? ""
              : `(select coalesce(jsonb_agg(item.folder_id order by item.created_at), '[]'::jsonb)
                   from public.list_folder_items item
                  where item.list_id = game_lists.id) as folders,`
          }
          ${size} as size
        from public.game_lists where ${filter}
      ),
      page as (
        select filtered.*, row_number() over (order by ${order},id desc) as position
        from filtered order by ${order},id desc
        limit $${args.length + 1} offset $${args.length + 2}
      )
      select
        coalesce((select jsonb_agg(to_jsonb(page) - 'position' - 'size' order by position) from page), '[]'::jsonb) as rows,
        (select count(*)::int from filtered) as matching,
        (select count(*)::int from public.game_lists where profile_id=$1) as total,
        (select count(*)::int from public.game_lists where profile_id=$1 and visibility='PUBLIC') as public,
        -- Shared lists this account builds with others, as far as the reader
        -- may see them: the tab's count.
        (select count(*)::int from public.list_collaborators shared
          join public.game_lists list on list.id = shared.list_id
          where shared.profile_id = $1) as shared,
        (select count(*)::int from public.game_list_items item join public.game_lists list on list.id=item.list_id where list.profile_id=$1 ${options.visibility === "PUBLIC" ? "and list.visibility='PUBLIC'" : ""}) as games`,
    [...args, options.limit, options.offset],
  );
  const { rows: lists, ...base } = summary.rows[0];
  if (!lists.length) return { data: [] as ListPreview[], ...base };
  const ids = lists.map((list) => list.id);
  const cards = lists
    .filter((list) => list.kind === "BINGO")
    .map((list) => list.id);
  // What the cards need about those lists, in one round trip rather than four.
  // A bingo card's miniature is its whole card, so its cells come too, read
  // as the reader like everything else here.
  const extras = await client.query<{
    previews: { list_id: string; igdb_id: number; item_count: number }[];
    likes: {
      content_id: string;
      like_count: number;
      liked_by_viewer: boolean;
    }[];
    comments: { content_id: string; comment_count: number }[];
    custom_cover_scope: string | null;
    cells?: { list_id: string; cell: number; igdb_id: number }[];
  }>(
    `select
      coalesce((select jsonb_agg(item) from public.get_list_preview_items(target_lists => $1::uuid[],items_per_list => 5) item), '[]'::jsonb) as previews,
      coalesce((select jsonb_agg(liked) from public.get_content_likes(target_type => 'list',target_ids => $1::uuid[]) liked), '[]'::jsonb) as likes,
      coalesce((select jsonb_agg(counted) from public.get_content_comment_counts(target_type => 'list',target_ids => $1::uuid[]) counted), '[]'::jsonb) as comments,
      (select custom_cover_scope from public.profiles where id = $2) as custom_cover_scope,
      coalesce((select jsonb_agg(jsonb_build_object('list_id',card.list_id,'cell',card.cell,'igdb_id',card.igdb_id))
         from public.game_list_items card where card.list_id = any($3::uuid[]) and card.cell is not null), '[]'::jsonb) as cells`,
    [ids, viewerId, cards],
  );
  const { custom_cover_scope } = extras.rows[0];
  const previews = { rows: extras.rows[0].previews };
  const likes = { rows: extras.rows[0].likes };
  const comments = { rows: extras.rows[0].comments };
  const cells = extras.rows[0].cells ?? [];
  const preference = { rows: [{ custom_cover_scope }] };
  const gameIds = [
    ...new Set([...previews.rows, ...cells].map((row) => Number(row.igdb_id))),
  ];
  const [games, covers, tiers] = await series(
    () => getGamesByIds(gameIds),
    async () =>
      ownerId === viewerId ||
      preference.rows[0]?.custom_cover_scope === "EVERYONE"
        ? await client.query(
            "select igdb_id,custom_cover_url from public.user_games where profile_id=$1 and igdb_id=any($2::integer[])",
            [ownerId, gameIds],
          )
        : { rows: [] as { igdb_id: number; custom_cover_url: string }[] },
    // Every board on the page in one pass: three queries in all, rather than
    // three for each tierlist, one after another.
    () =>
      getTierlistPreviews(
        client,
        lists.filter((list) => list.kind === "TIERLIST").map((list) => list.id),
        {
          pyramids: new Set(
            lists
              .filter((list) => list.tier_shape === "PYRAMID")
              .map((list) => list.id),
          ),
        },
      ),
  );
  const byGame = new Map(games.map((game) => [game.id, game]));
  const byCover = new Map(
    covers.rows.map((row) => [row.igdb_id, row.custom_cover_url]),
  );
  const byTier = tiers;
  const byLike = new Map(
    likes.rows.map((row) => [
      row.content_id,
      { count: Number(row.like_count), mine: Boolean(row.liked_by_viewer) },
    ]),
  );
  const byComment = new Map(
    comments.rows.map((row) => [row.content_id, Number(row.comment_count)]),
  );
  const coverOf = (igdbId: number) => {
    const game = byGame.get(Number(igdbId));
    return game
      ? {
          url: resolveGameCover(game.coverUrl, byCover.get(game.id)),
          fallbackUrl: game.coverUrl,
          name: game.name,
        }
      : null;
  };
  const data: ListPreview[] = lists.map((list) => {
    const items = previews.rows.filter((row) => row.list_id === list.id);
    const tier = byTier.get(list.id);
    // Every kind as itself: this once called anything but a tier list a
    // collection, which would draw a bingo card as a plain stack.
    const kind: ListKind = LIST_KINDS.includes(list.kind as ListKind)
      ? (list.kind as ListKind)
      : "COLLECTION";
    const card =
      kind === "BINGO"
        ? new Map(
            cells
              .filter((cell) => cell.list_id === list.id)
              .map((cell) => [Number(cell.cell), Number(cell.igdb_id)]),
          )
        : null;
    return {
      id: list.id,
      publicId: list.public_id,
      name: list.name,
      description: list.description,
      visibility: list.visibility,
      ranked: Boolean(list.ranked),
      kind,
      tierShape: list.tier_shape === "PYRAMID" ? "PYRAMID" : "ROWS",
      draft: Boolean(list.draft),
      owner: list.owner,
      count: tier?.count ?? Number(items[0]?.item_count ?? 0),
      tierRows: tier?.rows,
      // The centre is FREE and never stored, so it comes out null with the
      // empty cells; a game the catalogue no longer knows leaves its cell
      // empty rather than shifting the others along.
      bingoCells: card
        ? Array.from({ length: BINGO_CELLS }, (_, index) => {
            const igdbId = card.get(index);
            return igdbId === undefined ? null : coverOf(igdbId);
          })
        : undefined,
      covers: tier
        ? []
        : items.flatMap((item) => {
            const cover = coverOf(item.igdb_id);
            return cover ? [cover] : [];
          }),
      likes: byLike.get(list.id)?.count ?? 0,
      likedByViewer: byLike.get(list.id)?.mine ?? false,
      comments: byComment.get(list.id) ?? 0,
      updatedAt: new Date(list.updated_at).toISOString(),
      folderIds: list.folders,
    };
  });
  return { data, ...base };
}
