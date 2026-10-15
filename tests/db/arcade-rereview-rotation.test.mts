import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, withRollback, type Tx } from "./harness.mts";
import {
  act,
  approve,
  asSuperuser,
  check,
  checkResult,
  draftRelease,
  freshSlug,
  liveGame,
  makeLive,
  refusal,
  submitted,
} from "./arcade-fixtures.mts";
import {
  CHECKLIST,
  PASSKEY,
  ageChecks,
  approvedBy,
  auditLines,
  claim,
  onlyTheseReviewers,
  personaPlay,
  staffCheck,
  staffMember,
} from "./arcade-staff-fixtures.mts";

/**
 * The different-reviewer rule (db/migrations/0129_arcade_phase_1_5.sql):
 * whoever approved a game's live release does not claim its re-review while
 * another named reviewer could; on a team of one they may, and the decision
 * records it. As the approver, a colleague, staff who do not count, and the
 * developer.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const CLAIM = "select public.claim_arcade_review('rereview', $1) as claim";
const DECIDE_REREVIEW =
  "select public.decide_arcade_rereview($1, $2, $3::text[], $4, $5, $6::jsonb)";

type RereviewItem = {
  approved_by_me: boolean;
  claim_rule: string | null;
  claim: { mine: boolean; same_reviewer: boolean } | null;
};

/** A listed game on a host of its own; the caller is left as the superuser. */
async function game(tx: Tx) {
  return liveGame(tx, { url: `https://${freshSlug("rot")}.example.com/play/` });
}

async function item(tx: Tx, viewer: string, app: string) {
  await act(tx, "authenticated", viewer, PASSKEY);
  const [row] = await tx.query<{ item: RereviewItem }>(
    "select public.arcade_review_item('rereview', $1) as item",
    [app],
  );
  return row.item;
}

async function tryClaim(
  tx: Tx,
  reviewer: string,
  app: string,
  identity = PASSKEY,
) {
  await act(tx, "authenticated", reviewer, identity);
  return refusal(tx, CLAIM, [app]);
}

/**
 * Passes the re-review the reviewer holds, as 0128 asks: three minutes of
 * persona play and a staff check they ran since the claim, the newest.
 */
async function pass(tx: Tx, reviewer: string, app: string, release: string) {
  await personaPlay(tx, reviewer, release, 200);
  await ageChecks(tx, release);
  await staffCheck(tx, reviewer, app, release, "staff");
  await act(tx, "authenticated", reviewer, PASSKEY);
  await tx.query(DECIDE_REREVIEW, [
    app,
    "passed",
    [],
    null,
    null,
    JSON.stringify(CHECKLIST),
  ]);
}

/** The newest staff-only timeline line of a kind, with its metadata. */
async function lastEvent(tx: Tx, app: string, kind: string) {
  await asSuperuser(tx);
  const [row] = await tx.query<{ metadata: Record<string, unknown> }>(
    "select metadata from public.arcade_app_events where app_id = $1 and kind = $2 order by at desc, id desc limit 1",
    [app, kind],
  );
  return row.metadata;
}

test(
  "the approver is refused the re-review while another named moderator could take it",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const approver = await staffMember(tx);
      const colleague = await staffMember(tx);
      const scheduler = await staffMember(tx, { reviewer: false });

      // Unscheduled, scheduled by hand, and asked for by a provider change.
      const plain = await game(tx);
      const handed = await game(tx);
      const moved = await game(tx);
      for (const one of [plain, handed, moved])
        await approvedBy(tx, approver, one.release);
      await act(tx, "authenticated", scheduler);
      await tx.query(
        "select public.moderate_arcade_app($1, 'schedule_rereview', 'routine', null, null)",
        [handed.app],
      );
      await check(
        tx,
        moved.owner,
        moved.app,
        moved.release,
        "manual",
        checkResult({ provider: "elsewhere.net", spki: "spki-two" }),
      );
      await onlyTheseReviewers(tx, [approver, colleague]);

      for (const one of [plain, handed, moved]) {
        const seen = await item(tx, approver, one.app);
        assert.deepEqual(
          [seen.approved_by_me, seen.claim_rule],
          [true, "same_reviewer"],
        );
        assert.equal(
          await tryClaim(tx, approver, one.app),
          "42501 same_reviewer",
          one.app,
        );
        const other = await item(tx, colleague, one.app);
        assert.deepEqual(
          [other.approved_by_me, other.claim_rule],
          [false, null],
        );
        assert.equal(await tryClaim(tx, colleague, one.app), null);
        const held = await item(tx, colleague, one.app);
        assert.deepEqual(
          [held.claim?.mine, held.claim?.same_reviewer],
          [true, false],
        );
      }

      // The queue tells the approver which ones are theirs.
      await act(tx, "authenticated", approver, PASSKEY);
      const [{ page }] = await tx.query<{
        page: { data: { app_id: string; approved_by_me: boolean }[] };
      }>("select public.arcade_review_queue('rereview', null, 100) as page");
      const mine = page.data.filter((row) =>
        [handed.app, moved.app].includes(row.app_id),
      );
      assert.equal(mine.length, 2);
      assert.ok(mine.every((row) => row.approved_by_me));
    });
  },
);

test(
  "staff not named, a demoted or banned reviewer and the developer are not another reviewer",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const approver = await staffMember(tx);
      const unnamed = await staffMember(tx, { reviewer: false });
      const demoted = await staffMember(tx);
      const banned = await staffMember(tx);
      const subject = await game(tx);
      await approvedBy(tx, approver, subject.release);
      await asSuperuser(tx);
      await tx.query("update public.profiles set role = 'USER' where id = $1", [
        demoted,
      ]);
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test ban')",
        [banned],
      );
      // The developer is staff and named too, but never reviews their own.
      await tx.query(
        "update public.profiles set role = 'MODERATOR' where id = $1",
        [subject.owner],
      );
      await tx.query(
        "insert into private.arcade_reviewers (profile_id) values ($1)",
        [subject.owner],
      );
      await onlyTheseReviewers(tx, [approver, demoted, banned, subject.owner]);

      const seen = await item(tx, approver, subject.app);
      assert.equal(
        seen.claim_rule,
        "same_reviewer_exception",
        `${unnamed} does not count`,
      );
      assert.equal(
        await tryClaim(tx, approver, subject.app),
        null,
        "alone, the approver may",
      );
      const held = await item(tx, approver, subject.app);
      assert.deepEqual(
        [held.claim?.mine, held.claim?.same_reviewer],
        [true, true],
      );

      // The pass records that the approver re-reviewed it themselves.
      await pass(tx, approver, subject.app, subject.release);
      assert.equal(
        (await lastEvent(tx, subject.app, "rereview_passed")).same_reviewer,
        true,
      );
      const audit = (await auditLines(tx, subject.app)).filter(
        (line) => line.action === "ARCADE_REREVIEW_PASSED",
      );
      assert.equal(audit.length, 1);
      assert.equal(audit[0].metadata.same_reviewer, true);

      // Somebody else's pass records false.
      const colleague = await staffMember(tx);
      const second = await game(tx);
      await approvedBy(tx, approver, second.release);
      await claim(tx, colleague, "rereview", second.app);
      await pass(tx, colleague, second.app, second.release);
      assert.equal(
        (await lastEvent(tx, second.app, "rereview_passed")).same_reviewer,
        false,
      );
      const theirs = (await auditLines(tx, second.app)).find(
        (line) => line.action === "ARCADE_REREVIEW_PASSED",
      );
      assert.equal(theirs?.metadata.same_reviewer, false);
    });
  },
);

test(
  "a claim already held survives a colleague's arrival: extended and decided",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const approver = await staffMember(tx);
      const subject = await game(tx);
      await approvedBy(tx, approver, subject.release);
      await onlyTheseReviewers(tx, [approver]);
      assert.equal(await tryClaim(tx, approver, subject.app), null);

      const colleague = await staffMember(tx);
      await onlyTheseReviewers(tx, [approver, colleague]);
      assert.equal(await tryClaim(tx, approver, subject.app), null, "extended");
      assert.equal(
        await tryClaim(tx, colleague, subject.app),
        "55006 review_claimed",
        "the colleague waits for the held claim",
      );
      // A re-review that suspends needs no passkey and records it too.
      await act(tx, "authenticated", approver);
      await tx.query(DECIDE_REREVIEW, [
        subject.app,
        "suspended",
        ["other"],
        "Fora do ar.",
        null,
        null,
      ]);
      assert.equal(
        (await lastEvent(tx, subject.app, "suspended")).same_reviewer,
        true,
      );
      const audit = (await auditLines(tx, subject.app)).find(
        (line) => line.action === "ARCADE_APP_SUSPENDED",
      );
      assert.equal(audit?.metadata.same_reviewer, true);
    });
  },
);

test("the rule follows the live release", skip, async () => {
  await withRollback(async (tx) => {
    const first = await staffMember(tx);
    const second = await staffMember(tx);
    const subject = await game(tx);
    await approvedBy(tx, first, subject.release, { daysAgo: 2 });
    // A second release, approved by the other reviewer, goes live.
    const next = await draftRelease(tx, subject.owner, subject.app, {
      entry_url: `https://${freshSlug("rot")}.example.com/v2/`,
    });
    await submitted(tx, subject.owner, subject.app, next);
    await approve(tx, next);
    await approvedBy(tx, second, next);
    await makeLive(tx, subject.owner, subject.app, next);
    await onlyTheseReviewers(tx, [first, second]);

    assert.equal(
      await tryClaim(tx, second, subject.app),
      "42501 same_reviewer",
    );
    assert.equal(await tryClaim(tx, first, subject.app), null);
  });
});

test(
  "a live release without an approving review row restricts nobody",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const one = await staffMember(tx);
      const other = await staffMember(tx);
      const subject = await game(tx);
      await onlyTheseReviewers(tx, [one, other]);
      const seen = await item(tx, one, subject.app);
      assert.deepEqual([seen.approved_by_me, seen.claim_rule], [false, null]);
      assert.equal(await tryClaim(tx, one, subject.app), null);
    });
  },
);

test(
  "own_app and passkey_required come before same_reviewer",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const approver = await staffMember(tx);
      const colleague = await staffMember(tx);
      const subject = await game(tx);
      await approvedBy(tx, approver, subject.release);
      // The developer, staff and named, approved their own release somehow:
      // still their own game first.
      await asSuperuser(tx);
      await tx.query(
        "update public.profiles set role = 'MODERATOR' where id = $1",
        [subject.owner],
      );
      await tx.query(
        "insert into private.arcade_reviewers (profile_id) values ($1)",
        [subject.owner],
      );
      const own = await game(tx);
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_apps set profile_id = $2 where id = $1",
        [own.app, subject.owner],
      );
      await approvedBy(tx, subject.owner, own.release);
      await onlyTheseReviewers(tx, [approver, colleague, subject.owner]);

      assert.equal(await tryClaim(tx, subject.owner, own.app), "42501 own_app");
      assert.equal(
        await tryClaim(tx, approver, subject.app, { passkey: false }),
        "42501 passkey_required",
      );
      assert.equal(
        await tryClaim(tx, approver, subject.app),
        "42501 same_reviewer",
      );
    });
  },
);
