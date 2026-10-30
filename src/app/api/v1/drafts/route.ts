import {
  jsonBody,
  optionalText,
  requireInt,
  requireSlug,
} from "@/server/api/body";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { getGamesByIds } from "@/integrations/igdb/igdb";
import {
  isComposerDraftKind,
  isDraftKind,
  type DraftKind,
  type DraftSummary,
} from "@/features/drafts/drafts";
import type { TierShape } from "@/features/lists/lists-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE = 30;

/**
 * Everything the caller has started and not published.
 *
 * Three sources, one list: composer drafts, lists marked as drafts, and award
 * editions in DRAFT. Each is read under the caller's own identity, and each
 * table's policies answer with the caller's rows alone, so there is no
 * owner filter here to forget.
 */
export const GET = apiRoute({
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, identity, db }) => {
    const params = new URL(request.url).searchParams;
    const kind = params.get("kind");
    const only: DraftKind | null = isDraftKind(kind) ? kind : null;
    const page = Math.max(
      1,
      Math.min(500, Math.trunc(Number(params.get("page")) || 1)),
    );
    const { rows, counts } = await db(async (client) => {
      const { rows } = await client.query<
        Omit<DraftSummary, "game"> & {
          igdb_id: number | null;
          game_slug: string | null;
          list_tier_shape: TierShape | null;
          matching: number;
        }
      >(
        `with every as (
           select d.kind, d.id::text, d.public_id, d.title, d.updated_at,
                  d.igdb_id, d.game_slug, null::text as list_kind,
                  null::text as list_tier_shape, d.image_url
             from public.drafts d where d.profile_id = $1
           union all
           select 'list', l.id::text, l.public_id, l.name, l.updated_at,
                  null, null, l.kind, l.tier_shape, null
             from public.game_lists l where l.profile_id = $1 and l.draft
           union all
           select 'award', a.id::text, a.public_id, a.name, a.updated_at,
                  null, null, null, null, null
             from public.game_awards a where a.profile_id = $1 and a.status = 'DRAFT'
         )
         select *, count(*) over()::integer as matching from every
          where $2::text is null or kind = $2
          order by updated_at desc, id desc
          limit $3 offset $4`,
        [identity.profileId, only, PAGE, (page - 1) * PAGE],
      );
      const { rows: counts } = await client.query<{
        kind: DraftKind;
        count: number;
      }>(
        `select 'review' as kind, count(*) filter (where kind='review')::integer as count from public.drafts where profile_id=$1
         union all select 'session', count(*) filter (where kind='session')::integer from public.drafts where profile_id=$1
         union all select 'screenshot', count(*) filter (where kind='screenshot')::integer from public.drafts where profile_id=$1
         union all select 'list', count(*)::integer from public.game_lists where profile_id=$1 and draft
         union all select 'award', count(*)::integer from public.game_awards where profile_id=$1 and status='DRAFT'`,
        [identity.profileId],
      );
      return { rows, counts };
    });
    // Names and covers after the connection is handed back.
    const ids = [
      ...new Set(rows.flatMap((row) => (row.igdb_id ? [row.igdb_id] : []))),
    ];
    const games = ids.length ? await getGamesByIds(ids) : [];
    const byId = new Map(games.map((game) => [game.id, game]));
    // A list draft says what it will be: its kind (COLLECTION, TIERLIST or
    // BINGO) and, for a tier list, its shape (ROWS or PYRAMID).
    const data: (DraftSummary & {
      list_tier_shape: TierShape | null;
    })[] = rows.map((row) => ({
      kind: row.kind,
      id: row.id,
      public_id: row.public_id,
      title: row.title,
      updated_at: row.updated_at,
      list_kind: row.list_kind ?? null,
      list_tier_shape: row.list_tier_shape ?? null,
      image_url: row.image_url ?? null,
      game:
        row.igdb_id && row.game_slug
          ? {
              id: row.igdb_id,
              slug: row.game_slug,
              name: byId.get(row.igdb_id)?.name ?? null,
              coverUrl: byId.get(row.igdb_id)?.coverUrl ?? null,
            }
          : null,
    }));
    const matching = rows[0]?.matching ?? 0;
    return {
      data,
      counts: Object.fromEntries(counts.map((row) => [row.kind, row.count])),
      matching,
      has_more: matching > page * PAGE,
      page,
    };
  },
});

/** A composer draft: what a review, a session or a screenshot looked like. */
export const POST = apiRoute({
  scope: "profile.write",
  bucket: "write",
  status: 201,
  handle: async ({ request, identity, db }) => {
    const body = await jsonBody(request);
    if (!isComposerDraftKind(body.kind))
      throw new ApiFailure(
        "invalid_request",
        "kind must be review, session or screenshot.",
      );
    const payload = body.payload ?? {};
    if (!payload || typeof payload !== "object" || Array.isArray(payload))
      throw new ApiFailure("invalid_request", "payload must be an object.");
    const igdbId = requireInt(body, "igdb_id");
    if (igdbId <= 0)
      throw new ApiFailure("invalid_request", "igdb_id must be a game id.");
    return db(async (client) => {
      const { rows } = await client.query(
        `insert into public.drafts (profile_id, kind, title, igdb_id, game_slug, payload)
         values ($1, $2, $3, $4, $5, $6::jsonb)
         returning id, public_id, kind, title, igdb_id, game_slug, payload, image_url, updated_at`,
        [
          identity.profileId,
          body.kind,
          (optionalText(body, "title", 200) ?? "").trim(),
          igdbId,
          requireSlug(body, "game_slug"),
          JSON.stringify(payload),
        ],
      );
      return { data: rows[0] };
    });
  },
});
