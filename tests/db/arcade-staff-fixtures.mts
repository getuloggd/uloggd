import type { Tx } from "./harness.mts";
import {
  act,
  arcadeApp,
  asSuperuser,
  checkResult,
  draftRelease,
  launch,
  listingFields,
  person,
  submitted,
} from "./arcade-fixtures.mts";

/**
 * The staff side of the Arcade database tests
 * (db/migrations/0128_arcade_moderation.sql): staff accounts, claims,
 * approval checks and persona play. Everything is made inside the test's
 * rolled-back transaction, as in arcade-fixtures.mts.
 */

export const CHECKLIST = {
  plays_as_described: true,
  no_credential_forms: true,
  no_clickfix: true,
  no_monetization_or_tracking: true,
  no_user_communication: true,
  justified_permissions: true,
  privacy_and_controller_work: true,
  no_deception_or_unlicensed_ip: true,
};

/** A passkey session, which claims and approvals need (arcade.md 10.2). */
export const PASSKEY = { passkey: true };

/**
 * A staff account of `role`, 30 years old, and a named reviewer unless
 * told otherwise. The caller is left as the superuser.
 */
export async function staffMember(
  tx: Tx,
  {
    role = "MODERATOR" as "USER" | "MODERATOR" | "ADMIN",
    reviewer = true,
  } = {},
) {
  const id = await person(tx, 30);
  await tx.query("update public.profiles set role = $2 where id = $1", [
    id,
    role,
  ]);
  if (reviewer)
    await tx.query(
      "insert into private.arcade_reviewers (profile_id) values ($1)",
      [id],
    );
  return id;
}

/**
 * A game with a saved store page and a release waiting for review: what a
 * reviewer claims. The caller is left as the superuser.
 */
export async function pendingRelease(tx: Tx) {
  const { owner, app, slug } = await arcadeApp(tx);
  await act(tx, "authenticated", owner);
  await tx.query("select id from public.save_arcade_listing($1, $2::jsonb)", [
    app,
    JSON.stringify(listingFields()),
  ]);
  const release = await draftRelease(tx, owner, app);
  await submitted(tx, owner, app, release);
  await asSuperuser(tx);
  return { owner, app, slug, release };
}

export type Claim = {
  claimed_until: string;
  persona: { subject: string; nickname: string } | null;
  played_seconds: number;
};

/** Claims an item as `reviewer` on a passkey session. */
export async function claim(
  tx: Tx,
  reviewer: string,
  kind: "release" | "listing" | "rereview",
  target: string,
) {
  await act(tx, "authenticated", reviewer, PASSKEY);
  const [row] = await tx.query<{ claim: Claim }>(
    "select public.claim_arcade_review($1, $2) as claim",
    [kind, target],
  );
  return row.claim;
}

/**
 * Plays the release as the reviewer's persona and credits `seconds` of
 * active play to that play, as the heartbeats would have: started that long
 * ago and seen now, since played seconds never count more than the wall
 * clock the plays span. Answers the launch record.
 */
export async function personaPlay(
  tx: Tx,
  reviewer: string,
  release: string,
  seconds: number,
) {
  const record = await launch(tx, reviewer, "review", release, PASSKEY);
  await asSuperuser(tx);
  await tx.query(
    `update public.arcade_plays
        set active_seconds = $2, started_at = now() - make_interval(secs => $2::int), last_seen_at = now()
      where id = $1`,
    [record.instance_id, seconds],
  );
  await act(tx, "authenticated", reviewer, PASSKEY);
  return record;
}

/**
 * An `approval` (or `staff`) check of the release begun by `staff` and
 * completed by the backend with `result`. Answers its id. The caller is
 * left as `staff`, on a passkey session.
 */
export async function staffCheck(
  tx: Tx,
  staff: string,
  app: string,
  release: string,
  kind: "approval" | "staff" = "approval",
  result = checkResult(),
) {
  await act(tx, "authenticated", staff, PASSKEY);
  const [begun] = await tx.query<{ check_id: string; check_token: string }>(
    "select * from public.begin_arcade_staff_check($1, $2, $3)",
    [app, release, kind],
  );
  await act(tx, "backend");
  await tx.query(
    "select private.complete_arcade_url_check($1, $2, $3::jsonb)",
    [begun.check_id, begun.check_token, JSON.stringify(result)],
  );
  await act(tx, "authenticated", staff, PASSKEY);
  return begun.check_id;
}

/** decide_arcade_release as SQL with its seven arguments, for refusal(). */
export const DECIDE_RELEASE =
  "select public.decide_arcade_release($1, $2, $3::text[], $4, $5, $6::jsonb, $7)";

/** The notifications an account received about a game, newest first. */
export async function notices(tx: Tx, recipient: string, app: string) {
  await asSuperuser(tx);
  return tx.query<{
    kind: string;
    actor_id: string | null;
    target_title: string | null;
  }>(
    `select kind, actor_id, target_title from public.notifications
      where recipient_id = $1 and target_id = $2 order by created_at desc, kind`,
    [recipient, app],
  );
}

/** The audit lines about a game, oldest first. */
export async function auditLines(tx: Tx, app: string) {
  await asSuperuser(tx);
  return tx.query<{
    action: string;
    moderator_id: string | null;
    target_profile_id: string | null;
    reason: string | null;
    metadata: Record<string, unknown>;
  }>(
    `select action, moderator_id, target_profile_id, reason, metadata
       from public.moderation_actions
      where metadata ->> 'content_id' = $1::text
      order by created_at, action`,
    [app],
  );
}

/** The game's timeline kinds, oldest first. */
export async function timeline(tx: Tx, app: string) {
  await asSuperuser(tx);
  return tx.query<{ kind: string; actor_id: string | null }>(
    "select kind, actor_id from public.arcade_app_events where app_id = $1 order by at, id",
    [app],
  );
}

/**
 * Moves every check of the release `minutes` into the past. Each check in
 * one test transaction completes at the same `now()`, so the next one is
 * only the newest once the earlier ones are older.
 */
export async function ageChecks(tx: Tx, release: string, minutes = 5) {
  await asSuperuser(tx);
  await tx.query(
    `update public.arcade_url_checks
        set created_at = created_at - make_interval(mins => $2::int),
            completed_at = completed_at - make_interval(mins => $2::int)
      where release_id = $1`,
    [release, minutes],
  );
}

/**
 * Records `reviewer` as the approver of `release` (0129's different-reviewer
 * rule reads the latest approving review row), `daysAgo` days ago, as the
 * superuser; with `check`, that check becomes the release's approved check,
 * as decide_arcade_release would have recorded it. The caller is left as
 * the superuser.
 */
export async function approvedBy(
  tx: Tx,
  reviewer: string,
  release: string,
  { check = null as string | null, daysAgo = 0 } = {},
) {
  await asSuperuser(tx);
  await tx.query(
    `insert into public.arcade_reviews (kind, app_id, release_id, reviewer_id, decision, checklist,
                                        check_id, claimed_at, claimed_until, decided_at)
     select 'release', r.app_id, r.id, $2, 'approved', '{}'::jsonb, $3,
            now() - make_interval(days => $4::int) - interval '1 hour',
            now() - make_interval(days => $4::int) + interval '1 hour',
            now() - make_interval(days => $4::int)
       from public.arcade_releases r where r.id = $1`,
    [release, reviewer, check, daysAgo],
  );
  if (check)
    await tx.query(
      "update public.arcade_releases set approved_check_id = $2 where id = $1",
      [release, check],
    );
}

/**
 * Runs the weekly re-review draw as the Arcade worker does (uloggd_backend),
 * after deleting this week's ledger row inside the test's transaction: a
 * browser run's worker may already have committed this week's row, and the
 * rollback puts it back. Answers what the sampler answered. The caller is
 * left as the superuser.
 */
export async function sampleThisWeek(tx: Tx) {
  await asSuperuser(tx);
  await tx.query(
    "delete from private.arcade_rereview_weeks where week_start = date_trunc('week', now() at time zone 'UTC')::date",
  );
  await act(tx, "backend");
  const [row] = await tx.query<{ answer: Record<string, unknown> | null }>(
    "select private.sample_arcade_rereviews() as answer",
  );
  await asSuperuser(tx);
  return row.answer;
}

/**
 * Leaves `apps` the only games the re-reviews cover: every other listed
 * game becomes a draft inside the test's transaction (a browser run may
 * have committed some), so the draw, the counts and the coverage are about
 * the test's own games. The caller is left as the superuser.
 */
export async function onlyTheseGames(tx: Tx, apps: string[]) {
  await asSuperuser(tx);
  await tx.query(
    "update public.arcade_apps set status = 'draft' where status = 'listed' and not (id = any($1::uuid[]))",
    [apps],
  );
}

/**
 * Leaves `reviewers` the only named reviewers inside the test's
 * transaction, so whether "another reviewer exists" is about the test's own
 * accounts. The caller is left as the superuser.
 */
export async function onlyTheseReviewers(tx: Tx, reviewers: string[]) {
  await asSuperuser(tx);
  await tx.query(
    "delete from private.arcade_reviewers where not (profile_id = any($1::uuid[]))",
    [reviewers],
  );
}
