import "server-only";
import type { PoolClient } from "pg";
import { getGamesByIds } from "@/integrations/igdb/igdb";
import { contentKey } from "@/shared/utils/public-id";
import {
  awardGameIds,
  parseAward,
  AwardValidationError,
  type AwardRecord,
  type AwardCategory,
} from "@/features/awards/awards";
import type { ProfileLevel } from "@/features/profile/profile-level";
import { ApiFailure } from "@/server/api/route";

export function awardKey(request: Request, suffix = false) {
  const parts = new URL(request.url).pathname.split("/");
  const key = contentKey(parts.at(suffix ? -2 : -1) ?? "");
  if (!key) throw new ApiFailure("invalid_request", "Invalid award id.");
  return key;
}

export function awardBody(body: unknown) {
  try {
    return parseAward(body);
  } catch (error) {
    if (error instanceof AwardValidationError)
      throw new ApiFailure(
        "invalid_request",
        "Check the award rules and categories.",
        { field: error.message },
      );
    throw error;
  }
}

export async function checkAwardGames(categories: AwardCategory[]) {
  const ids = awardGameIds(categories);
  if (!ids.length) return;
  const games = await getGamesByIds(ids);
  if (games.length !== ids.length)
    throw new ApiFailure(
      "invalid_request",
      "A nominated game could not be found.",
      { field: "nominees" },
    );
}

export async function readAward(
  client: PoolClient,
  key: readonly [string, string],
  viewer: string | null,
) {
  const { rows } = await client.query<
    AwardRecord & {
      live_categories: AwardCategory[];
      author: Record<string, unknown>;
      source_list: { public_id: string; name: string } | null;
      like_count: number;
      liked_by_viewer: boolean;
      comment_count: number;
      viewer_follows: boolean;
      standing: ProfileLevel | null;
    }
  >(
    // The like and comment counts ride the same read, the way a list page's
    // do: three more round trips for three numbers is the shape that made
    // pages slow before. So does the author's standing, for the level badge
    // in the byline that a list's page draws from its own answer.
    `select a.*,public.live_award_categories(a.id) as live_categories,
     json_build_object('id',p.id,'username',p.username,'display_name',p.display_name,'avatar_url',p.avatar_url,'verified',p.verified,
       'content_comment_scope',p.content_comment_scope) as author,
     case when l.id is not null then json_build_object('public_id',l.public_id,'name',l.name) else null end as source_list,
     (select count(*)::integer from public.content_likes k where k.content_type='award' and k.content_id=a.id) as like_count,
     exists(select 1 from public.content_likes k where k.content_type='award' and k.content_id=a.id and k.profile_id=$2::uuid) as liked_by_viewer,
     (select count(*)::integer from public.content_comments c where c.content_type='award' and c.content_id=a.id and c.deleted_at is null) as comment_count,
     exists(select 1 from public.follows f where f.follower_id=$2::uuid and f.following_id=a.profile_id) as viewer_follows,
     (select to_jsonb(lv) from public.profile_level(target => a.profile_id) lv) as standing
     from public.game_awards a join public.profiles p on p.id=a.profile_id
     left join public.game_lists l on l.id=a.source_list_id
     where a.${key[0]}=$1 limit 1`,
    [key[1], viewer],
  );
  const row = rows[0];
  if (!row) throw new ApiFailure("not_found", "No visible award with that id.");
  const {
    live_categories,
    author,
    source_list,
    like_count,
    liked_by_viewer,
    comment_count,
    viewer_follows,
    standing,
    ...record
  } = row;
  const valid = new Set(awardGameIds(live_categories));
  return {
    data: { ...record, categories: live_categories },
    author,
    standing,
    source_list,
    social: { like_count, liked_by_viewer, comment_count, viewer_follows },
    owned: row.profile_id === viewer,
    invalid_ids:
      row.profile_id === viewer
        ? awardGameIds(row.categories).filter((id) => !valid.has(id))
        : [],
  };
}
