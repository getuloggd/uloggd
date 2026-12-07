import "server-only";
import type { PoolClient } from "pg";
import type {
  PublicProfile,
  ProfileSummary,
} from "@/features/profile/profile-types";
import { ApiFailure } from "@/server/api/route";

// Enumerating public columns keeps new account settings private by default.
export const PROFILE_COLUMNS = `id,username,display_name,pronouns,bio,drawer,thought,
  avatar_url,banner_url,created_at,verified,verified_at,is_private,
  youtube_username,instagram_username,twitter_username,twitch_username,
  twitch_live_visible,steam_id,steam_username,steam_playing_visible,
  xbox_gamertag,xbox_playing_visible,profile_comment_scope,library_visibility,
  avatar_frame`;

export const PROFILE_TARGET = `select id from public.profiles
  where lower(username) = lower($1)
     or lower(username) = lower(public.resolve_username_alias(candidate => $1))
  order by (lower(username) = lower($1)) desc limit 1`;

export async function readProfile(client: PoolClient, username: string) {
  const { rows } = await client.query<PublicProfile>(
    `select ${PROFILE_COLUMNS} from public.profiles
      where lower(username) = lower($1)
         or lower(username) = lower(public.resolve_username_alias(candidate => $1))
      order by (lower(username) = lower($1)) desc limit 1`,
    [username],
  );
  if (!rows[0]) throw new ApiFailure("not_found", "No account with that name.");
  return rows[0];
}

export async function readProfileSummary(client: PoolClient, username: string) {
  // Scalar aggregates avoid transferring whole collections just to count them.
  const { rows } = await client.query<ProfileSummary>(
    `with target as (${PROFILE_TARGET}),
    -- The library and its shelves in one pass, read as the visitor, so a
    -- library they may not see counts nothing in any of them. Each shelf is
    -- one of the library page's own filters, so its number leads to a shelf
    -- holding that many: played is the COMPLETED status, the "Jogados" chip
    -- the profile's metric links to (paused and dropped games have chips of
    -- their own); playing and backlog are the flags; wishlist is the flag or
    -- the status that came before it. A PLAYING status whose flag was
    -- switched off is not playing: the flag is where that lives now.
    shelves as (
      select count(*)::int as library,
        (count(*) filter (where status = 'COMPLETED'))::int as played,
        (count(*) filter (where playing))::int as playing,
        (count(*) filter (where backlog))::int as backlog,
        (count(*) filter (where wishlist or status = 'WISHLIST'))::int as wishlist
      from public.user_games where profile_id = (select id from target)
    ) select
      shelves.library, shelves.played, shelves.playing, shelves.backlog,
      shelves.wishlist,
      (select count(*)::int from public.game_lists where profile_id = target.id and visibility = 'PUBLIC') as lists,
      (select count(*)::int from public.reviews where profile_id = target.id) as reviews,
      (select count(*)::int from public.diary_entries where profile_id = target.id) as diary,
      -- Runs, so the reviews page can say the same three numbers to whoever
      -- is reading it. Through the table, so a run whose sessions are all
      -- private is not counted for a stranger.
      (select count(*)::int from public.journeys where profile_id = target.id) as journeys,
      -- A capture moderation removed is still readable to moderators, for
      -- the case, but it is in nobody's gallery, so it is not counted in one.
      (select count(*)::int from public.screenshots where profile_id = target.id and deleted_at is null) as screenshots,
      -- What the gallery page says about itself beyond how many there are:
      -- across how many games, and how many of them are behind a spoiler
      -- cover. One row of aggregates either way.
      (select count(distinct igdb_id)::int from public.screenshots where profile_id = target.id and deleted_at is null) as screenshot_games,
      (select count(*)::int from public.screenshots where profile_id = target.id and deleted_at is null and contains_spoilers) as screenshot_spoilers,
      (select count(*)::int from public.follows where following_id = target.id) as followers,
      (select count(*)::int from public.follows where follower_id = target.id) as following,
      exists(select 1 from public.follows where following_id = target.id and follower_id = private.current_profile_id()) as viewer_follows,
      -- The other direction, for "follows you". Nobody follows themselves and
      -- a visitor signed out has no id, so both read false.
      exists(select 1 from public.follows where follower_id = target.id and following_id = private.current_profile_id()) as follows_viewer
      from target, shelves`,
    [username],
  );
  if (!rows[0]) throw new ApiFailure("not_found", "No account with that name.");
  return rows[0];
}
