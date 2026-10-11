import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Answering follow requests, one at a time or all at once.
 *
 * The follow limit (30 in five minutes) is a trigger on `follows`, and it
 * charged every new row to the session that wrote it. Approvals write the
 * requester's follow under the approver's session, so a private account with
 * 31 people waiting could not open up, and approving the 31st request in five
 * minutes failed with 53400. The requester pays when the request is filed;
 * the approver pays nothing. The numbers are the real ones, so the tests use
 * 31.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

/** `count` accounts that have each asked to follow `owner`. */
async function waiting(tx: Tx, owner: string, count: number, label: string) {
  await asSuperuser(tx);
  const ids: string[] = [];
  for (let index = 0; index < count; index++)
    ids.push(await makeProfile(tx, { username: `${label}${index}` }));
  for (const id of ids) {
    await tx.become("authenticated", id);
    const [row] = await tx.query<{ request_follow: string }>(
      `select public.request_follow($1)`,
      [owner],
    );
    assert.equal(row.request_follow, "requested");
  }
  await asSuperuser(tx);
  return ids;
}

async function followersOf(tx: Tx, owner: string) {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from public.follows where following_id = $1`,
    [owner],
  );
  return row.n;
}

async function requestsTo(tx: Tx, owner: string) {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from public.follow_requests where target_id = $1`,
    [owner],
  );
  return row.n;
}

async function followBudgetSpent(tx: Tx, profile: string) {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from private.rate_events
      where profile_id = $1 and action = 'follow'`,
    [profile],
  );
  return row.n;
}

test(
  "opening a private account with 31 waiting requests is not charged to its owner",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, {
        username: "opensup",
        is_private: "true",
      });
      await waiting(tx, owner, 31, "opensupfan");

      await tx.become("authenticated", owner);
      assert.equal(
        await tx.attempt(`select public.set_profile_privacy(private => false)`),
        null,
        "opening the account was refused",
      );

      await asSuperuser(tx);
      assert.equal(await followersOf(tx, owner), 31);
      assert.equal(await requestsTo(tx, owner), 0);
      assert.equal(await followBudgetSpent(tx, owner), 0);
    });
  },
);

test(
  "approving 31 requests one by one is not charged to the approver",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, {
        username: "approver",
        is_private: "true",
      });
      const someone = await makeProfile(tx, { username: "approverfriend" });
      const fans = await waiting(tx, owner, 31, "approverfan");

      await tx.become("authenticated", owner);
      for (const fan of fans) {
        const [row] = await tx.query<{ review_follow_request: boolean }>(
          `select public.review_follow_request(requester => $1, approve => true)`,
          [fan],
        );
        assert.equal(row.review_follow_request, true);
      }
      // The owner's own budget is untouched, so following somebody still works.
      assert.equal(
        await tx.attempt(`select public.request_follow($1)`, [someone]),
        null,
        "approving spent the approver's follow budget",
      );

      await asSuperuser(tx);
      assert.equal(await followersOf(tx, owner), 31);
      assert.equal(await followBudgetSpent(tx, owner), 1);
    });
  },
);

test(
  "an ordinary 31st follow or request is still refused",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const actor = await makeProfile(tx, { username: "followflood" });
      const targets: string[] = [];
      for (let index = 0; index < 31; index++)
        targets.push(
          await makeProfile(tx, { username: `followfloodtarget${index}` }),
        );
      const locked = await makeProfile(tx, {
        username: "followfloodlocked",
        is_private: "true",
      });

      await tx.become("authenticated", actor);
      for (const target of targets.slice(0, 30))
        assert.equal(
          await tx.attempt(`select public.request_follow($1)`, [target]),
          null,
        );
      assert.equal(
        await tx.attempt(`select public.request_follow($1)`, [targets[30]]),
        "53400",
        "the 31st follow went through",
      );
      // Filing a request spends the same budget.
      assert.equal(
        await tx.attempt(`select public.request_follow($1)`, [locked]),
        "53400",
        "a request went through on a spent budget",
      );
      await asSuperuser(tx);
    });
  },
);

test(
  "answering every request at once does what answering each would",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, {
        username: "bulkowner",
        is_private: "true",
      });
      const other = await makeProfile(tx, {
        username: "bulkother",
        is_private: "true",
      });
      const fans = await waiting(tx, owner, 3, "bulkfan");
      const [elsewhere] = await waiting(tx, other, 1, "bulkelsewhere");

      await tx.become("authenticated", owner);
      const [answered] = await tx.query<{ n: number }>(
        `select public.review_all_follow_requests(approve => true) as n`,
      );
      assert.equal(answered.n, 3);
      const [again] = await tx.query<{ n: number }>(
        `select public.review_all_follow_requests(true) as n`,
      );
      assert.equal(again.n, 0, "a second call found requests to answer");

      await asSuperuser(tx);
      const followers = await tx.query<{ follower_id: string }>(
        `select follower_id from public.follows where following_id = $1`,
        [owner],
      );
      assert.deepEqual(
        new Set(followers.map((row) => row.follower_id)),
        new Set(fans),
      );
      assert.equal(await requestsTo(tx, owner), 0);
      // Somebody else's requests are not the caller's to answer.
      const [kept] = await tx.query<{ requester_id: string }>(
        `select requester_id from public.follow_requests where target_id = $1`,
        [other],
      );
      assert.equal(kept.requester_id, elsewhere);
      // The same notification an approval one at a time sends.
      const [notified] = await tx.query<{ n: number }>(
        `select count(*)::int as n from public.notifications
          where recipient_id = $1 and kind = 'follow' and actor_id = any($2::uuid[])`,
        [owner, fans],
      );
      assert.equal(notified.n, 3);
      assert.equal(await followBudgetSpent(tx, owner), 0);

      // Declining removes the requests and follows nobody.
      const declined = await waiting(tx, other, 2, "bulkdeclined");
      await tx.become("authenticated", other);
      const [refused] = await tx.query<{ n: number }>(
        `select public.review_all_follow_requests(false) as n`,
      );
      assert.equal(refused.n, 3);
      await asSuperuser(tx);
      assert.equal(await requestsTo(tx, other), 0);
      assert.equal(await followersOf(tx, other), 0);
      assert.equal(declined.length, 2);
    });
  },
);

test(
  "answering every request at once holds for 31 and refuses what the single answer refuses",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, {
        username: "bulkmany",
        is_private: "true",
      });
      await waiting(tx, owner, 31, "bulkmanyfan");
      await tx.become("authenticated", owner);
      const [answered] = await tx.query<{ n: number }>(
        `select public.review_all_follow_requests(true) as n`,
      );
      assert.equal(answered.n, 31);

      // A null answer would empty the list without saying which way.
      assert.equal(
        await tx.attempt(`select public.review_all_follow_requests(null)`),
        "22023",
      );
      await tx.become("anon");
      assert.equal(
        await tx.attempt(`select public.review_all_follow_requests(true)`),
        "42501",
      );

      // An approval writes follows, so an account with a second factor has to
      // have completed it, as with the single answer.
      const guarded = await makeProfileAs(tx, "bulkguarded");
      const [fan] = await waiting(tx, guarded, 1, "bulkguardedfan");
      await tx.query(
        `update uloggd_auth."user" set two_factor_enabled = true where id = $1`,
        [guarded],
      );
      await tx.become("authenticated", guarded);
      assert.equal(
        await tx.attempt(`select public.review_all_follow_requests(true)`),
        "42501",
        "an approval went through without the second factor",
      );
      assert.equal(
        await tx.attempt(`select public.review_follow_request($1, true)`, [
          fan,
        ]),
        "42501",
      );

      // A suspended account cannot approve anybody.
      const suspended = await makeProfileAs(tx, "bulksuspended");
      await waiting(tx, suspended, 1, "bulksuspendedfan");
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, reason)
         values ($1, 'test suspension')`,
        [suspended],
      );
      await tx.become("authenticated", suspended);
      assert.equal(
        await tx.attempt(`select public.review_all_follow_requests(true)`),
        "42501",
      );
      await asSuperuser(tx);
      assert.equal(await requestsTo(tx, guarded), 1);
      assert.equal(await requestsTo(tx, suspended), 1);
    });
  },
);

/** A private account, created as the superuser whatever role is current. */
async function makeProfileAs(tx: Tx, username: string) {
  await asSuperuser(tx);
  return makeProfile(tx, { username, is_private: "true" });
}
