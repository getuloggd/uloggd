import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { DATABASE_URL, hasDatabase } from "./harness.mts";

/**
 * Deletions that meet each other halfway.
 *
 * Deleting an account runs the profile's foreign key cascades first, one
 * referencing table at a time in trigger name order, and only then the
 * triggers those cascades queued, such as the cleanup of a deleted review.
 * Since 0116 that cleanup deletes the likes on the review, which belong to
 * other people. So the author's deletion took the like's notification (its
 * cascade on `notifications.recipient_id`) and reached the like itself only
 * afterwards, while the liker's deletion took the like first (its
 * `content_likes` cascade) and the notification afterwards
 * (`notifications.actor_id`). Deleting both accounts at once deadlocked in
 * about two runs of three of the api-v1 teardown. A review or a comment
 * deleted on its own met the liker's deletion the same way, because the
 * cleanups deleted notifications before likes.
 *
 * Since 0118 account deletions wait for each other; before its cascades a
 * deleted account's comments go (its own, those on its wall, those under its
 * posts), then its likes and the likes on its posts; and the cleanups delete
 * comments, then likes, then notifications, in that same order. The removals
 * that delete a comment's likes themselves (a moderator's, a profile
 * comment's delete) take them before the update that empties the comment,
 * whose trigger clears its notifications: they used to set `deleted_at`
 * first, and so held a like's notification while waiting for the like the
 * liker's deletion had taken. A moderator's removal of a comment or a
 * screenshot takes its author's profile row before the content, the order the
 * author's own deletion takes them in.
 *
 * These tests commit, because a deadlock needs two real transactions; every
 * account they make is deleted in a `finally`. The interleaving is forced
 * rather than raced: a third connection holds a row one side reaches in the
 * middle of its work (for an account deletion, a row of a table whose cascade
 * falls where it must, which `gateFallsBetween` checks; for a removal, the
 * notification of a second like, or somebody else's like on what it removes),
 * so the other side runs into the middle of it every time.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

type Outcome = { ok: true } | { ok: false; code?: string; message: string };

function settle(work: Promise<unknown>): Promise<Outcome> {
  return work.then(
    () => ({ ok: true }) as const,
    (error: { code?: string; message: string }) => ({
      ok: false,
      code: error.code,
      message: error.message,
    }),
  );
}

/** A connection inside an open transaction, signed in when `profile` is set. */
async function connect(profile?: string) {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  const {
    rows: [{ pid }],
  } = await client.query<{ pid: number }>("select pg_backend_pid() as pid");
  await client.query(
    "begin; set local statement_timeout = '30s'; set local lock_timeout = '20s'",
  );
  if (profile) {
    await client.query("set local role uloggd_authenticated");
    await client.query(
      `select set_config('uloggd.profile_id', $1, true),
              set_config('uloggd.mfa_verified', 'false', true)`,
      [profile],
    );
  }
  return { client, pid };
}

/** Waits until `pid` is waiting on a lock that `holder` holds. */
async function blockedBy(watch: Client, pid: number, holder: number) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const {
      rows: [row],
    } = await watch.query<{ blocked: boolean }>(
      "select $2::int = any(pg_blocking_pids($1)) as blocked",
      [pid, holder],
    );
    if (row.blocked) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`backend ${pid} never waited on ${holder}`);
}

/**
 * The tables of the rows `pid` holds a tuple lock on. A backend waiting for a
 * row that another transaction has locked or deleted holds that row's tuple
 * lock for as long as it waits, and no other, so this names the row it is
 * stopped at.
 */
async function waitingAt(watch: Client, pid: number) {
  const { rows } = await watch.query<{ relname: string }>(
    `select c.relname
       from pg_locks l
       join pg_class c on c.oid = l.relation
      where l.pid = $1 and l.locktype = 'tuple' and l.granted`,
    [pid],
  );
  return rows.map((row) => row.relname);
}

/**
 * A table whose rows an account deletion reaches through its own cascade,
 * between two others: a row of it held by a third connection stops the
 * deletion right there. The ignored games cascade falls after the likes one
 * and before the notifications ones; the push subscriptions one after the
 * notifications and before the reviews, whose cleanup deletes the likes on
 * them.
 */
type Gate = { table: string; between: [string, string] };
const afterLikes: Gate = {
  table: "ignored_games",
  between: ["content_likes_profile_id_fkey", "notifications_actor_id_fkey"],
};
const afterNotifications: Gate = {
  table: "push_subscriptions",
  between: ["notifications_recipient_id_fkey", "reviews_profile_id_fkey"],
};

/**
 * A gate splits the deletion where it must only if its cascade fires between
 * the two it names. Triggers fire in name order and these are named by their
 * oid, so a database built another way could order them differently, and the
 * tests below would stop meeting halfway without saying so.
 */
async function gateFallsBetween(setup: Client, gate: Gate) {
  const order = [
    gate.between[0],
    `${gate.table}_profile_id_fkey`,
    gate.between[1],
  ];
  const { rows } = await setup.query<{ conname: string }>(
    `select c.conname
       from pg_trigger t
       join pg_constraint c on c.oid = t.tgconstraint
      where t.tgrelid = 'public.profiles'::regclass
        and t.tgtype & 8 = 8
        and c.conname = any($1::text[])
      order by t.tgname collate "C"`,
    [order],
  );
  assert.deepEqual(
    rows.map((row) => row.conname),
    order,
    `the ${gate.table} cascade no longer falls between ${gate.between.join(" and ")}`,
  );
}

/** The gate row on `profile`'s side, committed. */
async function gateRow(setup: Client, gate: Gate, profile: string) {
  if (gate.table === "ignored_games") {
    await setup.query(
      `insert into public.ignored_games (profile_id, igdb_id, game_slug)
       values ($1, 6902, 'concurrent-gate')`,
      [profile],
    );
  } else {
    await setup.query(
      `insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth)
       values ($1::uuid, 'https://push.invalid/' || $1::text, 'concurrent', 'gate')`,
      [profile],
    );
  }
}

/** Throwaway accounts, committed; the auth trigger makes their profiles. */
async function accounts(setup: Client, ids: string[]) {
  for (const id of ids) {
    await setup.query(
      `insert into uloggd_auth."user" (id, name, email, email_verified)
       values ($1, '', $2, true)`,
      [id, `concurrent-${id}@uloggd.invalid`],
    );
  }
}

/**
 * Deletes the accounts a test made, after the audit lines their moderators
 * wrote: those outlive the moderator (`ON DELETE SET NULL`), and nothing else
 * would ever clear them from the test database.
 */
async function forget(setup: Client, ids: string[]) {
  await setup.query(
    "delete from public.moderation_actions where moderator_id = any($1::uuid[])",
    [ids],
  );
  await setup.query(
    `delete from uloggd_auth."user" where id = any($1::uuid[])`,
    [ids],
  );
}

async function reviewBy(setup: Client, author: string) {
  const {
    rows: [review],
  } = await setup.query<{ id: string }>(
    `insert into public.reviews (profile_id, igdb_id, game_slug, content)
     values ($1, 6901, 'concurrent-game', 'Worth liking.') returning id`,
    [author],
  );
  return review.id;
}

/** A like through `toggle_content_like`, as the liker, committed. */
async function likeAs(setup: Client, liker: string, type: string, id: string) {
  await setup.query("begin");
  await setup.query("set local role uloggd_authenticated");
  await setup.query(
    `select set_config('uloggd.profile_id', $1, true),
            set_config('uloggd.mfa_verified', 'false', true)`,
    [liker],
  );
  await setup.query(`select public.toggle_content_like($1, $2)`, [type, id]);
  await setup.query("commit");
}

/**
 * An author with a review and a comment of their own under it, and somebody
 * who liked one of the two, committed, plus the gate row on the liker's side.
 */
async function authorAndLiker(
  setup: Client,
  author: string,
  liker: string,
  likes: "review" | "comment",
) {
  await accounts(setup, [author, liker]);
  const review = await reviewBy(setup, author);
  const {
    rows: [comment],
  } = await setup.query<{ id: string }>(
    `insert into public.content_comments (content_type, content_id, author_id, body)
     values ('review', $1, $2, 'And a note on it.') returning id`,
    [review, author],
  );
  const liked = likes === "review" ? review : comment.id;
  await likeAs(
    setup,
    liker,
    likes === "review" ? "review" : "content_comment",
    liked,
  );
  await gateRow(setup, afterLikes, liker);
  assert.deepEqual(
    await leftovers(setup, liked, [author, liker]),
    { accounts: 2, likes: 1, notices: 1 },
    "the like was not seeded",
  );
  return { review, comment: comment.id, liked };
}

/** What is left of two accounts, and of the likes and notices on `liked`. */
async function leftovers(setup: Client, liked: string, people: string[]) {
  const {
    rows: [row],
  } = await setup.query<{ accounts: number; likes: number; notices: number }>(
    `select (select count(*)::int from uloggd_auth."user" where id = any($2::uuid[])) as accounts,
            (select count(*)::int from public.content_likes where content_id = $1) as likes,
            (select count(*)::int from public.notifications where target_id = $1) as notices`,
    [liked, people],
  );
  return row;
}

/**
 * Starts the liker's account deletion and holds it at the gate (by default
 * after its likes and before its notification cascades); starts `other` on a
 * second connection and waits until it is waiting on the liker (at a row of
 * the table `waitsAt` names, when it names one); then opens the gate. Each
 * side commits when its statement went through and rolls back otherwise.
 */
async function meetHalfway(
  setup: Client,
  liker: string,
  other: { as?: string; sql: string; values: unknown[]; waitsAt?: string },
  at: Gate = afterLikes,
) {
  await gateFallsBetween(setup, at);
  const sessions: Client[] = [];
  try {
    const gate = await connect();
    const likerSide = await connect();
    const otherSide = await connect(other.as);
    sessions.push(gate.client, likerSide.client, otherSide.client);

    await gate.client.query(
      `select 1 from public.${at.table} where profile_id = $1 for update`,
      [liker],
    );
    const likerGone = settle(
      likerSide.client.query(`delete from uloggd_auth."user" where id = $1`, [
        liker,
      ]),
    );
    await blockedBy(setup, likerSide.pid, gate.pid);

    const otherDone = settle(otherSide.client.query(other.sql, other.values));
    await blockedBy(setup, otherSide.pid, likerSide.pid);
    if (other.waitsAt) {
      assert.deepEqual(
        await waitingAt(setup, otherSide.pid),
        [other.waitsAt],
        `the other side is not waiting at a row of ${other.waitsAt}`,
      );
    }

    await gate.client.query("rollback");
    const likerOutcome = await likerGone;
    await likerSide.client.query(likerOutcome.ok ? "commit" : "rollback");
    const otherOutcome = await otherDone;
    await otherSide.client.query(otherOutcome.ok ? "commit" : "rollback");
    return [likerOutcome, otherOutcome];
  } finally {
    for (const client of sessions) {
      await client.query("rollback").catch(() => {});
      await client.end().catch(() => {});
    }
  }
}

async function scenario(
  likes: "review" | "comment",
  run: (
    setup: Client,
    people: { author: string; liker: string },
    seeded: Awaited<ReturnType<typeof authorAndLiker>>,
  ) => Promise<void>,
) {
  const setup = new Client({ connectionString: DATABASE_URL });
  await setup.connect();
  const people = { author: randomUUID(), liker: randomUUID() };
  try {
    const seeded = await authorAndLiker(
      setup,
      people.author,
      people.liker,
      likes,
    );
    await run(setup, people, seeded);
  } finally {
    await setup.query(
      `delete from uloggd_auth."user" where id = any($1::uuid[])`,
      [[people.author, people.liker]],
    );
    await setup.end();
  }
}

test(
  "two linked accounts deleted at the same moment both go",
  { skip },
  async () => {
    await scenario("review", async (setup, { author, liker }, seeded) => {
      // Each liked the other's review, so whichever deletion takes its own
      // likes first, it holds a notification the other one needs.
      const theirs = await reviewBy(setup, liker);
      await likeAs(setup, author, "review", theirs);

      const outcomes = await meetHalfway(setup, liker, {
        sql: `delete from uloggd_auth."user" where id = $1`,
        values: [author],
      });
      assert.deepEqual(
        outcomes,
        [{ ok: true }, { ok: true }],
        "one of two account deletions was refused",
      );
      for (const liked of [seeded.liked, theirs]) {
        assert.deepEqual(await leftovers(setup, liked, [author, liker]), {
          accounts: 0,
          likes: 0,
          notices: 0,
        });
      }
      const {
        rows: [left],
      } = await setup.query<{ reviews: number }>(
        "select count(*)::int as reviews from public.reviews where id = any($1::uuid[])",
        [[seeded.review, theirs]],
      );
      assert.equal(left.reviews, 0);
    });
  },
);

test(
  "a review deleted while somebody who liked it deletes their account",
  { skip },
  async () => {
    await scenario("review", async (setup, { author, liker }, seeded) => {
      // The author deletes the review; its cleanup reaches the like the
      // liker's deletion already holds.
      const outcomes = await meetHalfway(setup, liker, {
        as: author,
        sql: "select public.delete_review($1)",
        values: [seeded.review],
      });
      assert.deepEqual(
        outcomes,
        [{ ok: true }, { ok: true }],
        "the review's cleanup and the account deletion deadlocked",
      );
      // The author's account stays; the review, the like and its notice go.
      assert.deepEqual(await leftovers(setup, seeded.liked, [author, liker]), {
        accounts: 1,
        likes: 0,
        notices: 0,
      });
    });
  },
);

test(
  "a comment deleted while somebody who liked it deletes their account",
  { skip },
  async () => {
    await scenario("comment", async (setup, { author, liker }, seeded) => {
      // The author clears their comments; the comment's own cleanup reaches
      // the like the liker's deletion already holds.
      const outcomes = await meetHalfway(setup, liker, {
        as: author,
        sql: "select public.erase_account_data('comments')",
        values: [],
      });
      assert.deepEqual(
        outcomes,
        [{ ok: true }, { ok: true }],
        "the comment's cleanup and the account deletion deadlocked",
      );
      assert.deepEqual(await leftovers(setup, seeded.liked, [author, liker]), {
        accounts: 1,
        likes: 0,
        notices: 0,
      });
      const {
        rows: [left],
      } = await setup.query<{ comments: number }>(
        "select count(*)::int as comments from public.content_comments where id = $1",
        [seeded.comment],
      );
      assert.equal(left.comments, 0);
    });
  },
);

/**
 * A comment its author wrote on their own review or wall, liked by two
 * people, with a moderator standing by, all committed. `leaver` is the liker
 * whose like's notification comes first among the comment's notifications in
 * the table's physical order, which is the order a delete by `target_id`
 * reaches them; `held` is the other one.
 */
async function likedComment(
  setup: Client,
  people: { author: string; first: string; second: string; moderator: string },
  where: "post" | "wall",
) {
  await accounts(setup, Object.values(people));
  await setup.query(
    "update public.profiles set role = 'MODERATOR' where id = $1",
    [people.moderator],
  );
  let comment: string;
  if (where === "post") {
    const review = await reviewBy(setup, people.author);
    const {
      rows: [row],
    } = await setup.query<{ id: string }>(
      `insert into public.content_comments (content_type, content_id, author_id, body)
       values ('review', $1, $2, 'Liked twice.') returning id`,
      [review, people.author],
    );
    comment = row.id;
  } else {
    const {
      rows: [row],
    } = await setup.query<{ id: string }>(
      `insert into public.profile_comments (profile_id, author_id, body)
       values ($1, $1, 'Liked twice.') returning id`,
      [people.author],
    );
    comment = row.id;
  }
  const type = where === "post" ? "content_comment" : "profile_comment";
  await likeAs(setup, people.first, type, comment);
  await likeAs(setup, people.second, type, comment);
  const { rows } = await setup.query<{ actor_id: string }>(
    "select actor_id from public.notifications where target_id = $1 order by ctid",
    [comment],
  );
  assert.equal(rows.length, 2, "the likes were not seeded");
  return { comment, leaver: rows[0].actor_id, held: rows[1].actor_id };
}

/**
 * Starts `removal` while a third connection holds the row named by `gate`,
 * so the removal stops partway through, holding what it reached first; starts
 * `leaver`'s account deletion and waits until it is waiting on the removal;
 * then opens the gate. Each side commits when its statement went through and
 * rolls back otherwise.
 */
async function removeWhileLeaving(
  setup: Client,
  gate: { sql: string; values: unknown[] },
  removal: { as: string; sql: string; values: unknown[] },
  leaver: string,
) {
  const sessions: Client[] = [];
  try {
    const gateSide = await connect();
    const removerSide = await connect(removal.as);
    const leaverSide = await connect();
    sessions.push(gateSide.client, removerSide.client, leaverSide.client);

    await gateSide.client.query(gate.sql, gate.values);
    const removed = settle(
      removerSide.client.query(removal.sql, removal.values),
    );
    await blockedBy(setup, removerSide.pid, gateSide.pid);

    const leaverGone = settle(
      leaverSide.client.query(`delete from uloggd_auth."user" where id = $1`, [
        leaver,
      ]),
    );
    await blockedBy(setup, leaverSide.pid, removerSide.pid);

    await gateSide.client.query("rollback");
    const removerOutcome = await removed;
    await removerSide.client.query(removerOutcome.ok ? "commit" : "rollback");
    const leaverOutcome = await leaverGone;
    await leaverSide.client.query(leaverOutcome.ok ? "commit" : "rollback");
    return [removerOutcome, leaverOutcome];
  } finally {
    for (const client of sessions) {
      await client.query("rollback").catch(() => {});
      await client.end().catch(() => {});
    }
  }
}

/**
 * The notification of the `held` like: a removal reaches it after the
 * leaver's, so it stops holding the leaver's like or its notification.
 */
function heldNotice(seeded: { comment: string; held: string }) {
  return {
    sql: `select 1 from public.notifications
           where target_id = $1 and actor_id = $2 for update`,
    values: [seeded.comment, seeded.held],
  };
}

/** The comment's row, its likes, the kinds of what points at it, the leaver. */
async function afterRemoval(
  setup: Client,
  where: "post" | "wall",
  seeded: { comment: string; leaver: string },
) {
  const table = where === "post" ? "content_comments" : "profile_comments";
  const {
    rows: [row],
  } = await setup.query<{
    tombstone: boolean;
    likes: number;
    kinds: string[];
    leaver: number;
  }>(
    `select (select deleted_at is not null and body = '' from public.${table} where id = $1) as tombstone,
            (select count(*)::int from public.content_likes where content_id = $1) as likes,
            (select coalesce(array_agg(kind order by kind), '{}')
               from public.notifications where target_id = $1) as kinds,
            (select count(*)::int from uloggd_auth."user" where id = $2) as leaver`,
    [seeded.comment, seeded.leaver],
  );
  return row;
}

async function removalScenario(
  where: "post" | "wall",
  run: (
    setup: Client,
    people: { author: string; moderator: string },
    seeded: Awaited<ReturnType<typeof likedComment>>,
  ) => Promise<void>,
) {
  const setup = new Client({ connectionString: DATABASE_URL });
  await setup.connect();
  const people = {
    author: randomUUID(),
    first: randomUUID(),
    second: randomUUID(),
    moderator: randomUUID(),
  };
  try {
    const seeded = await likedComment(setup, people, where);
    await run(setup, people, seeded);
  } finally {
    await forget(setup, Object.values(people));
    await setup.end();
  }
}

test(
  "a moderator removes a liked comment while somebody who liked it deletes their account",
  { skip },
  async () => {
    await removalScenario("post", async (setup, { moderator }, seeded) => {
      const outcomes = await removeWhileLeaving(
        setup,
        heldNotice(seeded),
        {
          as: moderator,
          sql: "select public.moderate_content_comment($1, 'Spam', null)",
          values: [seeded.comment],
        },
        seeded.leaver,
      );
      assert.deepEqual(
        outcomes,
        [{ ok: true }, { ok: true }],
        "the removal and the account deletion deadlocked",
      );
      // The removal still takes every like, and the notice to the author is
      // all that points at the comment.
      assert.deepEqual(await afterRemoval(setup, "post", seeded), {
        tombstone: true,
        likes: 0,
        kinds: ["moderation_comment_removed"],
        leaver: 0,
      });
    });
  },
);

test(
  "a moderator removes a liked profile comment while somebody who liked it deletes their account",
  { skip },
  async () => {
    await removalScenario("wall", async (setup, { moderator }, seeded) => {
      const outcomes = await removeWhileLeaving(
        setup,
        heldNotice(seeded),
        {
          as: moderator,
          sql: "select public.moderate_profile_comment($1, 'Spam', null)",
          values: [seeded.comment],
        },
        seeded.leaver,
      );
      assert.deepEqual(
        outcomes,
        [{ ok: true }, { ok: true }],
        "the removal and the account deletion deadlocked",
      );
      assert.deepEqual(await afterRemoval(setup, "wall", seeded), {
        tombstone: true,
        likes: 0,
        kinds: ["moderation_comment_removed"],
        leaver: 0,
      });
    });
  },
);

test(
  "a liked profile comment deleted while somebody who liked it deletes their account",
  { skip },
  async () => {
    await removalScenario("wall", async (setup, { author }, seeded) => {
      const outcomes = await removeWhileLeaving(
        setup,
        heldNotice(seeded),
        {
          as: author,
          sql: "select public.delete_profile_comment($1)",
          values: [seeded.comment],
        },
        seeded.leaver,
      );
      assert.deepEqual(
        outcomes,
        [{ ok: true }, { ok: true }],
        "the delete and the account deletion deadlocked",
      );
      assert.deepEqual(await afterRemoval(setup, "wall", seeded), {
        tombstone: true,
        likes: 0,
        kinds: [],
        leaver: 0,
      });
    });
  },
);

/** "ok", or the SQLSTATE a side was refused with. */
function answers(outcomes: Outcome[]) {
  return outcomes.map((outcome) => (outcome.ok ? "ok" : outcome.code));
}

/**
 * A comment `writer` left on `owner`'s review or wall, liked by the owner,
 * with a moderator standing by and the gate row on the owner's side, all
 * committed.
 */
async function ownerLikesComment(
  setup: Client,
  people: { owner: string; writer: string; moderator: string },
  where: "post" | "wall",
) {
  await accounts(setup, Object.values(people));
  await setup.query(
    "update public.profiles set role = 'MODERATOR' where id = $1",
    [people.moderator],
  );
  let comment: string;
  if (where === "post") {
    const review = await reviewBy(setup, people.owner);
    const {
      rows: [row],
    } = await setup.query<{ id: string }>(
      `insert into public.content_comments (content_type, content_id, author_id, body)
       values ('review', $1, $2, 'Liked by the host.') returning id`,
      [review, people.writer],
    );
    comment = row.id;
  } else {
    const {
      rows: [row],
    } = await setup.query<{ id: string }>(
      `insert into public.profile_comments (profile_id, author_id, body)
       values ($1, $2, 'Liked by the host.') returning id`,
      [people.owner, people.writer],
    );
    comment = row.id;
  }
  await likeAs(
    setup,
    people.owner,
    where === "post" ? "content_comment" : "profile_comment",
    comment,
  );
  await gateRow(setup, afterLikes, people.owner);
  return comment;
}

const hostRemovals = [
  {
    where: "post",
    by: "writer",
    sql: "select public.delete_content_comment($1)",
    answer: "ok",
  },
  {
    where: "post",
    by: "moderator",
    sql: "select public.moderate_content_comment($1, 'Spam', null)",
    answer: "P0002",
  },
  {
    where: "wall",
    by: "writer",
    sql: "select public.delete_profile_comment($1)",
    answer: "ok",
  },
  {
    where: "wall",
    by: "moderator",
    sql: "select public.moderate_profile_comment($1, 'Spam', null)",
    answer: "P0002",
  },
] as const;

for (const removal of hostRemovals) {
  const place = removal.where === "post" ? "a review" : "a wall";
  const how =
    removal.by === "writer"
      ? "deleted by its writer"
      : "removed by a moderator";
  test(
    `a comment on ${place} its owner liked, ${how}, while the owner deletes their account`,
    { skip },
    async () => {
      // The owner's deletion reaches this comment through its review's
      // cleanup or its wall's cascade. It used to take its own like on it
      // (and the like's notification) first and the comment only then, while
      // deleting or removing the comment takes the comment first.
      const setup = new Client({ connectionString: DATABASE_URL });
      await setup.connect();
      const people = {
        owner: randomUUID(),
        writer: randomUUID(),
        moderator: randomUUID(),
      };
      try {
        const comment = await ownerLikesComment(setup, people, removal.where);
        const outcomes = await meetHalfway(setup, people.owner, {
          as: people[removal.by],
          sql: removal.sql,
          values: [comment],
        });
        // The deletion takes the comment first now, so the other side waits
        // and then finds it gone: the writer's delete answers as it always
        // has, and a moderator's removal finds nothing to remove (P0002, the
        // answer the console already gives for a comment that is gone).
        assert.deepEqual(
          answers(outcomes),
          ["ok", removal.answer],
          "the comment's removal and the owner's deletion deadlocked",
        );
        const table =
          removal.where === "post" ? "content_comments" : "profile_comments";
        const {
          rows: [left],
        } = await setup.query<{
          comments: number;
          likes: number;
          notices: number;
          owner: number;
        }>(
          `select (select count(*)::int from public.${table} where id = $1) as comments,
                  (select count(*)::int from public.content_likes where content_id = $1) as likes,
                  (select count(*)::int from public.notifications where target_id = $1) as notices,
                  (select count(*)::int from uloggd_auth."user" where id = $2) as owner`,
          [comment, people.owner],
        );
        assert.deepEqual(left, { comments: 0, likes: 0, notices: 0, owner: 0 });
      } finally {
        await forget(setup, Object.values(people));
        await setup.end();
      }
    },
  );
}

test(
  "somebody takes back their like on a review while its author deletes their account",
  { skip },
  async () => {
    // The author's deletion took the like's notification through its
    // recipient cascade and reached the like itself only in the review's
    // cleanup; taking a like back takes the like first, then its
    // notification.
    const setup = new Client({ connectionString: DATABASE_URL });
    await setup.connect();
    const people = { author: randomUUID(), fan: randomUUID() };
    try {
      await accounts(setup, Object.values(people));
      const review = await reviewBy(setup, people.author);
      await likeAs(setup, people.fan, "review", review);
      await gateRow(setup, afterNotifications, people.author);
      const outcomes = await meetHalfway(
        setup,
        people.author,
        {
          as: people.fan,
          sql: "select liked from public.toggle_content_like('review', $1)",
          values: [review],
        },
        afterNotifications,
      );
      assert.deepEqual(
        answers(outcomes),
        ["ok", "ok"],
        "taking back a like and the author's deletion deadlocked",
      );
      // What the toggle does once the like it waited for is gone (it likes
      // again) is its own rule; this is about the two not deadlocking.
      const {
        rows: [left],
      } = await setup.query<{ reviews: number; author: number }>(
        `select (select count(*)::int from public.reviews where id = $1) as reviews,
                (select count(*)::int from uloggd_auth."user" where id = $2) as author`,
        [review, people.author],
      );
      assert.deepEqual(left, { reviews: 0, author: 0 });
    } finally {
      await forget(setup, Object.values(people));
      await setup.end();
    }
  },
);

/**
 * Something `author` made, liked by `fan`, committed: a comment on `host`'s
 * review, a comment on `host`'s wall, or a screenshot.
 */
async function authorsPiece(
  setup: Client,
  people: { author: string; host: string; fan: string; moderator: string },
  kind: "comment" | "wall" | "screenshot",
) {
  await accounts(setup, Object.values(people));
  await setup.query(
    "update public.profiles set role = 'MODERATOR' where id = $1",
    [people.moderator],
  );
  let piece: string;
  if (kind === "comment") {
    const review = await reviewBy(setup, people.host);
    const {
      rows: [row],
    } = await setup.query<{ id: string }>(
      `insert into public.content_comments (content_type, content_id, author_id, body)
       values ('review', $1, $2, 'Rude words.') returning id`,
      [review, people.author],
    );
    piece = row.id;
  } else if (kind === "wall") {
    const {
      rows: [row],
    } = await setup.query<{ id: string }>(
      `insert into public.profile_comments (profile_id, author_id, body)
       values ($1, $2, 'Rude words.') returning id`,
      [people.host, people.author],
    );
    piece = row.id;
  } else {
    const {
      rows: [row],
    } = await setup.query<{ id: string }>(
      `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url)
       values ($1, 6906, 'concurrent-game', 1920, 1080,
               'https://cdn.imgchest.com/files/concurrent.webp')
       returning id`,
      [people.author],
    );
    piece = row.id;
  }
  const likeType =
    kind === "comment"
      ? "content_comment"
      : kind === "wall"
        ? "profile_comment"
        : "screenshot";
  await likeAs(setup, people.fan, likeType, piece);
  return piece;
}

const authorRemovals = [
  {
    kind: "comment",
    name: "a comment",
    table: "content_comments",
    removal: "moderate_content_comment",
    report: "CONTENT_COMMENT",
  },
  {
    kind: "wall",
    name: "a profile comment",
    table: "profile_comments",
    removal: "moderate_profile_comment",
    report: "PROFILE_COMMENT",
  },
  {
    kind: "screenshot",
    name: "a screenshot",
    table: "screenshots",
    removal: "moderate_screenshot",
    report: "SCREENSHOT",
  },
] as const;

for (const removal of authorRemovals) {
  test(
    `a moderator removes ${removal.name} while its author deletes their account`,
    { skip },
    async () => {
      // The removal locked the content, then wrote the audit line and the
      // notice, whose foreign keys wait on the author's profile row; the
      // author's deletion holds that row from its first step and reaches the
      // content later. The gate (somebody else's like on it, which the removal
      // deletes) holds the removal between the two.
      const setup = new Client({ connectionString: DATABASE_URL });
      await setup.connect();
      const people = {
        author: randomUUID(),
        host: randomUUID(),
        fan: randomUUID(),
        moderator: randomUUID(),
      };
      try {
        const piece = await authorsPiece(setup, people, removal.kind);
        const outcomes = await removeWhileLeaving(
          setup,
          {
            sql: "select 1 from public.content_likes where content_id = $1 for update",
            values: [piece],
          },
          {
            as: people.moderator,
            sql: `select public.${removal.removal}($1, 'Rude', null)`,
            values: [piece],
          },
          people.author,
        );
        assert.deepEqual(
          answers(outcomes),
          ["ok", "ok"],
          "the removal and the author's deletion deadlocked",
        );
        // The removal went first; its audit line outlives the author, and the
        // content goes with the account.
        const {
          rows: [left],
        } = await setup.query<{
          pieces: number;
          author: number;
          audit: number;
        }>(
          `select (select count(*)::int from public.${removal.table} where id = $1) as pieces,
                  (select count(*)::int from uloggd_auth."user" where id = $2) as author,
                  (select count(*)::int from public.moderation_actions
                    where moderator_id = $3 and target_profile_id is null) as audit`,
          [piece, people.author, people.moderator],
        );
        assert.deepEqual(left, { pieces: 0, author: 0, audit: 1 });
      } finally {
        await forget(setup, Object.values(people));
        await setup.end();
      }
    },
  );
}

for (const removal of authorRemovals) {
  test(
    `a moderator removes ${removal.name} while its author's account deletion is under way`,
    { skip },
    async () => {
      // The loop above the other way round. The author's deletion takes their
      // profile row in its first step and is held at the gate, in its
      // cascades, well after; the removal, started then, waits at that row
      // (shared, before the content) rather than at the content, which the
      // deletion has taken or will take. When the deletion commits the row is
      // gone, and the removal answers P0002 without reaching the content: no
      // audit line, no notice, and the report it named stays open for the
      // console, naming nobody now (its target goes with the account).
      const setup = new Client({ connectionString: DATABASE_URL });
      await setup.connect();
      const people = {
        author: randomUUID(),
        host: randomUUID(),
        fan: randomUUID(),
        moderator: randomUUID(),
      };
      try {
        const piece = await authorsPiece(setup, people, removal.kind);
        const {
          rows: [report],
        } = await setup.query<{ id: string }>(
          `insert into public.reports (reporter_id, target_profile_id, content_type, content_id, reason)
           values ($1, $2, $3, $4, 'HARASSMENT') returning id`,
          [people.fan, people.author, removal.report, piece],
        );
        await gateRow(setup, afterLikes, people.author);
        const outcomes = await meetHalfway(setup, people.author, {
          as: people.moderator,
          sql: `select public.${removal.removal}($1, 'Rude', $2)`,
          values: [piece, report.id],
          waitsAt: "profiles",
        });
        assert.deepEqual(
          answers(outcomes),
          ["ok", "P0002"],
          "the removal did not find its author gone",
        );
        const {
          rows: [left],
        } = await setup.query<{
          pieces: number;
          author: number;
          likes: number;
          notices: number;
          audit: number;
          report: Record<string, string | null>;
        }>(
          `select (select count(*)::int from public.${removal.table} where id = $1) as pieces,
                  (select count(*)::int from uloggd_auth."user" where id = $2) as author,
                  (select count(*)::int from public.content_likes where content_id = $1) as likes,
                  (select count(*)::int from public.notifications where target_id = $1) as notices,
                  (select count(*)::int from public.moderation_actions
                    where moderator_id = $3) as audit,
                  (select jsonb_build_object(
                            'status', r.status, 'target', r.target_profile_id,
                            'reviewed_by', r.reviewed_by, 'decided_by', r.decided_by)
                     from public.reports r where r.id = $4) as report`,
          [piece, people.author, people.moderator, report.id],
        );
        assert.deepEqual(left, {
          pieces: 0,
          author: 0,
          likes: 0,
          notices: 0,
          audit: 0,
          report: {
            status: "OPEN",
            target: null,
            reviewed_by: null,
            decided_by: null,
          },
        });

        // The console answers the removal "not found" and the moderator
        // decides the report itself, which names nobody to protect now.
        const decider = await connect(people.moderator);
        try {
          const {
            rows: [decided],
          } = await decider.client.query<{
            status: string;
            decided_by: string;
          }>(
            `select status, decided_by
               from public.moderate_report($1, 'RESOLVED', 'The author left.', 'OPEN')`,
            [report.id],
          );
          await decider.client.query("commit");
          assert.deepEqual(decided, {
            status: "RESOLVED",
            decided_by: people.moderator,
          });
        } finally {
          await decider.client.end();
        }
      } finally {
        await forget(setup, Object.values(people));
        await setup.end();
      }
    },
  );
}
