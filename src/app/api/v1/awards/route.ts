import { apiRoute } from "@/server/api/route";
import { jsonBody } from "@/server/api/body";
import {
  awardBody,
  checkAwardGames,
} from "@/features/awards/server/api/awards";
import { getGamesByIds } from "@/integrations/igdb/igdb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SORTS: Record<string, string> = {
  recent: "a.updated_at desc,a.id desc",
  oldest: "a.updated_at asc,a.id asc",
  name: "lower(a.name) asc,a.id asc",
  likes: "like_count desc,a.updated_at desc,a.id desc",
};

/**
 * Somebody's awards, or the community's.
 *
 * `username` is one person's shelf, the way `/profiles/:name/lists` is, and
 * answers with the totals the page's header shows; `view=community` is the
 * published editions of everybody. Drafts are filtered by the database: an
 * edition in DRAFT is readable by its owner alone, so asking for somebody
 * else's drafts comes back empty rather than refused.
 */
export const GET = apiRoute({
  public: true,
  scope: "lists.read",
  bucket: "read",
  handle: async ({ request, identity, db }) => {
    const params = new URL(request.url).searchParams;
    const owner = params.get("username") ?? null;
    const viewer = identity?.profileId ?? null;
    const mine = params.get("view") === "mine";
    const status = (params.get("status") ?? "ALL").toUpperCase();
    const statusFilter =
      status === "DRAFT" || status === "PUBLISHED" ? status : null;
    const order = SORTS[params.get("sort") ?? "recent"] ?? SORTS.recent;
    const q = (params.get("q") ?? "").trim().slice(0, 60);
    const page = Math.max(
      1,
      Math.min(1000, Math.trunc(Number(params.get("page")) || 1)),
    );
    const size = Math.max(
      1,
      Math.min(48, Math.trunc(Number(params.get("limit")) || 24)),
    );
    const { rows, totals } = await db(async (client) => {
      // Community and "mine" keep their old meaning; a username scopes to
      // that person, whose drafts only they can see.
      const scope = `($1::text is null or p.username=$1)
         and ($2::boolean=false or a.profile_id=$3::uuid)
         and (($1::text is not null or $2::boolean) or a.status='PUBLISHED')`;
      const { rows } = await client.query<
        Record<string, unknown> & {
          matching: number;
          preview: {
            name: string;
            nominees: number[];
            winner: number | null;
          }[];
        }
      >(
        `select a.id,a.public_id,a.name,a.year,a.mode,a.visibility,a.status,a.updated_at,a.rules,
       jsonb_array_length(a.categories) as category_count,
       (select count(*)::integer from jsonb_array_elements(live.categories) c where c->'winner'<>'null'::jsonb) as winner_count,
       -- The first four categories, which is what the card has room to draw.
       (select coalesce(jsonb_agg(jsonb_build_object('name',c->>'name','nominees',c->'nominees','winner',c->'winner') order by n),'[]')
          from jsonb_array_elements(live.categories) with ordinality as rows(c,n) where n<=4) as preview,
       json_build_object('id',p.id,'username',p.username,'display_name',p.display_name,'avatar_url',p.avatar_url,'verified',p.verified) as author,
       (select count(*)::integer from public.content_likes k where k.content_type='award' and k.content_id=a.id) as like_count,
       exists(select 1 from public.content_likes k where k.content_type='award' and k.content_id=a.id and k.profile_id=$3::uuid) as liked_by_viewer,
       (select count(*)::integer from public.content_comments c where c.content_type='award' and c.content_id=a.id and c.deleted_at is null) as comment_count,
       count(*) over()::integer as matching
       from public.game_awards a join public.profiles p on p.id=a.profile_id
       cross join lateral (select public.live_award_categories(a.id) as categories) live
       where ${scope}
       and ($4::text is null or a.status=$4)
       and ($5::text='' or a.name ilike '%'||replace(replace(replace($5,'\\','\\\\'),'%','\\%'),'_','\\_')||'%')
       order by ${order} limit $6 offset $7`,
        [owner, mine, viewer, statusFilter, q, size, (page - 1) * size],
      );
      // The header's numbers are the whole shelf, not the filtered page.
      const totals = owner
        ? (
            await client.query<{
              total: number;
              published: number;
              public: number;
              drafts: number;
              categories: number;
            }>(
              `select count(*)::integer as total,
                 count(*) filter (where a.status='PUBLISHED')::integer as published,
                 count(*) filter (where a.status='PUBLISHED' and a.visibility='PUBLIC')::integer as public,
                 count(*) filter (where a.status='DRAFT')::integer as drafts,
                 coalesce(sum(jsonb_array_length(a.categories)) filter (where a.status='PUBLISHED'),0)::integer as categories
               from public.game_awards a join public.profiles p on p.id=a.profile_id
               where p.username=$1`,
              [owner],
            )
          ).rows[0]
        : null;
      return { rows, totals };
    });
    // Covers are looked up after the connection is handed back: holding a
    // database connection open across a catalogue read starves the pool.
    // Winner first in each row, then the rest, five at most: the card is a
    // board of who won, not an inventory of who was nominated.
    const shown = (row: (typeof rows)[number]) =>
      row.preview.map((category) => ({
        name: category.name,
        nominees: [
          ...(category.winner ? [category.winner] : []),
          ...category.nominees.filter((id) => id !== category.winner),
        ].slice(0, 5),
        winner: category.winner,
      }));
    const ids = [
      ...new Set(rows.flatMap((row) => shown(row).flatMap((c) => c.nominees))),
    ];
    const games = ids.length ? await getGamesByIds(ids) : [];
    const covers = new Map(games.map((game) => [game.id, game.coverUrl]));
    return {
      data: rows.map((row) => {
        const copy: Record<string, unknown> = { ...row };
        delete copy.matching;
        delete copy.preview;
        copy.rows = shown(row).map((category) => ({
          name: category.name,
          winner: category.winner,
          covers: category.nominees
            .map((id) => ({ id, url: covers.get(id) ?? "" }))
            .filter((cover) => cover.url),
        }));
        return copy;
      }),
      matching: rows[0]?.matching ?? 0,
      has_more: (rows[0]?.matching ?? 0) > page * size,
      page,
      ...(totals ? { totals } : {}),
    };
  },
});

export const POST = apiRoute({
  scope: "lists.write",
  bucket: "write",
  status: 201,
  handle: async ({ request, identity, db }) => {
    const doc = awardBody(await jsonBody(request));
    await checkAwardGames(doc.categories);
    return db(async (client) => {
      const { rows } = await client.query(
        `insert into public.game_awards (profile_id,name,year,mode,rules,source,source_list_id,visibility,status,categories)
       values ($1,$2,$3,$4,$5,$6,$7,$8::public."Visibility",$9,$10::jsonb) returning *`,
        [
          identity.profileId,
          doc.name,
          doc.year,
          doc.mode,
          doc.rules,
          doc.source,
          doc.source_list_id,
          doc.visibility,
          doc.status,
          JSON.stringify(doc.categories),
        ],
      );
      return { data: rows[0] };
    });
  },
});
