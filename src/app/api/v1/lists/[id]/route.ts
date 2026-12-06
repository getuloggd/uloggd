import { readContentContext } from "@/features/activity/server/api/content-read";
import type { ListRecord } from "@/features/activity/content-types";
import type { ListViewerInvitation } from "@/features/lists/list-invitations";
import {
  jsonBody,
  optionalBool,
  optionalOneOf,
  optionalTrimmedText,
  optionalUuidList,
} from "@/server/api/body";
import { VISIBILITIES } from "@/server/api/enums";
import { applyCommentsScope } from "@/features/comments/server/api/comments";
import { ApiFailure, apiRoute } from "@/server/api/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = apiRoute({
  public: true,
  scope: "lists.read",
  bucket: "read",
  handle: async ({ request, identity, db }) => {
    const id = decodeURIComponent(
      new URL(request.url).pathname.split("/").pop() ?? "",
    );
    if (!/^[0-9a-zA-Z_-]{1,64}$/.test(id))
      throw new ApiFailure("invalid_request", "That is not a list id.");

    return await db(async (client) => {
      // A copy credits the list it was made from (duplicated_from) only as
      // its reader may see that list: the original is read here under the
      // reader's own policies, so one deleted, or one this reader can no
      // longer see (made private, behind a block), is no credit at all
      // rather than a name and a link to a page that refuses them. An
      // original that is a draft again credits nobody, even to its
      // collaborators who can still read it, as duplicate_game_list refuses
      // somebody else's draft as a source. A copy of one's own list credits
      // nobody.
      const { rows: lists } = await client.query<ListRecord>(
        `select l.id,l.public_id,l.profile_id,l.name,l.description,l.visibility,l.ranked,l.kind,l.tier_shape,l.comments_scope,l.draft,l.created_at,l.updated_at,
          coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'public_id',f.public_id,'name',f.name) order by f.position asc, f.created_at asc)
             from public.list_folder_items i
             join public.list_folders f on f.id = i.folder_id
            where i.list_id = l.id), '[]'::jsonb) as folders,
          json_build_object('username',p.username,'display_name',p.display_name,'avatar_url',p.avatar_url,'verified',p.verified,'content_comment_scope',p.content_comment_scope) as profiles,
          (select json_build_object('public_id',o.public_id,'name',o.name,'owner',json_build_object('username',op.username,'display_name',op.display_name))
             from public.game_lists o
             join public.profiles op on op.id = o.profile_id
            where o.id = l.duplicated_from and o.profile_id <> l.profile_id and not o.draft) as duplicated_from
          from public.game_lists l join public.profiles p on p.id=l.profile_id where l.id::text=$1 or l.public_id=$1 limit 1`,
        [id],
      );
      const list = lists[0];
      if (!list) throw new ApiFailure("not_found", "No list with that id.");

      const { rows: collaborators } = await client.query(
        `select c.profile_id, p.username, p.display_name, p.avatar_url, p.verified, c.role
           from public.list_collaborators c
           join public.profiles p on p.id = c.profile_id
          where c.list_id = $1
          order by c.created_at asc`,
        [list.id],
      );
      // Credit on an item only means something on a shared list.
      const shared = collaborators.length > 0;
      const owned = list.profile_id === identity?.profileId;
      // The owner and an EDITOR set the order and look after every game
      // (0159), as private.can_arrange_list decides.
      const arranges =
        owned ||
        collaborators.some(
          (person) =>
            person.profile_id === identity?.profileId &&
            person.role === "EDITOR",
        );
      const { rows: items } = await client.query(
        `select i.id, i.igdb_id, i.game_slug, i.position, i.cell, i.note,
                i.mark_mode, i.mark_color, i.created_at,
                case when $2 and p.id is not null
                  then json_build_object('username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url)
                end as added_by,
                -- Whether the reader may change this game: the owner and an
                -- EDITOR any of them, a collaborator the ones they added.
                ($4::uuid is not null and ($5 or i.added_by = $4)) as mine
           from public.game_list_items i
           -- Before a list is shared only its owner can add to it, so an item
           -- with no recorded author is the owner's pick.
           left join public.profiles p on p.id = coalesce(i.added_by, $3::uuid)
          where i.list_id = $1
          -- A card in its cells' order; nothing else has a cell, so every
          -- other list keeps its own order.
          order by i.cell asc nulls last, i.position asc, i.id asc
          `,
        [
          list.id,
          shared,
          list.profile_id,
          identity?.profileId ?? null,
          arranges,
        ],
      );

      const canEdit =
        owned ||
        collaborators.some(
          (person) => person.profile_id === identity?.profileId,
        );
      // An invitation waiting on the reader, so the page can offer to accept
      // it. Row level security shows each invitee their own (0155).
      const invitation =
        identity?.profileId && !canEdit
          ? ((
              await client.query<ListViewerInvitation>(
                `select i.expires_at, i.role,
                        json_build_object('username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'verified', p.verified) as invited_by
                   from public.list_invitations i
                   join public.profiles p on p.id = i.invited_by
                  where i.list_id = $1 and i.profile_id = $2`,
                [list.id, identity.profileId],
              )
            ).rows[0] ?? null)
          : null;
      const context = await readContentContext(
        client,
        identity?.profileId ?? null,
        "list",
        list,
      );
      const { rows: extra } = await client.query(
        `select
        case when $4='TIERLIST' then array(select public.tierlist_live_ids(target_list => $1)) else array[]::integer[] end as live_ids,
        coalesce((select jsonb_agg(jsonb_build_object('profile_id',profile_id,'igdb_id',igdb_id,'custom_cover_url',custom_cover_url))
          from public.user_games where $3::uuid is not null and profile_id=any(array[$2::uuid,$3::uuid]) and igdb_id=any($5::integer[])),'[]'::jsonb) as covers,
        coalesce((select jsonb_agg(jsonb_build_object('igdb_id',igdb_id,'status',status,'playing',playing,'backlog',backlog,'wishlist',wishlist,'liked',liked,'quick_rating',quick_rating,'custom_cover_url',custom_cover_url))
          from public.user_games where profile_id=$3 and igdb_id=any($5::integer[])),'[]'::jsonb) as viewer_states`,
        [
          list.id,
          list.profile_id,
          identity?.profileId ?? null,
          list.kind,
          items.map((item) => item.igdb_id),
        ],
      );
      // The reader's own marks on a card, read under their own policy, which
      // shows each account its rows and nobody else's. Only asked with an
      // identity: a visitor has no grant on the table at all, and marks in
      // the browser are the browser's.
      const marks =
        list.kind === "BINGO" && identity?.profileId
          ? (
              await client.query<{ item_id: string }>(
                `select m.item_id
                   from public.list_bingo_marks m
                   join public.game_list_items i on i.id = m.item_id
                  where i.list_id = $1
                  order by i.cell asc`,
                [list.id],
              )
            ).rows.map((row) => row.item_id)
          : [];
      return {
        data: {
          ...list,
          owned,
          items,
          collaborators,
          can_edit: canEdit,
          can_arrange: arranges,
          invitation,
        },
        context: { ...context, covers: extra[0].covers },
        live_ids: extra[0].live_ids,
        viewer_states: extra[0].viewer_states,
        viewer_marks: marks,
      };
    });
  },
});

export const PATCH = apiRoute({
  scope: "lists.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const id = decodeURIComponent(
      new URL(request.url).pathname.split("/").pop() ?? "",
    );
    if (!/^[0-9a-zA-Z_-]{1,64}$/.test(id))
      throw new ApiFailure("invalid_request", "That is not a list id.");
    const body = await jsonBody(request);

    return await db(async (client) => {
      const { rows: lists } = await client.query(
        `select id, name, description, visibility, ranked
           from public.game_lists
          where id::text = $1 or public_id = $1
          limit 1`,
        [id],
      );
      const before = lists[0];
      if (!before)
        throw new ApiFailure("not_found", "No list of yours with that id.");
      const keep = <T>(next: T | null, current: T) =>
        next === null ? current : next;

      await applyCommentsScope(client, "list", before.id, body);

      await client.query(
        `select public.update_game_list(
           target_list => $1, list_name => $2, list_description => $3,
           list_visibility => $4::public."Visibility", list_ranked => $5)`,
        [
          before.id,
          // As update_game_list counts it: 1 to 100 code points once trimmed.
          keep(optionalTrimmedText(body, "name", 100), before.name),
          // As update_game_list counts it: 500 code points once trimmed. An
          // empty text takes the description away.
          keep(
            optionalTrimmedText(body, "description", 500),
            before.description,
          ),
          keep(
            optionalOneOf(body, "visibility", VISIBILITIES),
            before.visibility,
          ),
          keep(optionalBool(body, "ranked"), before.ranked),
        ],
      );

      // Publishing a draft, or turning a list back into one. Publishing is
      // where the visibility is chosen; until then a draft is private.
      const draft = optionalBool(body, "draft");
      if (draft !== null)
        await client.query(
          `select public.set_game_list_draft(
             target_list => $1, is_draft => $2,
             next_visibility => $3::public."Visibility")`,
          [
            before.id,
            draft,
            optionalOneOf(body, "visibility", VISIBILITIES) ?? "PUBLIC",
          ],
        );

      // Filing, which is not editing: a folder is a heading the owner put
      // over some of their lists, and it carries no visibility of its own. A
      // list can be under several, because "Zelda" and "2026" are both true
      // of the same one.
      //
      // The whole set arrives at once and replaces what was there, which is
      // what a row of checkboxes means. The database refuses a folder that is
      // not the caller's, so nothing here repeats that check: repeating it is
      // how the two drift apart. An empty set takes the list out of every
      // folder, as the reference says, and is what the settings dialog sends
      // for a list in none: refused, it failed every save of such a list.
      const folders = optionalUuidList(body, "folder_ids", 40, 0);
      if (folders) {
        await client.query(
          `delete from public.list_folder_items
            where list_id = $1 and not (folder_id = any($2::uuid[]))`,
          [before.id, folders],
        );
        if (folders.length)
          await client.query(
            `insert into public.list_folder_items (folder_id, list_id)
             select unnest($2::uuid[]), $1
             on conflict do nothing`,
            [before.id, folders],
          );
      }

      const { rows } = await client.query(
        `select l.id, l.public_id, l.name, l.description, l.visibility,
                l.ranked, l.kind, l.tier_shape, l.comments_scope, l.draft,
                l.updated_at,
                coalesce((select jsonb_agg(jsonb_build_object(
                    'id', f.id, 'public_id', f.public_id, 'name', f.name)
                    order by f.position asc, f.created_at asc)
                   from public.list_folder_items i
                   join public.list_folders f on f.id = i.folder_id
                  where i.list_id = l.id), '[]'::jsonb) as folders
           from public.game_lists l where l.id = $1`,
        [before.id],
      );
      return { data: rows[0] };
    });
  },
});

export const DELETE = apiRoute({
  scope: "lists.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const id = decodeURIComponent(
      new URL(request.url).pathname.split("/").pop() ?? "",
    );
    if (!/^[0-9a-zA-Z_-]{1,64}$/.test(id))
      throw new ApiFailure("invalid_request", "That is not a list id.");

    const removed = await db(async (client) => {
      const { rowCount } = await client.query(
        "delete from public.game_lists where id::text = $1 or public_id = $1",
        [id],
      );
      return rowCount ?? 0;
    });
    if (removed === 0)
      throw new ApiFailure("not_found", "No list of yours with that id.");
    return { data: { id, deleted: true } };
  },
});
