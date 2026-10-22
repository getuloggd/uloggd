import "server-only";
import type { PoolClient } from "pg";
import {
  screenshotKindColumns,
  withScreenshotKind,
} from "@/features/activity/server/api/screenshot-kind";
import type {
  JourneyMoment,
  JourneyReaction,
} from "@/features/journal/journey-timeline";

/**
 * The likes and the replies of a page of a journey's sessions, keyed by the
 * session's id. Through the same two functions the feed counts them with,
 * so a session reads the same number here as on its card: the likes are
 * anybody's, the reader's own among them, and the replies are the ones the
 * reader may see.
 */
export async function readSessionReactions(
  client: PoolClient,
  ids: string[],
): Promise<Record<string, JourneyReaction>> {
  if (!ids.length) return {};
  const { rows } = await client.query<{
    content_id: string;
    like_count: string | number;
    liked_by_viewer: boolean;
    comment_count: string | number | null;
  }>(
    `select liked.content_id, liked.like_count, liked.liked_by_viewer,
            counted.comment_count
       from public.get_content_likes(
              target_type => 'diary', target_ids => $1::uuid[]) liked
       left join public.get_content_comment_counts(
              target_type => 'diary', target_ids => $1::uuid[]) counted
         on counted.content_id = liked.content_id`,
    [[...new Set(ids)]],
  );
  const result: Record<string, JourneyReaction> = {};
  for (const row of rows)
    result[row.content_id] = {
      like_count: Number(row.like_count) || 0,
      liked_by_viewer: Boolean(row.liked_by_viewer),
      comment_count: Number(row.comment_count) || 0,
    };
  return result;
}

/**
 * How many of a session's moments the answer carries. The journey page's
 * card shows six, and `counts` says how many there are in all, so its "+N"
 * stays true past the cap; twelve leaves a reader of the API some room
 * without letting one session that claims hundreds weigh on the page.
 */
const MOMENTS_PER_SESSION = 12;

/**
 * A page of sessions' moments, the first `MOMENTS_PER_SESSION` of each, and
 * how many each claims in all, both keyed by the session's id.
 */
export type SessionMoments = {
  moments: Record<string, JourneyMoment[]>;
  counts: Record<string, number>;
};

/**
 * The shots and clips each session of the page claims, through a SHOT event
 * on it, in the order they were taken. Only what the reader may see comes
 * back (the screenshots' own policy decides), and nothing is associated by
 * date: a picture that happens to fall on the day is not a moment of it.
 *
 * Capped per session rather than per page: one cap for the whole page, in
 * the order the pictures were taken, let a session that claims hundreds use
 * it up, and the sessions after it on the page showed none. The same picture
 * claimed twice by one session is one moment of it, at its first claim, and
 * counts once.
 */
export async function readSessionMoments(
  client: PoolClient,
  ids: string[],
): Promise<SessionMoments> {
  if (!ids.length) return { moments: {}, counts: {} };
  const { rows } = await client.query<{
    entry_id: string;
    public_id: string;
    image_url: string;
    thumbnail_url: string | null;
    contains_spoilers: boolean;
    sensitive: boolean;
    claimed: string | number;
  }>(
    `select ranked.entry_id, ranked.public_id, ranked.image_url,
            ranked.thumbnail_url, ranked.contains_spoilers, ranked.sensitive,
            ranked.claimed, ${screenshotKindColumns("ranked")}
       from (
         select claim.*,
                row_number() over (partition by claim.entry_id
                  order by claim.at, claim.created_at, claim.public_id) as place,
                count(*) over (partition by claim.entry_id) as claimed
           from (
             select distinct on (event.entry_id, shot.id)
                    event.entry_id, event.at, event.created_at,
                    shot.public_id, shot.image_url, shot.thumbnail_url,
                    shot.contains_spoilers, shot.sensitive,
                    ${screenshotKindColumns("shot")}
               from public.diary_entry_events event
               join public.screenshots shot on shot.id = event.screenshot_id
              where event.entry_id = any($1::uuid[])
                and event.kind = 'SHOT'
                and shot.deleted_at is null
              order by event.entry_id, shot.id, event.at, event.created_at
           ) claim
       ) ranked
      where ranked.place <= $2
      order by ranked.entry_id, ranked.place`,
    [[...new Set(ids)], MOMENTS_PER_SESSION],
  );
  const moments: Record<string, JourneyMoment[]> = {};
  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.entry_id] = Number(row.claimed);
    const item = withScreenshotKind(row);
    (moments[row.entry_id] ??= []).push({
      public_id: item.public_id,
      image_url: item.image_url,
      thumbnail_url: item.thumbnail_url,
      contains_spoilers: item.contains_spoilers,
      sensitive: item.sensitive,
      kind: item.kind,
      ...(item.kind === "clip" && typeof item.duration_ms === "number"
        ? { duration_ms: item.duration_ms }
        : {}),
      // Already absolute (`withScreenshotKind` resolves the stored key), so
      // a card can play the clip as a preview without asking for it again.
      ...(item.kind === "clip" && typeof item.video_url === "string"
        ? { video_url: item.video_url }
        : {}),
    });
  }
  return { moments, counts };
}

/** How many of a run's moments its answer carries, as a preview. */
const JOURNEY_MOMENTS_SHOWN = 24;

/**
 * The pictures a whole run claims, through a SHOT event on any of its
 * sessions, the first `JOURNEY_MOMENTS_SHOWN` in the order they were taken,
 * and how many the reader may see in all. Nothing is associated by falling
 * between two dates, which is how a screenshot of another game ends up in
 * somebody's playthrough. A moment may be a clip: its kind, its poster in
 * image_url and its video.
 *
 * The same picture claimed by two events, on one session or on two, is one
 * moment, at its first claim: a distinct over the event's time as well kept
 * it, and drew it, once per claim. The total is counted over every row
 * before the limit, so it is the run's, not the preview's.
 */
export async function readJourneyMoments(
  client: PoolClient,
  journeyId: string,
) {
  const { rows } = await client.query<{
    public_id: string;
    image_url: string;
    contains_spoilers: boolean;
    sensitive: boolean;
    at: string;
    claimed: string | number;
  }>(
    `select claim.public_id, claim.image_url, claim.contains_spoilers,
            claim.sensitive, claim.at, ${screenshotKindColumns("claim")},
            count(*) over () as claimed
       from (
         select distinct on (shot.id)
                shot.public_id, shot.image_url, shot.contains_spoilers,
                shot.sensitive, event.at, event.created_at,
                ${screenshotKindColumns("shot")}
           from public.diary_entry_events event
           join public.diary_entries entry on entry.id = event.entry_id
           join public.screenshots shot on shot.id = event.screenshot_id
          where entry.journey_id = $1
            and event.kind = 'SHOT'
            and shot.deleted_at is null
          order by shot.id, event.at, event.created_at
       ) claim
      order by claim.at, claim.created_at, claim.public_id
      limit $2`,
    [journeyId, JOURNEY_MOMENTS_SHOWN],
  );
  return {
    shots: rows.map(({ claimed: _claimed, ...shot }) => {
      void _claimed;
      return withScreenshotKind(shot);
    }),
    total: Number(rows[0]?.claimed ?? 0),
  };
}
