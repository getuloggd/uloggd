import { apiRoute } from "@/server/api/route";
import { lastSegment } from "@/server/api/path";
import {
  joinMissionChallenge,
  leaveMissionChallenge,
} from "@/features/missions/server/mission-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CHALLENGE = /^[a-z0-9][a-z0-9-]{0,59}$/;

/**
 * Joining a weekly or monthly challenge running today
 * (`public.join_mission_challenge`, migration 0158). Joining twice changes
 * nothing. What was done earlier in the period counts too: progress is
 * counted over the whole week or month, joined or not, and joining is what
 * makes reaching it pay.
 */
export const POST = apiRoute({
  scope: "profile.write",
  bucket: "write",
  handle: ({ request, db }) => {
    const slug = lastSegment(request, "challenge", CHALLENGE);
    return db(async (client) => {
      await joinMissionChallenge(client, slug);
      return { data: { slug, joined: true } };
    });
  },
});

/**
 * Leaving a challenge, until it is completed: a completed one has paid, or
 * will, and stays. Leaving one not joined changes nothing.
 */
export const DELETE = apiRoute({
  scope: "profile.write",
  bucket: "write",
  handle: ({ request, db }) => {
    const slug = lastSegment(request, "challenge", CHALLENGE);
    return db(async (client) => {
      await leaveMissionChallenge(client, slug);
      return { data: { slug, joined: false } };
    });
  },
});
