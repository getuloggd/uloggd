import {
  jsonBody,
  optionalOneOf,
  optionalText,
  optionalUuid,
} from "@/server/api/body";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { reportArcadeApp } from "@/features/arcade/server/arcade-calls";
import { arcadeRefusal } from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REASONS = [
  "HARASSMENT",
  "HATE_SPEECH",
  "SPAM",
  "IMPERSONATION",
  "SEXUAL_CONTENT",
  "CHILD_SAFETY",
  "SELF_HARM",
  "VIOLENCE",
  "PRIVACY",
  "SPOILER",
  "SCAM",
  "OTHER",
] as const;

/**
 * The report dialog's limits (REPORT_DETAILS_MAX and REPORT_OTHER_MIN in
 * features/moderation/report-reasons), written out rather than imported:
 * that module carries the menus' icons, which a route has no use for. A unit
 * test keeps the two equal.
 */
const DETAILS_MAX = 1000;
const OTHER_MIN = 10;

/** Where each kind of content lives, and which column names its author. */
const WHERE: Record<string, { table: string; owner: string }> = {
  REVIEW: { table: "reviews", owner: "profile_id" },
  LIST: { table: "game_lists", owner: "profile_id" },
  SCREENSHOT: { table: "screenshots", owner: "profile_id" },
  DIARY: { table: "diary_entries", owner: "profile_id" },
  PROFILE_COMMENT: { table: "profile_comments", owner: "author_id" },
  CONTENT_COMMENT: { table: "content_comments", owner: "author_id" },
};

/**
 * What can be reported. PROFILE is the account itself and carries no id;
 * ARCADE_APP is a game on Arcade, whose id is the app's.
 */
const KINDS = [
  "PROFILE",
  "REVIEW",
  "LIST",
  "SCREENSHOT",
  "DIARY",
  "PROFILE_COMMENT",
  "CONTENT_COMMENT",
  "ARCADE_APP",
] as const;

function alreadyReported() {
  return new ApiFailure(
    "conflict",
    "You already reported this, and moderation has not closed that report yet.",
  );
}

/**
 * Telling moderation about something.
 *
 * There is no read side and there will not be one. A report is a message to
 * the people who handle them. Letting the reporter watch its progress, or
 * letting anyone count how often an account has been reported, turns the
 * queue into a weapon. The answer says it arrived, and nothing else.
 */
export const POST = apiRoute({
  scope: "social.write",
  bucket: "write",
  status: 201,
  handle: async ({ request, identity, db }) => {
    const body = await jsonBody(request);
    const kind = optionalOneOf(body, "on", KINDS);
    if (!kind) throw new ApiFailure("invalid_request", "on is required.");
    const reason = optionalOneOf(body, "reason", REASONS);
    if (!reason) throw new ApiFailure("invalid_request", "reason is required.");
    const contentId = optionalUuid(body, "id");
    if (kind !== "PROFILE" && !contentId)
      throw new ApiFailure(
        "invalid_request",
        "id is required for anything but a PROFILE report.",
      );

    // A spoiler is something a post or a comment contains, and an account is
    // neither. The database refuses the pair too (reports_spoiler_target_check);
    // saying so here names what was wrong instead of "not allowed here".
    if (reason === "SPOILER" && kind === "PROFILE")
      throw new ApiFailure(
        "invalid_request",
        "SPOILER is for something posted, not for an account.",
      );

    // A scam is what a game does to its players (a fake sign-in, a payment
    // that goes nowhere): in phase 1 only an Arcade game can be reported
    // for it.
    if (reason === "SCAM" && kind !== "ARCADE_APP")
      throw new ApiFailure(
        "invalid_request",
        "SCAM is for a game on Arcade, nothing else.",
      );

    // OTHER names no rule, so it has to say what is wrong: without a sentence
    // it reached the queue as a report nobody could act on. The dialog asks
    // for this before sending; a key has no dialog.
    const details = optionalText(body, "details", DETAILS_MAX);
    if (reason === "OTHER" && (details?.trim().length ?? 0) < OTHER_MIN)
      throw new ApiFailure(
        "invalid_request",
        `OTHER needs details of at least ${OTHER_MIN} characters saying what is wrong.`,
      );

    // A game names no account: the database finds its developer, keeps the
    // play the report came from (the instance, release, origin and latest
    // check), refuses one's own game and a second open report, and asks for
    // a re-check within the hour. Session only, as all of Arcade in phase 1.
    if (kind === "ARCADE_APP") {
      if (identity.kind !== "session")
        throw new ApiFailure(
          "forbidden",
          "This is only reachable while signed in, never with a key.",
        );
      const instanceId = optionalUuid(body, "instance_id");
      try {
        const id = await db((client) =>
          reportArcadeApp(client, {
            appId: contentId!,
            reason,
            details,
            instanceId,
          }),
        );
        return { data: { id, received: true } };
      } catch (error) {
        if ((error as { code?: string }).code === "23505")
          throw alreadyReported();
        throw arcadeRefusal(error) ?? error;
      }
    }

    const username = optionalText(body, "username", 40);
    if (!username)
      throw new ApiFailure(
        "invalid_request",
        "username is required: a report names the account it is about.",
      );

    return await db(async (client) => {
      const { rows: named } = await client.query<{ id: string }>(
        "select id from public.profiles where lower(username) = lower($1)",
        [username],
      );
      const target = named[0];
      if (!target)
        throw new ApiFailure("not_found", "No account with that name.");
      if (target.id === identity.profileId)
        throw new ApiFailure(
          "invalid_request",
          "An account cannot report itself.",
        );

      // The account and the content are two things the caller said, and
      // nothing tied them together: a report naming one person and pointing at
      // somebody else's post would reach moderation looking like theirs. The
      // row has to exist, be of the kind claimed, and belong to the account
      // named, or there is nothing here to report.
      if (contentId) {
        const { table, owner } = WHERE[kind];
        const { rows: found } = await client.query(
          `select 1 from public.${table} where id = $1 and ${owner} = $2`,
          [contentId, target.id],
        );
        if (!found[0])
          throw new ApiFailure(
            "not_found",
            `No ${kind.toLowerCase().replace("_", " ")} of theirs with that id.`,
          );
      }

      // One open report per person per thing. A second one while the first is
      // still waiting adds nothing to the queue but a second card about the
      // same post, and the reporter is better told that the first one is
      // still there than shown a failure. The database holds this for every
      // kind with unique indexes (reports_one_open_content_idx covers what
      // the profile and profile comment indexes did not); this read answers
      // the usual case before an insert is tried, and reads only the caller's
      // own reports, which is all their policy lets them see.
      const { rows: open } = await client.query(
        `select 1 from public.reports
          where reporter_id = $1
            and status in ('OPEN', 'REVIEWING')
            and coalesce(content_type, 'PROFILE') = $2
            and (case when $2 = 'PROFILE' then target_profile_id = $3
                      else content_id = $4 end)
          limit 1`,
        [identity.profileId, kind, target.id, contentId],
      );
      if (open[0]) throw alreadyReported();

      try {
        const { rows } = await client.query<{ id: string }>(
          `insert into public.reports
             (reporter_id, target_profile_id, content_type, content_id, reason,
              details)
           values ($1, $2, $3, $4, $5::public."ReportReason", $6)
           returning id`,
          [identity.profileId, target.id, kind, contentId, reason, details],
        );
        return { data: { id: rows[0].id, received: true } };
      } catch (error) {
        // Two reports racing past the read above meet the unique index.
        if ((error as { code?: string }).code === "23505")
          throw alreadyReported();
        throw error;
      }
    });
  },
});
