import { apiRoute } from "@/server/api/route";
import { entitySearch } from "@/features/search/server/api/search-input";
import { containsPattern } from "@/features/search/server/api/contains-pattern";
import { plainTextField } from "@/server/api/plain-text-field";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = apiRoute({
  public: true,
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, identity, db }) => {
    const input = entitySearch(request, ["relevance", "name", "newest"]),
      verified = new URL(request.url).searchParams.get("verified") === "1";
    // The term is a bound parameter, so nothing in it is syntax: its
    // wildcards are escaped rather than deleted, and "ana_b" looks for
    // "ana_b", not "anab". (The deletion, commas and parentheses included,
    // guarded the PostgREST filter string this query used to be.)
    const query = input.query;
    const order =
      input.sort === "name"
        ? "username asc,id"
        : input.sort === "newest"
          ? "created_at desc,id"
          : "verified desc,created_at desc,id";
    // A suspended account is not offered to anyone but staff and itself, the
    // same rule its posts follow. hidden_suspended_profiles() is the short list
    // of who that is for this reader, read once per query: asking per profile
    // meant one function call for every account when there is no query.
    const answer = await db(
      async (client) =>
        (
          await client.query<{
            data: { bio: string | null }[];
            [field: string]: unknown;
          }>(
            `with matching as materialized (
   select id,username,display_name,avatar_url,bio,verified,created_at from public.profiles
   where username is not null and (not $2::boolean or verified) and ($1::text is null or username ilike $1 or display_name ilike $1)
     and not exists(select 1 from public.hidden_suspended_profiles() hidden(id) where hidden.id = profiles.id)
 ), selected as materialized (select *,exists(select 1 from public.follows where follower_id=$4 and following_id=matching.id) as viewer_follows,
   exists(select 1 from public.follows where following_id=$4 and follower_id=matching.id) as follows_viewer
   from matching order by ${order} limit 24 offset $3)
 select coalesce((select jsonb_agg(to_jsonb(s)-'created_at' order by ${order}) from selected s),'[]'::jsonb) as data,
 (select count(*)::int from matching) as total,
 coalesce((select jsonb_agg(l) from public.profile_levels(targets => array(select id from selected)) l),'[]'::jsonb) as levels,
 ${identity ? "coalesce((select jsonb_agg(s) from public.shared_library_counts(targets => array(select id from selected where id<>$4)) s),'[]'::jsonb)" : "'[]'::jsonb"} as shared`,
            [
              query.length >= 2 ? containsPattern(query) : null,
              verified,
              (input.page - 1) * 24,
              identity?.profileId ?? null,
            ],
          )
        ).rows[0],
    );
    // For the person's card, which is a link as a whole: a mention inside it
    // cannot be a link of its own, so it shows the bio as words.
    return {
      ...answer,
      data: answer.data.map((person) => ({
        ...person,
        bio_text: plainTextField(person.bio, "bio"),
      })),
    };
  },
});
