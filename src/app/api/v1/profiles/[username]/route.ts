import { ApiFailure, apiRoute } from "@/server/api/route";
import { lastSegment, HANDLE } from "@/server/api/path";
import {
  PROFILE_COLUMNS,
  PROFILE_TARGET,
} from "@/features/profile/server/api/profile-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = apiRoute({
  public: true,
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, db }) =>
    db(async (client) => {
      const { rows } = await client.query(
        `with target as (${PROFILE_TARGET}),
      profile as (select ${PROFILE_COLUMNS} from public.profiles where id=(select id from target))
      select to_jsonb(profile) || jsonb_build_object('mission_streak',
          (select jsonb_build_object('current', s.streak, 'best', s.best)
             from public.profile_mission_streak(target => profile.id) s)) as data,
        coalesce((select jsonb_agg(s) from public.profile_suspension(target => profile.id) s),'[]'::jsonb) as suspension
      from profile`,
        [lastSegment(request, "username", HANDLE)],
      );
      if (!rows[0])
        throw new ApiFailure("not_found", "No account with that name.");
      return rows[0];
    }),
});
