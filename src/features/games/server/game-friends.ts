import "server-only";
import type { PoolClient } from "pg";
import { asOwner } from "@/server/api/owner";
import type { AuthUser } from "@/server/auth/session";
import {
  gameFriendsFromRows,
  type GameFriendRow,
  type GameFriends,
} from "@/features/games/game-friends";

/** How many people the panel and its dialog can list; the total says the rest. */
export const GAME_FRIENDS_LIMIT = 60;

/**
 * The people the viewer follows who have this game in a library the viewer
 * may read, or a review of it the viewer may read, newest first.
 *
 * Whose follows is the transaction's own identity, never a parameter, so the
 * statement can only answer about the person asking; an anonymous request
 * has no id and gets nobody. Everything else is the database's own rule,
 * read as the viewer, so the panel shows nothing their profiles would not:
 *
 * - `user_games_visible_read` gives a library row only when the library is
 *   public, or for followers and the viewer follows them, and never across a
 *   block in either direction.
 * - `reviews_visible_read` gives a review only when its visibility lets the
 *   viewer read it, and never across a block or from a suspended author
 *   (`author_hidden_from_viewer`).
 * - A suspended account's profile page shows the suspension and nothing
 *   else, but the library policy does not ask about suspensions, so the
 *   accounts `hidden_suspended_profiles()` names are left out here, as the
 *   people search leaves them out.
 *
 * The newest review per person is the one named (several runs of a game can
 * each have one); a person is ordered by the newer of their library row's
 * change and that review. `reviews_profile_game_created_idx` and the
 * library's (profile, game) key serve both lookups per followed account.
 */
export const GAME_FRIENDS = `with followed as materialized (
  select f.following_id as id
    from public.follows f
   where f.follower_id = (select private.current_profile_id())
     and not exists (
       select 1 from public.hidden_suspended_profiles() hidden(id)
        where hidden.id = f.following_id)
), shelved as (
  select g.profile_id, g.status::text as status, g.playing, g.backlog,
         g.wishlist, g.quick_rating, g.updated_at
    from public.user_games g
   where g.igdb_id = $1
     and g.profile_id in (select id from followed)
), reviewed as (
  select distinct on (r.profile_id)
         r.profile_id, r.public_id, r.rating, r.rating_mode::text as rating_mode,
         r.recommended, r.created_at
    from public.reviews r
   where r.igdb_id = $1
     and r.profile_id in (select id from followed)
   order by r.profile_id, r.created_at desc, r.id desc
)
select p.id as profile_id, p.username, p.display_name, p.avatar_url,
       p.verified, s.status, s.playing, s.backlog, s.wishlist, s.quick_rating,
       rv.public_id as review_id, rv.rating as review_rating,
       rv.rating_mode as review_rating_mode,
       rv.recommended as review_recommended,
       (count(*) over ())::int as total
  from public.profiles p
  left join shelved s on s.profile_id = p.id
  left join reviewed rv on rv.profile_id = p.id
 where p.username is not null
   and (s.profile_id is not null or rv.profile_id is not null)
 order by greatest(s.updated_at, rv.created_at) desc, p.id
 limit $2`;

/**
 * Runs the statement in the transaction it is handed, which must be the
 * viewer's own (`asOwner`, or a request's `db`), as `uloggd_authenticated`
 * with their identity: RLS is the rule here, so a client that bypassed it
 * would list what the viewer may not read.
 */
export async function readGameFriends(
  client: Pick<PoolClient, "query">,
  gameId: number,
  limit = GAME_FRIENDS_LIMIT,
): Promise<GameFriends> {
  const { rows } = await client.query<GameFriendRow>(GAME_FRIENDS, [
    gameId,
    limit,
  ]);
  return gameFriendsFromRows(rows);
}

/** The game page's read, under the signed-in viewer's own identity. */
export function getGameFriends(
  viewer: AuthUser,
  gameId: number,
): Promise<GameFriends> {
  return asOwner(
    viewer.id,
    (client) => readGameFriends(client, gameId),
    viewer.mfaVerified,
    viewer.passkeyVerified,
  );
}
