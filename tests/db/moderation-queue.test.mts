import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * The report queue, decided by more than one moderator at a time.
 *
 * `moderate_report` used to update a report whatever state it was in, so a
 * console showing a stale page could dismiss a report another moderator had
 * already resolved, replace their note and write a second audit line on top
 * of theirs. A decision now names the status it was taken against, and a
 * closed report only reopens when the caller says which closed state it is
 * undoing.
 *
 * Every test empties the queue first, inside its own rolled-back
 * transaction: the fixture database keeps reports left behind by browser
 * runs, and ordering assertions cannot share a queue with them.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

/** The SQLSTATE and HINT of a refusal, or null when the statement ran. */
async function refusal(tx: Tx, sql: string, values: unknown[] = []) {
  await tx.query("savepoint refusal");
  try {
    await tx.query(sql, values);
    await tx.query("release savepoint refusal");
    return null;
  } catch (error) {
    await tx.query("rollback to savepoint refusal");
    const { code, hint } = error as { code?: string; hint?: string };
    return { code, hint };
  }
}

async function seedReport(
  tx: Tx,
  reporter: string,
  target: string,
  fields: {
    reason?: string;
    kind?: string;
    content?: string | null;
    createdAt?: string;
  } = {},
) {
  const [row] = await tx.query<{ id: string }>(
    `insert into public.reports
       (reporter_id, target_profile_id, content_type, content_id, reason, created_at)
     values ($1, $2, $3, $4, $5::public."ReportReason", coalesce($6::timestamptz, now()))
     returning id`,
    [
      reporter,
      target,
      fields.kind ?? "PROFILE",
      fields.content ?? null,
      fields.reason ?? "SPAM",
      fields.createdAt ?? null,
    ],
  );
  return row.id;
}

async function people(tx: Tx) {
  await tx.query("delete from public.reports");
  return {
    first: await makeProfile(tx, {
      role: "MODERATOR",
      username: "queuemodone",
    }),
    second: await makeProfile(tx, {
      role: "MODERATOR",
      username: "queuemodtwo",
    }),
    reporter: await makeProfile(tx, { username: "queuereporter" }),
    target: await makeProfile(tx, { username: "queuetarget" }),
  };
}

test("a decision taken against a stale page is refused", { skip }, async () => {
  await withRollback(async (tx) => {
    const { first, second, reporter, target } = await people(tx);
    const report = await seedReport(tx, reporter, target);

    await tx.become("authenticated", first);
    await tx.query(
      `select public.moderate_report(target_report => $1, next_status => 'RESOLVED',
         note => 'handled', expected_status => 'OPEN')`,
      [report],
    );

    // The second moderator's page still says OPEN.
    await tx.become("authenticated", second);
    assert.deepEqual(
      await refusal(
        tx,
        `select public.moderate_report(target_report => $1, next_status => 'DISMISSED',
           note => 'not a problem', expected_status => 'OPEN')`,
        [report],
      ),
      { code: "55006", hint: "RESOLVED" },
    );
    // The build that does not send a status yet cannot overwrite it either.
    assert.deepEqual(
      await refusal(
        tx,
        `select public.moderate_report(target_report => $1, next_status => 'DISMISSED')`,
        [report],
      ),
      { code: "55006", hint: "RESOLVED" },
    );

    await asSuperuser(tx);
    const [row] = await tx.query<{
      status: string;
      moderator_note: string;
      decided_by: string;
    }>(
      `select status::text, moderator_note, decided_by from public.reports where id = $1`,
      [report],
    );
    assert.deepEqual(row, {
      status: "RESOLVED",
      moderator_note: "handled",
      decided_by: first,
    });
    const lines = await tx.query<{ action: string }>(
      `select action from public.moderation_actions where report_id = $1`,
      [report],
    );
    assert.deepEqual(
      lines.map((line) => line.action),
      ["REPORT_RESOLVED"],
      "the refused decision wrote an audit line",
    );
  });
});

test(
  "a report is taken, released, decided and reopened, one audit line each",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, second, reporter, target } = await people(tx);
      const report = await seedReport(tx, reporter, target);
      const decide = (status: string, expected: string | null) =>
        refusal(
          tx,
          `select public.moderate_report(target_report => $1, next_status => $2,
           expected_status => $3)`,
          [report, status, expected],
        );
      const state = async () => {
        const [row] = await tx.query<{
          status: string;
          reviewed_by: string | null;
          decided_by: string | null;
        }>(
          `select status::text, reviewed_by, decided_by from public.reports where id = $1`,
          [report],
        );
        return row;
      };

      await tx.become("authenticated", first);
      assert.equal(await decide("REVIEWING", "OPEN"), null);
      assert.deepEqual(await state(), {
        status: "REVIEWING",
        reviewed_by: first,
        decided_by: null,
      });
      assert.equal(await decide("OPEN", "REVIEWING"), null, "release refused");
      assert.deepEqual(await state(), {
        status: "OPEN",
        reviewed_by: null,
        decided_by: null,
      });
      // OPEN to OPEN is not a transition.
      assert.deepEqual(await decide("OPEN", null), {
        code: "55006",
        hint: "OPEN",
      });

      await tx.become("authenticated", second);
      assert.equal(await decide("DISMISSED", null), null);
      assert.equal((await state()).decided_by, second);

      // An undo has to name the closed state it undoes.
      await tx.become("authenticated", first);
      assert.deepEqual(await decide("REVIEWING", null), {
        code: "55006",
        hint: "DISMISSED",
      });
      assert.deepEqual(await decide("REVIEWING", "RESOLVED"), {
        code: "55006",
        hint: "DISMISSED",
      });
      assert.equal(await decide("REVIEWING", "DISMISSED"), null);
      assert.deepEqual(await state(), {
        status: "REVIEWING",
        reviewed_by: first,
        decided_by: null,
      });

      // Somebody else's report under review is taken over only on purpose.
      await tx.become("authenticated", second);
      assert.deepEqual(await decide("REVIEWING", null), {
        code: "55006",
        hint: "REVIEWING",
      });
      // Deciding a report somebody took keeps who took it.
      assert.equal(await decide("RESOLVED", "REVIEWING"), null);
      assert.deepEqual(await state(), {
        status: "RESOLVED",
        reviewed_by: first,
        decided_by: second,
      });

      await asSuperuser(tx);
      const lines = await tx.query<{
        action: string;
        from: string;
        to: string;
      }>(
        `select action, metadata ->> 'from' as from, metadata ->> 'to' as to
         from public.moderation_actions where report_id = $1
        order by created_at, id`,
        [report],
      );
      assert.deepEqual(lines.map((line) => line.action).sort(), [
        "REPORT_DISMISSED",
        "REPORT_RELEASED",
        "REPORT_REOPENED",
        "REPORT_RESOLVED",
        "REPORT_REVIEWING",
      ]);
    });
  },
);

test(
  "only staff decide reports, and bad input is named",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, reporter, target } = await people(tx);
      const report = await seedReport(tx, reporter, target);
      const stranger = await makeProfile(tx, { username: "queuestranger" });

      await tx.become("authenticated", stranger);
      assert.equal(
        (
          await refusal(tx, `select public.moderate_report($1, 'RESOLVED')`, [
            report,
          ])
        )?.code,
        "42501",
      );
      await tx.become("anon");
      assert.equal(
        (
          await refusal(tx, `select public.moderate_report($1, 'RESOLVED')`, [
            report,
          ])
        )?.code,
        "42501",
      );
      await tx.become("authenticated", first);
      assert.equal(
        (
          await refusal(tx, `select public.moderate_report($1, 'CLOSED')`, [
            report,
          ])
        )?.code,
        "22023",
      );
      assert.equal(
        (
          await refusal(
            tx,
            `select public.moderate_report($1, 'RESOLVED', null, 'LATER')`,
            [report],
          )
        )?.code,
        "22023",
      );
      assert.equal(
        (
          await refusal(
            tx,
            `select public.moderate_report(gen_random_uuid(), 'RESOLVED')`,
          )
        )?.code,
        "P0002",
      );
    });
  },
);

test(
  "a removal that resolves a report records who decided it",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, reporter, target } = await people(tx);
      const [review] = await tx.query<{ id: string }>(
        `insert into public.reviews (profile_id, igdb_id, game_slug, content)
       values ($1, 4401, 'queue-game', 'Spam.') returning id`,
        [target],
      );
      const [comment] = await tx.query<{ id: string }>(
        `insert into public.content_comments (content_type, content_id, author_id, body)
       values ('review', $1, $2, 'buy followers') returning id`,
        [review.id, target],
      );
      const report = await seedReport(tx, reporter, target, {
        kind: "CONTENT_COMMENT",
        content: comment.id,
      });
      await tx.become("authenticated", first);
      await tx.query(`select public.moderate_content_comment($1, 'Spam', $2)`, [
        comment.id,
        report,
      ]);
      await asSuperuser(tx);
      const [row] = await tx.query<{ status: string; decided_by: string }>(
        `select status::text, decided_by from public.reports where id = $1`,
        [report],
      );
      assert.deepEqual(row, { status: "RESOLVED", decided_by: first });
    });
  },
);

test(
  "SPOILER is a reason for posts and comments, not for an account",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const reporter = await makeProfile(tx, { username: "spoilreporter" });
      const author = await makeProfile(tx, { username: "spoilauthor" });
      const [review] = await tx.query<{ id: string }>(
        `insert into public.reviews (profile_id, igdb_id, game_slug, content)
       values ($1, 4402, 'spoil-game', 'The twist is...') returning id`,
        [author],
      );
      await tx.become("authenticated", reporter);
      const insert = (kind: string, content: string | null) =>
        tx.attempt(
          `insert into public.reports
           (reporter_id, target_profile_id, content_type, content_id, reason)
         values ($1, $2, $3, $4, 'SPOILER')`,
          [reporter, author, kind, content],
        );
      assert.equal(
        await insert("REVIEW", review.id),
        null,
        "a spoiler report on a review was refused",
      );
      assert.equal(await insert("PROFILE", null), "23514");
    });
  },
);

test(
  "staff mark a post or a comment as a spoiler instead of deleting it",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, reporter, target } = await people(tx);
      const admin = await makeProfile(tx, {
        role: "ADMIN",
        username: "spoiladmin",
      });
      const [review] = await tx.query<{ id: string }>(
        `insert into public.reviews (profile_id, igdb_id, game_slug, content)
       values ($1, 4403, 'spoil-game', 'Everybody dies.') returning id`,
        [target],
      );
      const [comment] = await tx.query<{ id: string }>(
        `insert into public.content_comments (content_type, content_id, author_id, body)
       values ('review', $1, $2, 'and then the ending') returning id`,
        [review.id, reporter],
      );
      const [staffReview] = await tx.query<{ id: string }>(
        `insert into public.reviews (profile_id, igdb_id, game_slug, content)
       values ($1, 4403, 'spoil-game', 'Staff spoiler.') returning id`,
        [admin],
      );
      const report = await seedReport(tx, reporter, target, {
        kind: "REVIEW",
        content: review.id,
      });

      await tx.become("authenticated", reporter);
      assert.equal(
        (
          await refusal(tx, `select public.moderate_spoiler('REVIEW', $1)`, [
            review.id,
          ])
        )?.code,
        "42501",
      );

      await tx.become("authenticated", first);
      const [marked] = await tx.query<{ moderate_spoiler: boolean }>(
        `select public.moderate_spoiler(post_kind => 'REVIEW', target_post => $1,
         reason => 'Unmarked ending', target_report => $2)`,
        [review.id, report],
      );
      assert.equal(marked.moderate_spoiler, true);
      const [again] = await tx.query<{ moderate_spoiler: boolean }>(
        `select public.moderate_spoiler('REVIEW', $1)`,
        [review.id],
      );
      assert.equal(
        again.moderate_spoiler,
        false,
        "marking twice changed something",
      );
      // A moderator cannot act on staff.
      assert.equal(
        (
          await refusal(tx, `select public.moderate_spoiler('REVIEW', $1)`, [
            staffReview.id,
          ])
        )?.code,
        "42501",
      );
      assert.equal(
        (
          await refusal(tx, `select public.moderate_spoiler('LIST', $1)`, [
            review.id,
          ])
        )?.code,
        "22023",
      );
      await tx.query(`select public.moderate_spoiler('CONTENT_COMMENT', $1)`, [
        comment.id,
      ]);

      // Readers see the flag where they read the thread.
      await tx.become("anon");
      const [thread] = await tx.query<{ contains_spoilers: boolean }>(
        `select contains_spoilers from public.get_content_comments('review', $1)`,
        [review.id],
      );
      assert.equal(thread.contains_spoilers, true);

      await asSuperuser(tx);
      const [post] = await tx.query<{ contains_spoilers: boolean }>(
        `select contains_spoilers from public.reviews where id = $1`,
        [review.id],
      );
      assert.equal(post.contains_spoilers, true);
      const [closed] = await tx.query<{ status: string; decided_by: string }>(
        `select status::text, decided_by from public.reports where id = $1`,
        [report],
      );
      assert.deepEqual(closed, { status: "RESOLVED", decided_by: first });
      const lines = await tx.query<{ action: string }>(
        `select action from public.moderation_actions
        where moderator_id = $1 and action like 'SPOILER_%' order by created_at`,
        [first],
      );
      assert.deepEqual(
        lines.map((line) => line.action),
        ["SPOILER_MARKED", "SPOILER_MARKED"],
      );
    });
  },
);

test(
  "every report reaches the console with its target, and the queue orders itself",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, reporter, target } = await people(tx);
      const other = await makeProfile(tx, { username: "queueother" });
      const [review] = await tx.query<{ id: string; public_id: string }>(
        `insert into public.reviews (profile_id, igdb_id, game_slug, title, content)
       values ($1, 4404, 'queue-review', 'A title', 'Some text') returning id, public_id`,
        [target],
      );
      const [entry] = await tx.query<{ id: string }>(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug, note)
       values ($1, 4404, 'queue-review', 'a session note') returning id`,
        [target],
      );
      const [list] = await tx.query<{ id: string; public_id: string }>(
        `insert into public.game_lists (profile_id, name, description)
       values ($1, 'Reported list', 'list words') returning id, public_id`,
        [target],
      );
      await tx.query(
        `insert into public.game_list_items (list_id, igdb_id, game_slug) values ($1, 1, 'a'), ($1, 2, 'b')`,
        [list.id],
      );
      const [comment] = await tx.query<{ id: string }>(
        `insert into public.content_comments (content_type, content_id, author_id, body)
       values ('list', $1, $2, 'a reported comment') returning id`,
        [list.id, target],
      );
      const hour = (n: number) =>
        new Date(Date.now() - n * 3_600_000).toISOString();
      const reviewReport = await seedReport(tx, reporter, target, {
        kind: "REVIEW",
        content: review.id,
        reason: "SPAM",
        createdAt: hour(5),
      });
      const entryReport = await seedReport(tx, reporter, target, {
        kind: "DIARY",
        content: entry.id,
        reason: "HARASSMENT",
        createdAt: hour(4),
      });
      const listReport = await seedReport(tx, reporter, target, {
        kind: "LIST",
        content: list.id,
        reason: "SPAM",
        createdAt: hour(3),
      });
      const commentReport = await seedReport(tx, reporter, target, {
        kind: "CONTENT_COMMENT",
        content: comment.id,
        reason: "HATE_SPEECH",
        createdAt: hour(2),
      });
      const criticalReport = await seedReport(tx, other, target, {
        kind: "PROFILE",
        reason: "CHILD_SAFETY",
        createdAt: hour(1),
      });
      const goneReport = await seedReport(tx, other, target, {
        kind: "REVIEW",
        content: "00000000-0000-4000-8000-0000000000aa",
        reason: "SPAM",
        createdAt: hour(6),
      });
      // A second report on the same list, the oldest of all.
      const secondListReport = await seedReport(tx, other, target, {
        kind: "LIST",
        content: list.id,
        reason: "OTHER",
        createdAt: hour(7),
      });

      await tx.become("authenticated", first);
      type Row = {
        id: string;
        critical: boolean;
        same_target_open: number;
        same_account_open: number;
        total_count: string;
        target: Record<string, unknown> & { owner?: { username: string } };
        reporter: { username: string } | null;
      };
      const open = await tx.query<Row>(
        `select * from public.moderation_reports()`,
      );
      assert.equal(
        open[0].id,
        criticalReport,
        "a child safety report is not on top",
      );
      assert.equal(open[0].critical, true);
      // Oldest first after the critical ones.
      assert.deepEqual(
        open.slice(1).map((row) => row.id),
        [
          secondListReport,
          goneReport,
          reviewReport,
          entryReport,
          listReport,
          commentReport,
        ],
      );
      assert.equal(open[1].critical, false);
      assert.equal(Number(open[0].total_count), 7);

      const byId = new Map(open.map((row) => [row.id, row]));
      const listRow = byId.get(listReport)!;
      assert.equal(listRow.target.title, "Reported list");
      assert.equal(listRow.target.public_id, list.public_id);
      assert.equal(listRow.target.item_count, 2);
      assert.equal(listRow.target.exists, true);
      assert.equal(listRow.target.owner?.username, "queuetarget");
      assert.equal(
        listRow.same_target_open,
        1,
        "the second report on the list was not counted",
      );
      assert.equal(listRow.same_account_open, 6);
      assert.equal(listRow.reporter?.username, "queuereporter");

      const reviewRow = byId.get(reviewReport)!;
      assert.equal(reviewRow.target.title, "A title");
      assert.equal(reviewRow.target.excerpt, "Some text");
      assert.equal(reviewRow.target.public_id, review.public_id);
      assert.equal(reviewRow.target.game_slug, "queue-review");

      assert.equal(byId.get(entryReport)!.target.excerpt, "a session note");
      const commentRow = byId.get(commentReport)!;
      assert.equal(commentRow.target.excerpt, "a reported comment");
      const postedOn = commentRow.target.posted_on as Record<string, unknown>;
      assert.equal(postedOn.kind, "LIST");
      assert.equal(postedOn.public_id, list.public_id);
      assert.equal(postedOn.title, "Reported list");
      assert.equal(byId.get(goneReport)!.target.exists, false);
      assert.equal(byId.get(criticalReport)!.target.kind, "PROFILE");

      // Filters.
      const spam = await tx.query<Row>(
        `select * from public.moderation_reports(report_reason => 'SPAM')`,
      );
      assert.deepEqual(
        new Set(spam.map((row) => row.id)),
        new Set([goneReport, reviewReport, listReport]),
      );
      const lists = await tx.query<Row>(
        `select * from public.moderation_reports(target_kind => 'LIST', sort => 'newest')`,
      );
      assert.equal(lists.length, 2);
      assert.equal(lists[0].id, listReport, "newest first was not honoured");
      const counts = await tx.query<{ status: string; report_count: string }>(
        `select * from public.moderation_report_counts(target_kind => 'LIST')`,
      );
      assert.equal(
        Number(counts.find((row) => row.status === "OPEN")?.report_count),
        2,
      );
      assert.equal(
        (
          await refusal(
            tx,
            `select * from public.moderation_reports(report_reason => 'RUDE')`,
          )
        )?.code,
        "22023",
      );

      // Closed reports read newest first.
      await tx.query(`select public.moderate_report($1, 'RESOLVED')`, [
        reviewReport,
      ]);
      await tx.query(`select public.moderate_report($1, 'DISMISSED')`, [
        entryReport,
      ]);
      const closed = await tx.query<Row & { status: string }>(
        `select * from public.moderation_reports(report_status => 'ALL', sort => 'newest', page_limit => 3)`,
      );
      assert.equal(closed.length, 3);
      assert.equal(Number(closed[0].total_count), 7);

      // Nobody else reads the queue.
      await tx.become("authenticated", reporter);
      assert.deepEqual(
        await tx.query(`select * from public.moderation_reports()`),
        [],
      );
      assert.deepEqual(
        await tx.query(`select * from public.moderation_report_counts()`),
        [],
      );
    });
  },
);

test(
  "the account record and the audit log answer what happened to whom",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, second, reporter, target } = await people(tx);
      await tx.query(
        `update public.profiles set created_at = now() - interval '30 days' where id = $1`,
        [target],
      );
      const [review] = await tx.query<{ id: string }>(
        `insert into public.reviews (profile_id, igdb_id, game_slug, content)
       values ($1, 4405, 'record-game', 'bad') returning id`,
        [target],
      );
      const dismissed = await seedReport(tx, target, reporter);
      await seedReport(tx, reporter, target);

      await tx.become("authenticated", first);
      await tx.query(
        `select * from public.moderate_profile($1, 'WARN', 'First warning')`,
        [target],
      );
      await tx.query(
        `select public.moderate_post('REVIEW', $1, 'Removed', null)`,
        [review.id],
      );
      await tx.query(`select public.moderate_report($1, 'DISMISSED')`, [
        dismissed,
      ]);
      await tx.become("authenticated", second);
      await tx.query(
        `select * from public.moderate_profile($1, 'BAN', 'Second strike', 7)`,
        [target],
      );

      const [record] = await tx.query<{
        account_age_days: number;
        suspended: boolean;
        ban_reason: string;
        banned_by: string;
        warning_count: number;
        ban_count: number;
        removal_count: number;
        reports_received: number;
        open_reports_against: number;
        reports_filed: number;
        reports_filed_dismissed: number;
        warnings: { reason: string; moderator_username: string }[];
        bans: { reason: string; metadata: { duration_days: number } }[];
        removals: { action: string }[];
      }>(`select * from public.moderation_account_record($1)`, [target]);
      assert.equal(record.account_age_days, 30);
      assert.equal(record.suspended, true);
      assert.equal(record.ban_reason, "Second strike");
      assert.equal(record.banned_by, second);
      assert.equal(record.warning_count, 1);
      assert.equal(record.ban_count, 1);
      assert.equal(record.removal_count, 1);
      assert.equal(record.reports_received, 1);
      assert.equal(record.open_reports_against, 1);
      assert.equal(record.reports_filed, 1);
      assert.equal(record.reports_filed_dismissed, 1);
      assert.equal(record.warnings[0].reason, "First warning");
      assert.equal(record.warnings[0].moderator_username, "queuemodone");
      assert.equal(record.bans[0].metadata.duration_days, 7);
      assert.deepEqual(
        record.removals.map((entry) => entry.action),
        ["REVIEW_REMOVED"],
      );

      type Line = {
        action: string;
        moderator_id: string;
        target_username: string;
        total_count: string;
      };
      const mine = await tx.query<Line>(
        `select * from public.moderation_audit_log(by_moderator => $1)`,
        [first],
      );
      assert.deepEqual(mine.map((line) => line.action).sort(), [
        "REPORT_DISMISSED",
        "REVIEW_REMOVED",
        "USER_WARNED",
      ]);
      const bans = await tx.query<Line>(
        `select * from public.moderation_audit_log(with_action => 'USER_BANNED', target_handle => '@QueueTarget')`,
      );
      assert.equal(bans.length, 1);
      assert.equal(bans[0].moderator_id, second);
      assert.equal(Number(bans[0].total_count), 1);
      const staff = await tx.query<{ id: string }>(
        `select id from public.moderation_staff()`,
      );
      assert.ok(
        staff.some((row) => row.id === first) &&
          staff.some((row) => row.id === second),
      );

      await tx.become("authenticated", reporter);
      assert.deepEqual(
        await tx.query(`select * from public.moderation_account_record($1)`, [
          target,
        ]),
        [],
      );
      assert.deepEqual(
        await tx.query(`select * from public.moderation_audit_log()`),
        [],
      );
      assert.deepEqual(
        await tx.query(`select * from public.moderation_staff()`),
        [],
      );
    });
  },
);

test(
  "deleting a moderator's account keeps the audit trail and the bans",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, second, target } = await people(tx);
      const other = await makeProfile(tx, { username: "queuewarned" });
      await tx.become("authenticated", first);
      await tx.query(
        `select * from public.moderate_profile($1, 'BAN', 'Spam ring', 7)`,
        [target],
      );
      await tx.query(
        `select * from public.moderate_profile($1, 'WARN', 'Careful')`,
        [other],
      );

      await asSuperuser(tx);
      assert.equal(
        await tx.attempt(`delete from uloggd_auth."user" where id = $1`, [
          first,
        ]),
        null,
        "a moderator who has acted could not delete their account",
      );
      const lines = await tx.query<{ moderator_id: string | null }>(
        `select moderator_id from public.moderation_actions where target_profile_id in ($1, $2)`,
        [target, other],
      );
      assert.equal(lines.length, 2, "the audit trail went with the moderator");
      assert.ok(lines.every((line) => line.moderator_id === null));
      const [ban] = await tx.query<{ moderated_by: string | null }>(
        `select moderated_by from public.profile_moderation_state where profile_id = $1`,
        [target],
      );
      assert.equal(
        ban.moderated_by,
        null,
        "the ban was lifted with the moderator",
      );

      await tx.become("authenticated", second);
      const log = await tx.query<{
        moderator_deleted: boolean;
        moderator_username: string | null;
      }>(
        `select moderator_deleted, moderator_username from public.moderation_audit_log(target_handle => 'queuetarget')`,
      );
      assert.deepEqual(log, [
        { moderator_deleted: true, moderator_username: null },
      ]);
    });
  },
);

/** Reviews by `owner`, one per report a test needs, so no two reports collide. */
async function reviewsBy(tx: Tx, owner: string, count: number) {
  const ids: string[] = [];
  for (let index = 0; index < count; index++) {
    const [row] = await tx.query<{ id: string }>(
      `insert into public.reviews (profile_id, igdb_id, game_slug, content)
       values ($1, $2, 'queue-many', 'words') returning id`,
      [owner, 4500 + index],
    );
    ids.push(row.id);
  }
  return ids;
}

test(
  "a moderator reads the reports they have taken, and counts them",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, second, reporter, target } = await people(tx);
      const [a, b, c, d] = await reviewsBy(tx, target, 4);
      const report = (content: string) =>
        seedReport(tx, reporter, target, { kind: "REVIEW", content });
      const mineOne = await report(a);
      const mineTwo = await report(b);
      const theirs = await report(c);
      const waiting = await report(d);
      const take = (id: string) =>
        tx.query(
          `select public.moderate_report(target_report => $1, next_status => 'REVIEWING',
             expected_status => 'OPEN')`,
          [id],
        );
      const taken = async (extra = "") =>
        new Set(
          (
            await tx.query<{ id: string }>(
              `select id from public.moderation_reports(taken_by_me => true${extra})`,
            )
          ).map((row) => row.id),
        );
      const counts = async () =>
        new Map(
          (
            await tx.query<{
              status: string;
              report_count: string;
              mine: string;
            }>(`select * from public.moderation_report_counts()`)
          ).map((row) => [
            row.status,
            { all: Number(row.report_count), mine: Number(row.mine) },
          ]),
        );

      await tx.become("authenticated", first);
      await take(mineOne);
      await take(mineTwo);
      await tx.become("authenticated", second);
      await take(theirs);

      await tx.become("authenticated", first);
      assert.deepEqual(await taken(), new Set([mineOne, mineTwo]));
      // The view is REVIEWING-and-mine whatever status the page was on.
      assert.deepEqual(
        await taken(", report_status => 'OPEN'"),
        new Set([mineOne, mineTwo]),
      );
      assert.deepEqual(await taken(", target_kind => 'LIST'"), new Set());
      const firstCounts = await counts();
      assert.deepEqual(firstCounts.get("REVIEWING"), { all: 3, mine: 2 });
      assert.deepEqual(firstCounts.get("OPEN"), { all: 1, mine: 0 });

      await tx.become("authenticated", second);
      assert.deepEqual(await taken(), new Set([theirs]));
      assert.equal((await counts()).get("REVIEWING")?.mine, 1);

      // Deciding one takes it out of the view and the count.
      await tx.become("authenticated", first);
      await tx.query(`select public.moderate_report($1, 'RESOLVED')`, [
        mineOne,
      ]);
      assert.deepEqual(await taken(), new Set([mineTwo]));
      const after = await counts();
      assert.deepEqual(after.get("RESOLVED"), { all: 1, mine: 0 });
      assert.equal(after.get("REVIEWING")?.mine, 1);
      assert.ok(!(await taken()).has(waiting));

      await tx.become("authenticated", reporter);
      assert.deepEqual(
        await tx.query(
          `select * from public.moderation_reports(taken_by_me => true)`,
        ),
        [],
      );
    });
  },
);

test(
  "reports are read by id in any status, for links from the audit log",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, reporter, target } = await people(tx);
      const [a, b, c] = await reviewsBy(tx, target, 3);
      const closed = await seedReport(tx, reporter, target, {
        kind: "REVIEW",
        content: a,
      });
      const open = await seedReport(tx, reporter, target, {
        kind: "REVIEW",
        content: b,
        reason: "HARASSMENT",
      });
      await seedReport(tx, reporter, target, { kind: "REVIEW", content: c });

      await tx.become("authenticated", first);
      await tx.query(`select public.moderate_report($1, 'DISMISSED')`, [
        closed,
      ]);
      const read = async (sql: string, values: unknown[] = []) =>
        new Set(
          (await tx.query<{ id: string }>(sql, values)).map((row) => row.id),
        );
      // The default status is OPEN, and the ids still find the closed one.
      assert.deepEqual(
        await read(
          `select id from public.moderation_reports(report_ids => $1::uuid[])`,
          [[closed, open]],
        ),
        new Set([closed, open]),
      );
      assert.deepEqual(
        await read(
          `select id from public.moderation_reports(report_ids => $1::uuid[], report_reason => 'SPAM')`,
          [[closed, open]],
        ),
        new Set([closed]),
      );
      const many = Array.from(
        { length: 101 },
        () => "00000000-0000-4000-8000-000000000000",
      );
      assert.equal(
        (
          await refusal(
            tx,
            `select * from public.moderation_reports(report_ids => $1::uuid[])`,
            [many],
          )
        )?.code,
        "22023",
      );
    });
  },
);

test("every audit line says what it was about", { skip }, async () => {
  await withRollback(async (tx) => {
    const { first, reporter, target } = await people(tx);
    const [review] = await tx.query<{ id: string; public_id: string }>(
      `insert into public.reviews (profile_id, igdb_id, game_slug, content)
       values ($1, 4601, 'audit-game', 'spoils it') returning id, public_id`,
      [target],
    );
    const [list] = await tx.query<{ id: string; public_id: string }>(
      `insert into public.game_lists (profile_id, name) values ($1, 'Audit list')
       returning id, public_id`,
      [target],
    );
    const [shot] = await tx.query<{ id: string; public_id: string }>(
      `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url)
       values ($1, 4601, 'audit-game', 1920, 1080, 'https://cdn.imgchest.com/files/audit.webp')
       returning id, public_id`,
      [target],
    );
    const [comment] = await tx.query<{ id: string; public_id: string }>(
      `insert into public.content_comments (content_type, content_id, author_id, body)
       values ('list', $1, $2, 'rude') returning id, public_id`,
      [list.id, target],
    );
    const [wallComment] = await tx.query<{ id: string; public_id: string }>(
      `insert into public.profile_comments (profile_id, author_id, body)
       values ($1, $2, 'rude on a wall') returning id, public_id`,
      [reporter, target],
    );
    const listReport = await seedReport(tx, reporter, target, {
      kind: "LIST",
      content: list.id,
    });
    const profileReport = await seedReport(tx, reporter, target);

    await tx.become("authenticated", first);
    await tx.query(`select public.moderate_report($1, 'DISMISSED')`, [
      listReport,
    ]);
    await tx.query(`select public.moderate_report($1, 'RESOLVED')`, [
      profileReport,
    ]);
    await tx.query(`select public.moderate_spoiler('REVIEW', $1)`, [review.id]);
    await tx.query(`select public.moderate_content_comment($1, 'Rude')`, [
      comment.id,
    ]);
    await tx.query(`select public.moderate_profile_comment($1, 'Rude')`, [
      wallComment.id,
    ]);
    await tx.query(`select public.moderate_screenshot($1, 'Gore')`, [shot.id]);
    await tx.query(
      `select * from public.moderate_profile($1, 'WARN', 'Stop that')`,
      [target],
    );

    type Ref = {
      kind: string;
      id: string | null;
      exists: boolean;
      public_id?: string;
      username?: string;
      deleted?: boolean;
      removed_by_staff?: boolean;
      posted_on?: { kind: string; public_id?: string; username?: string };
    };
    const lines = await tx.query<{
      action: string;
      report_id: string | null;
      content: Ref | null;
    }>(
      `select action, report_id, content
         from public.moderation_audit_log(by_moderator => $1, page_limit => 100)`,
      [first],
    );
    const line = (action: string, report: string | null = null) => {
      const found = lines.find(
        (row) =>
          row.action === action &&
          (report === null || row.report_id === report),
      );
      assert.ok(found, `no ${action} line`);
      return found;
    };

    const dismissed = line("REPORT_DISMISSED", listReport);
    assert.equal(dismissed.content?.kind, "LIST");
    assert.equal(dismissed.content?.public_id, list.public_id);
    assert.equal(dismissed.content?.exists, true);
    const resolved = line("REPORT_RESOLVED", profileReport);
    assert.equal(resolved.content?.kind, "PROFILE");
    assert.equal(resolved.content?.username, "queuetarget");

    const spoiler = line("SPOILER_MARKED");
    assert.equal(spoiler.content?.kind, "REVIEW");
    assert.equal(spoiler.content?.public_id, review.public_id);

    const removals = lines.filter((row) => row.action === "COMMENT_REMOVED");
    const onList = removals.find(
      (row) => row.content?.kind === "CONTENT_COMMENT",
    );
    assert.equal(onList?.content?.public_id, comment.public_id);
    assert.equal(onList?.content?.deleted, true);
    assert.equal(onList?.content?.removed_by_staff, true);
    assert.equal(onList?.content?.posted_on?.kind, "LIST");
    assert.equal(onList?.content?.posted_on?.public_id, list.public_id);
    const onWall = removals.find(
      (row) => row.content?.kind === "PROFILE_COMMENT",
    );
    assert.equal(onWall?.content?.public_id, wallComment.public_id);
    assert.equal(onWall?.content?.posted_on?.kind, "PROFILE");
    assert.equal(onWall?.content?.posted_on?.username, "queuereporter");

    const screenshot = line("SCREENSHOT_REMOVED");
    assert.equal(screenshot.content?.kind, "SCREENSHOT");
    assert.equal(screenshot.content?.public_id, shot.public_id);
    assert.equal(screenshot.content?.deleted, true);

    // A decision about the account itself names the account in its target
    // columns, and has no content.
    assert.equal(line("USER_WARNED").content, null);

    // A removed review is gone, and its line says so.
    await tx.query(`select public.moderate_post('REVIEW', $1, 'Spoilers')`, [
      review.id,
    ]);
    const [removal] = await tx.query<{ content: Ref }>(
      `select content from public.moderation_audit_log(with_action => 'REVIEW_REMOVED')`,
    );
    assert.equal(removal.content.kind, "REVIEW");
    assert.equal(removal.content.id, review.id);
    assert.equal(removal.content.exists, false);
  });
});

test(
  "one person has one open report per item, for every kind",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, reporter, target } = await people(tx);
      const second = await makeProfile(tx, { username: "queuereportertwo" });
      const [review] = await reviewsBy(tx, target, 1);
      const [list] = await tx.query<{ id: string }>(
        `insert into public.game_lists (profile_id, name) values ($1, 'Twice') returning id`,
        [target],
      );
      const [entry] = await tx.query<{ id: string }>(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug)
         values ($1, 4602, 'twice-game') returning id`,
        [target],
      );
      const [shot] = await tx.query<{ id: string }>(
        `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url)
         values ($1, 4602, 'twice-game', 1920, 1080, 'https://cdn.imgchest.com/files/twice.webp')
         returning id`,
        [target],
      );
      const [comment] = await tx.query<{ id: string }>(
        `insert into public.content_comments (content_type, content_id, author_id, body)
         values ('review', $1, $2, 'twice') returning id`,
        [review, target],
      );
      // As the reports route files them: under the reporter's own session.
      // Two requests racing past the route's read meet the index the same way.
      const file = (who: string, kind: string, content: string) =>
        tx.attempt(
          `insert into public.reports (reporter_id, target_profile_id, content_type, content_id, reason)
           values ($1, $2, $3, $4, 'SPAM')`,
          [who, target, kind, content],
        );

      for (const [kind, content] of [
        ["REVIEW", review],
        ["LIST", list.id],
        ["DIARY", entry.id],
        ["SCREENSHOT", shot.id],
        ["CONTENT_COMMENT", comment.id],
      ]) {
        await tx.become("authenticated", reporter);
        assert.equal(await file(reporter, kind, content), null);
        assert.equal(
          await file(reporter, kind, content),
          "23505",
          `a second open ${kind} report was accepted`,
        );
        await tx.become("authenticated", second);
        assert.equal(
          await file(second, kind, content),
          null,
          `another person could not report the same ${kind}`,
        );
      }

      // Under review is still open; closed is not.
      await asSuperuser(tx);
      const [{ id: filed }] = await tx.query<{ id: string }>(
        `select id from public.reports where reporter_id = $1 and content_id = $2`,
        [reporter, review],
      );
      await tx.become("authenticated", first);
      await tx.query(
        `select public.moderate_report(target_report => $1, next_status => 'REVIEWING',
           expected_status => 'OPEN')`,
        [filed],
      );
      await tx.become("authenticated", reporter);
      assert.equal(await file(reporter, "REVIEW", review), "23505");
      await tx.become("authenticated", first);
      await tx.query(`select public.moderate_report($1, 'DISMISSED')`, [filed]);
      await tx.become("authenticated", reporter);
      assert.equal(
        await file(reporter, "REVIEW", review),
        null,
        "a closed report still blocked a new one",
      );
    });
  },
);

test(
  "nobody decides a report about themselves, and a moderator none about staff",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, second, reporter, target } = await people(tx);
      const admin = await makeProfile(tx, {
        role: "ADMIN",
        username: "queueadminone",
      });
      const otherAdmin = await makeProfile(tx, {
        role: "ADMIN",
        username: "queueadmintwo",
      });
      const aboutUser = await seedReport(tx, reporter, target);
      const aboutSelf = await seedReport(tx, reporter, first);
      const aboutModerator = await seedReport(tx, reporter, second);
      const aboutAdmin = await seedReport(tx, reporter, admin);
      const aboutOtherAdmin = await seedReport(tx, reporter, otherAdmin);
      const status = async (report: string) => {
        await asSuperuser(tx);
        const [row] = await tx.query<{ status: string }>(
          `select status::text from public.reports where id = $1`,
          [report],
        );
        return row.status;
      };
      // What the console's bulk decision sends: one call per report, each
      // naming the status it was shown, each standing on its own.
      const decideEach = async (who: string, reports: string[]) => {
        const answers: (string | null)[] = [];
        for (const report of reports) {
          await tx.become("authenticated", who);
          const refused = await refusal(
            tx,
            `select public.moderate_report(target_report => $1, next_status => 'DISMISSED',
               note => 'bulk', expected_status => 'OPEN')`,
            [report],
          );
          answers.push(refused?.code ?? null);
        }
        return answers;
      };

      assert.deepEqual(
        await decideEach(first, [
          aboutUser,
          aboutSelf,
          aboutModerator,
          aboutAdmin,
        ]),
        [null, "22023", "42501", "42501"],
        "a moderator decided a report about themselves or about staff",
      );
      assert.equal(await status(aboutUser), "DISMISSED");
      for (const kept of [aboutSelf, aboutModerator, aboutAdmin])
        assert.equal(await status(kept), "OPEN");
      // Taking one is a decision about it too.
      await tx.become("authenticated", first);
      assert.equal(
        (
          await refusal(
            tx,
            `select public.moderate_report($1, 'REVIEWING', null, 'OPEN')`,
            [aboutAdmin],
          )
        )?.code,
        "42501",
      );

      // An admin decides anything but their own: a moderator, the moderator's
      // self-report, another admin.
      assert.deepEqual(
        await decideEach(admin, [aboutAdmin, aboutSelf, aboutOtherAdmin]),
        ["22023", null, null],
      );
      assert.equal(await status(aboutAdmin), "OPEN");
      assert.equal(await status(aboutOtherAdmin), "DISMISSED");
      assert.deepEqual(await decideEach(admin, [aboutModerator]), [null]);

      await asSuperuser(tx);
      const lines = await tx.query<{ report_id: string }>(
        `select report_id from public.moderation_actions where report_id = $1`,
        [aboutAdmin],
      );
      assert.deepEqual(lines, [], "a refused decision wrote an audit line");
    });
  },
);

test(
  "undoing a decision while the reporter has filed again is a conflict",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, reporter, target } = await people(tx);
      const [review] = await reviewsBy(tx, target, 1);
      const file = async (kind: string, content: string | null) => {
        await tx.become("authenticated", reporter);
        const [row] = await tx.query<{ id: string }>(
          `insert into public.reports (reporter_id, target_profile_id, content_type, content_id, reason)
           values ($1, $2, $3, $4, 'SPAM') returning id`,
          [reporter, target, kind, content],
        );
        return row.id;
      };
      const decide = async (
        report: string,
        next: string,
        expected: string | null,
      ) => {
        await tx.become("authenticated", first);
        return refusal(
          tx,
          `select public.moderate_report(target_report => $1, next_status => $2,
             expected_status => $3)`,
          [report, next, expected],
        );
      };

      for (const [kind, content] of [
        ["REVIEW", review],
        ["PROFILE", null],
      ] as const) {
        const earlier = await file(kind, content);
        assert.equal(await decide(earlier, "DISMISSED", "OPEN"), null);
        // The reporter files again once the first one is closed.
        const later = await file(kind, content);

        assert.deepEqual(
          await decide(earlier, "REVIEWING", "DISMISSED"),
          { code: "55006", hint: "OPEN" },
          `undoing a ${kind} decision did not name the newer open report`,
        );
        assert.equal(await decide(later, "REVIEWING", "OPEN"), null);
        assert.deepEqual(await decide(earlier, "REVIEWING", "DISMISSED"), {
          code: "55006",
          hint: "REVIEWING",
        });

        await asSuperuser(tx);
        const [row] = await tx.query<{ status: string }>(
          `select status::text from public.reports where id = $1`,
          [earlier],
        );
        assert.equal(row.status, "DISMISSED");
        const reopened = await tx.query(
          `select 1 from public.moderation_actions
            where report_id = $1 and action = 'REPORT_REOPENED'`,
          [earlier],
        );
        assert.deepEqual(reopened, []);

        // Once the newer one is closed too, the undo goes through.
        assert.equal(await decide(later, "RESOLVED", "REVIEWING"), null);
        assert.equal(await decide(earlier, "REVIEWING", "DISMISSED"), null);
        assert.equal(await decide(earlier, "DISMISSED", "REVIEWING"), null);
      }
    });
  },
);

test(
  "a removal or a mark that changes nothing still resolves the report it names",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { first, second, reporter, target } = await people(tx);
      const admin = await makeProfile(tx, {
        role: "ADMIN",
        username: "noopadmin",
      });
      const [review] = await tx.query<{ id: string }>(
        `insert into public.reviews (profile_id, igdb_id, game_slug, content, contains_spoilers)
         values ($1, 4701, 'noop-game', 'The end is...', true) returning id`,
        [target],
      );
      const [staffReview] = await tx.query<{ id: string }>(
        `insert into public.reviews (profile_id, igdb_id, game_slug, content, contains_spoilers)
         values ($1, 4701, 'noop-game', 'Staff spoiler.', true) returning id`,
        [admin],
      );
      const [comment] = await tx.query<{ id: string }>(
        `insert into public.content_comments (content_type, content_id, author_id, body)
         values ('review', $1, $2, 'taken back later') returning id`,
        [review.id, target],
      );
      const [wall] = await tx.query<{ id: string }>(
        `insert into public.profile_comments (profile_id, author_id, body)
         values ($1, $2, 'taken back later') returning id`,
        [reporter, target],
      );
      const spoilerReport = await seedReport(tx, reporter, target, {
        kind: "REVIEW",
        content: review.id,
        reason: "SPOILER",
      });
      const staffReport = await seedReport(tx, reporter, admin, {
        kind: "REVIEW",
        content: staffReview.id,
        reason: "SPOILER",
      });
      const commentReport = await seedReport(tx, reporter, target, {
        kind: "CONTENT_COMMENT",
        content: comment.id,
      });
      const wallReport = await seedReport(tx, reporter, target, {
        kind: "PROFILE_COMMENT",
        content: wall.id,
      });
      const [shot] = await tx.query<{ id: string }>(
        `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url)
         values ($1, 4701, 'noop-game', 1920, 1080, 'https://cdn.imgchest.com/files/noop.webp')
         returning id`,
        [target],
      );
      const shotReport = await seedReport(tx, reporter, target, {
        kind: "SCREENSHOT",
        content: shot.id,
      });

      // The author takes both comments back while the console is open.
      await tx.become("authenticated", target);
      await tx.query(`select public.delete_content_comment($1)`, [comment.id]);
      await tx.query(`select public.delete_profile_comment($1)`, [wall.id]);
      // Another moderator removes the screenshot without naming this report.
      await tx.become("authenticated", second);
      await tx.query(`select public.moderate_screenshot($1, 'Removed', null)`, [
        shot.id,
      ]);

      await tx.become("authenticated", first);
      const answer = async (sql: string, values: unknown[]) => {
        const [row] = await tx.query<Record<string, boolean>>(sql, values);
        return Object.values(row)[0];
      };
      assert.equal(
        await answer(
          `select public.moderate_spoiler('REVIEW', $1, true, 'Already marked', $2)`,
          [review.id, spoilerReport],
        ),
        false,
        "marking a marked review said it changed something",
      );
      assert.equal(
        await answer(
          `select public.moderate_content_comment($1, 'Already gone', $2)`,
          [comment.id, commentReport],
        ),
        false,
      );
      assert.equal(
        await answer(
          `select public.moderate_profile_comment($1, 'Already gone', $2)`,
          [wall.id, wallReport],
        ),
        false,
      );
      assert.equal(
        await answer(
          `select public.moderate_screenshot($1, 'Already gone', $2)`,
          [shot.id, shotReport],
        ),
        false,
        "removing a removed screenshot said it changed something",
      );
      // The hierarchy still comes first.
      assert.equal(
        (
          await refusal(
            tx,
            `select public.moderate_spoiler('REVIEW', $1, true, null, $2)`,
            [staffReview.id, staffReport],
          )
        )?.code,
        "42501",
      );
      // Naming a report that is already closed changes nothing more.
      assert.equal(
        await answer(
          `select public.moderate_content_comment($1, 'Again', $2)`,
          [comment.id, commentReport],
        ),
        false,
      );

      await asSuperuser(tx);
      const reports = await tx.query<{
        id: string;
        status: string;
        decided_by: string | null;
        moderator_note: string | null;
      }>(
        `select id, status::text, decided_by, moderator_note from public.reports
          where id = any($1::uuid[])`,
        [[spoilerReport, commentReport, wallReport, shotReport, staffReport]],
      );
      const byId = new Map(reports.map((row) => [row.id, row]));
      assert.deepEqual(byId.get(spoilerReport), {
        id: spoilerReport,
        status: "RESOLVED",
        decided_by: first,
        moderator_note: "Already marked",
      });
      assert.equal(byId.get(commentReport)?.status, "RESOLVED");
      assert.equal(byId.get(commentReport)?.moderator_note, "Already gone");
      assert.equal(byId.get(wallReport)?.status, "RESOLVED");
      assert.deepEqual(byId.get(shotReport), {
        id: shotReport,
        status: "RESOLVED",
        decided_by: first,
        moderator_note: "Already gone",
      });
      assert.equal(byId.get(staffReport)?.status, "OPEN");

      const lines = await tx.query<{
        report_id: string;
        action: string;
        unchanged: boolean;
      }>(
        `select report_id, action, (metadata ->> 'content_unchanged')::boolean as unchanged
           from public.moderation_actions where report_id = any($1::uuid[])
          order by report_id`,
        [[spoilerReport, commentReport, wallReport, shotReport, staffReport]],
      );
      assert.deepEqual(
        lines
          .map((line) => [line.report_id, line.action, line.unchanged])
          .sort(),
        [
          [commentReport, "REPORT_RESOLVED", true],
          [spoilerReport, "REPORT_RESOLVED", true],
          [wallReport, "REPORT_RESOLVED", true],
          [shotReport, "REPORT_RESOLVED", true],
        ].sort(),
        "a no-op wrote a removal line, or none at all",
      );
      const [flag] = await tx.query<{ removed_by_staff: boolean }>(
        `select removed_by_staff from public.content_comments where id = $1`,
        [comment.id],
      );
      assert.equal(
        flag.removed_by_staff,
        false,
        "the author's delete now reads as staff",
      );
    });
  },
);
