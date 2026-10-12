import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * The console's cases, as moderators, ordinary accounts and visitors meet
 * them.
 *
 * Several reports about the same thing are one case, ordered by a priority
 * the database computes, decided together, and answered by a warning, a
 * suspension or a removal taken from them. What must never happen: somebody
 * who is not staff reading a case, a bulk decision that overrides a decision
 * somebody else took, an action that resolves reports about somebody else,
 * or the build still running during a deploy calling something that no
 * longer answers as it did.
 *
 * Every test empties the queue first, inside its own rolled-back
 * transaction, because the fixture database keeps reports left behind by
 * browser runs and the numbers below are exact.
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
    return { code, hint: hint ?? null };
  }
}

/**
 * A report filed `hoursAgo` before the transaction began (and decided
 * `decidedHoursAgo`), measured from the database's own clock so that the
 * priority's waiting term and the overview's durations come out exact.
 */
async function seedReport(
  tx: Tx,
  reporter: string,
  target: string | null,
  fields: {
    reason?: string;
    kind?: string;
    content?: string | null;
    hoursAgo?: number;
    status?: string;
    decidedHoursAgo?: number;
    details?: string;
  } = {},
) {
  const [row] = await tx.query<{ id: string }>(
    `insert into public.reports
       (reporter_id, target_profile_id, content_type, content_id, reason, created_at,
        status, reviewed_at, details)
     values ($1, $2, $3, $4, $5::public."ReportReason",
       now() - coalesce($6::float8, 0) * interval '1 hour',
       coalesce($7, 'OPEN')::public."ReportStatus",
       now() - $8::float8 * interval '1 hour', $9)
     returning id`,
    [
      reporter,
      target,
      fields.kind ?? "PROFILE",
      fields.content ?? null,
      fields.reason ?? "SPAM",
      fields.hoursAgo ?? null,
      fields.status ?? null,
      fields.decidedHoursAgo ?? null,
      fields.details ?? null,
    ],
  );
  return row.id;
}

async function review(tx: Tx, author: string, content = "Reported words.") {
  const [row] = await tx.query<{ id: string }>(
    `insert into public.reviews (profile_id, igdb_id, game_slug, content)
     values ($1, 4501, 'case-game', $2) returning id`,
    [author, content],
  );
  return row.id;
}

async function comment(tx: Tx, post: string, author: string, parent?: string) {
  const [row] = await tx.query<{ id: string }>(
    `insert into public.content_comments (content_type, content_id, author_id, body, parent_id)
     values ('review', $1, $2, 'a reported comment', $3) returning id`,
    [post, author, parent ?? null],
  );
  return row.id;
}

/** A clean queue and the people every test needs. */
async function people(tx: Tx) {
  await tx.query("delete from public.reports");
  return {
    moderator: await makeProfile(tx, {
      role: "MODERATOR",
      username: "casemod",
    }),
    colleague: await makeProfile(tx, {
      role: "MODERATOR",
      username: "casecolleague",
    }),
    admin: await makeProfile(tx, { role: "ADMIN", username: "caseadmin" }),
    author: await makeProfile(tx, {
      username: "caseauthor",
      display_name: "Zed Author",
    }),
    other: await makeProfile(tx, { username: "caseother" }),
    first: await makeProfile(tx, { username: "casereporterone" }),
    second: await makeProfile(tx, { username: "casereportertwo" }),
    third: await makeProfile(tx, { username: "casereporterthree" }),
  };
}

type CaseRow = {
  case_key: string;
  content_type: string;
  content_id: string | null;
  target_profile_id: string | null;
  status: string;
  open_count: number;
  report_count: number;
  reporter_count: number;
  reasons: { reason: string; count: number }[];
  critical: boolean;
  priority: number;
  priority_level: string;
  claimed_by: { username: string } | null;
  claimed_by_me: boolean;
  report_ids: string[];
  report_statuses: string[];
  target: { kind: string; exists: boolean };
  author: { username: string } | null;
  author_open_cases: number;
  author_upheld_90d: number;
  total_count: string;
  decided_at: Date | null;
};

async function cases(tx: Tx, args = "", values: unknown[] = []) {
  return tx.query<CaseRow>(
    `select * from public.moderation_cases(${args})`,
    values,
  );
}

test(
  "reports about one thing are one case, and a case reads what is waiting",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const post = await review(tx, p.author);
      const reply = await comment(tx, post, p.author);
      // Three people about the review, one of them reported it before and
      // was dismissed, and a fourth whose report was resolved: history, not
      // what is waiting now, but still people who reported it.
      const old = await seedReport(tx, p.first, p.author, {
        kind: "REVIEW",
        content: post,
        reason: "OTHER",
        status: "DISMISSED",
        hoursAgo: 48,
        decidedHoursAgo: 47,
      });
      const earlier = await seedReport(tx, p.other, p.author, {
        kind: "REVIEW",
        content: post,
        reason: "VIOLENCE",
        status: "RESOLVED",
        hoursAgo: 30,
        decidedHoursAgo: 29,
      });
      const open = [
        await seedReport(tx, p.first, p.author, {
          kind: "REVIEW",
          content: post,
          hoursAgo: 3,
        }),
        await seedReport(tx, p.second, p.author, {
          kind: "REVIEW",
          content: post,
          reason: "HARASSMENT",
          hoursAgo: 2,
        }),
        await seedReport(tx, p.third, p.author, {
          kind: "REVIEW",
          content: post,
          hoursAgo: 1,
        }),
      ];
      // Two people about the account, one about a comment on the review.
      await seedReport(tx, p.first, p.author, { reason: "HARASSMENT" });
      await seedReport(tx, p.second, p.author, { reason: "IMPERSONATION" });
      await seedReport(tx, p.second, p.author, {
        kind: "CONTENT_COMMENT",
        content: reply,
      });
      // An account report whose account was deleted names nothing to group
      // by, and stands alone.
      const orphan = await seedReport(tx, p.third, null);

      await tx.become("authenticated", p.moderator);
      const rows = await cases(tx, "case_status => 'ALL'");
      const byKey = new Map(rows.map((row) => [row.case_key, row]));
      assert.equal(rows.length, 4, "four things were reported");
      assert.equal(rows[0].total_count, "4");

      const onReview = byKey.get(`REVIEW:${post}`);
      assert.ok(onReview, "the review's case is keyed by the review");
      assert.equal(onReview.status, "OPEN");
      assert.equal(onReview.content_type, "REVIEW");
      assert.equal(onReview.content_id, post);
      assert.equal(onReview.target_profile_id, p.author);
      assert.equal(onReview.author?.username, "caseauthor");
      assert.equal(onReview.target.kind, "REVIEW");
      assert.equal(onReview.open_count, 3);
      assert.equal(onReview.report_count, 5, "the closed ones are counted");
      assert.equal(
        onReview.reporter_count,
        4,
        "the people behind the five reports, the closed ones' included",
      );
      assert.deepEqual(onReview.report_ids, open, "open reports, oldest first");
      assert.deepEqual(onReview.report_statuses, ["OPEN", "OPEN", "OPEN"]);
      assert.deepEqual(
        onReview.reasons,
        [
          { reason: "HARASSMENT", count: 1 },
          { reason: "SPAM", count: 2 },
        ],
        "worst reason first; the closed OTHER and VIOLENCE are not waiting",
      );
      // The priority weighs what is waiting: HARASSMENT 45, three open voices
      // round(12 ln 3) = 13 (four would be 17), no record, three hours.
      assert.equal(onReview.critical, false);
      assert.deepEqual(
        [onReview.priority, onReview.priority_level],
        [58, "high"],
      );
      assert.equal(onReview.author_open_cases, 2);
      assert.ok(!onReview.report_ids.includes(old));
      assert.ok(!onReview.report_ids.includes(earlier));

      const onAccount = byKey.get(`PROFILE:${p.author}`);
      assert.equal(onAccount?.open_count, 2);
      assert.equal(onAccount?.content_id, null);
      assert.ok(byKey.get(`CONTENT_COMMENT:${reply}`));
      const alone = byKey.get(`REPORT:${orphan}`);
      assert.equal(alone?.content_type, "PROFILE");
      assert.equal(alone?.target_profile_id, null);
      assert.equal(alone?.target.exists, false);

      // The kind filter keeps cases of that kind; a key typed in another
      // case still names its case.
      assert.deepEqual(
        (await cases(tx, "case_status => 'ALL', target_kind => 'PROFILE'"))
          .map((row) => row.case_key)
          .sort(),
        [`PROFILE:${p.author}`, `REPORT:${orphan}`].sort(),
      );
      assert.deepEqual(
        (
          await cases(tx, "case_status => 'ALL', case_keys => $1::text[]", [
            [`review:${post.toUpperCase()}`],
          ])
        ).map((row) => row.case_key),
        [`REVIEW:${post}`],
      );
      // The reason filter keeps cases with a waiting report of that reason.
      assert.deepEqual(
        (await cases(tx, "report_reason => 'IMPERSONATION'")).map(
          (row) => row.case_key,
        ),
        [`PROFILE:${p.author}`],
      );
      assert.equal(
        (await cases(tx, "report_reason => 'OTHER'")).length,
        0,
        "a dismissed report's reason does not keep an open case",
      );
    });
  },
);

test(
  "statuses: open, taken, mine, and closed by the last decision",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const post = await review(tx, p.author);
      const taken = await review(tx, p.author);
      const closed = await review(tx, p.author);
      const onPost = [
        await seedReport(tx, p.first, p.author, {
          kind: "REVIEW",
          content: post,
          hoursAgo: 2,
        }),
        await seedReport(tx, p.second, p.author, {
          kind: "REVIEW",
          content: post,
          hoursAgo: 1,
        }),
      ];
      const onTaken = [
        await seedReport(tx, p.first, p.author, {
          kind: "REVIEW",
          content: taken,
        }),
        await seedReport(tx, p.second, p.author, {
          kind: "REVIEW",
          content: taken,
        }),
      ];
      // Filed an hour apart: reports filed in the same instant would list in
      // id order, which is random. The first reporter had reported it once
      // before too: three reports from two people.
      const onClosed = [
        await seedReport(tx, p.first, p.author, {
          kind: "REVIEW",
          content: closed,
          status: "DISMISSED",
          hoursAgo: 5,
          decidedHoursAgo: 4,
        }),
        await seedReport(tx, p.first, p.author, {
          kind: "REVIEW",
          content: closed,
          hoursAgo: 2,
        }),
        await seedReport(tx, p.second, p.author, {
          kind: "REVIEW",
          content: closed,
          hoursAgo: 1,
        }),
      ];

      await tx.become("authenticated", p.moderator);
      // Taking one report of a case leaves it OPEN (somebody's report is
      // still untaken) and mine; taking a whole case makes it REVIEWING.
      await tx.query(
        "select * from public.moderate_reports($1::uuid[], 'REVIEWING', null, array['OPEN'])",
        [[onPost[0]]],
      );
      await tx.become("authenticated", p.colleague);
      await tx.query(
        "select * from public.moderate_reports($1::uuid[], 'REVIEWING', null, array['OPEN', 'OPEN'])",
        [onTaken],
      );
      // The closed case: one resolved first, the other dismissed last.
      await tx.query(
        "select public.moderate_report($1, 'RESOLVED', null, 'OPEN')",
        [onClosed[1]],
      );
      await asSuperuser(tx);
      await tx.query(
        "update public.reports set reviewed_at = now() - interval '1 hour' where id = $1",
        [onClosed[1]],
      );
      await tx.become("authenticated", p.colleague);
      await tx.query(
        "select public.moderate_report($1, 'DISMISSED', null, 'OPEN')",
        [onClosed[2]],
      );

      await tx.become("authenticated", p.moderator);
      const keys = async (status: string) =>
        (await cases(tx, "case_status => $1", [status]))
          .map((row) => row.case_key)
          .sort();
      assert.deepEqual(
        await keys("OPEN"),
        [`REVIEW:${post}`, `REVIEW:${taken}`].sort(),
      );
      assert.deepEqual(
        await keys("REVIEWING"),
        [`REVIEW:${post}`, `REVIEW:${taken}`].sort(),
      );
      assert.deepEqual(await keys("MINE"), [`REVIEW:${post}`]);
      assert.deepEqual(await keys("DISMISSED"), [`REVIEW:${closed}`]);
      assert.deepEqual(await keys("RESOLVED"), []);
      assert.equal((await keys("ALL")).length, 3);

      const all = new Map(
        (await cases(tx, "case_status => 'ALL'")).map((row) => [
          row.case_key,
          row,
        ]),
      );
      const mine = all.get(`REVIEW:${post}`);
      assert.equal(mine?.status, "OPEN");
      assert.equal(mine?.claimed_by_me, true);
      assert.equal(mine?.claimed_by?.username, "casemod");
      assert.deepEqual(mine?.report_statuses, ["REVIEWING", "OPEN"]);
      const theirs = all.get(`REVIEW:${taken}`);
      assert.equal(theirs?.status, "REVIEWING");
      assert.equal(theirs?.claimed_by_me, false);
      assert.equal(theirs?.claimed_by?.username, "casecolleague");
      const done = all.get(`REVIEW:${closed}`);
      assert.equal(done?.status, "DISMISSED");
      assert.equal(done?.open_count, 0);
      assert.equal(done?.report_count, 3);
      assert.equal(done?.reporter_count, 2, "three reports from two people");
      assert.ok(done?.decided_at instanceof Date);
      assert.deepEqual(done?.report_ids, onClosed, "every report once closed");
      assert.equal(done?.claimed_by, null);

      assert.deepEqual(
        await refusal(tx, "select * from public.moderation_cases('WAITING')"),
        { code: "22023", hint: null },
      );
      assert.deepEqual(
        await refusal(
          tx,
          "select * from public.moderation_cases(sort => 'loudest')",
        ),
        { code: "22023", hint: null },
      );
    });
  },
);

test(
  "priority: critical first, then severity, voices, the author's record and waiting",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const warned = await makeProfile(tx, { username: "casewarned" });
      const spam = await review(tx, p.author);
      const hate = await review(tx, warned);
      const quiet = await review(tx, p.other);
      const post = await review(tx, p.other);
      const reply = await comment(tx, post, p.author);

      // Spam, three people, the oldest for ten hours:
      // 25 + round(12 ln 3) = 13 + 0 + floor(10 / 4) = 2, so 40, normal.
      for (const [reporter, hours] of [
        [p.first, 10],
        [p.second, 9],
        [p.third, 8],
      ] as const)
        await seedReport(tx, reporter, p.author, {
          kind: "REVIEW",
          content: spam,
          hoursAgo: hours,
        });
      // A child safety report about an account, an hour old: 1000 + 100.
      await seedReport(tx, p.first, p.other, {
        reason: "CHILD_SAFETY",
        hoursAgo: 1,
      });
      // A spoiler, two people, thirty hours: 5 + 8 + 0 + 7, so 20, low.
      await seedReport(tx, p.first, p.author, {
        kind: "CONTENT_COMMENT",
        content: reply,
        reason: "SPOILER",
        hoursAgo: 30,
      });
      await seedReport(tx, p.second, p.author, {
        kind: "CONTENT_COMMENT",
        content: reply,
        reason: "SPOILER",
        hoursAgo: 29,
      });
      // Hate speech by somebody warned this month: 50 + 0 + 10 + 0, high.
      await seedReport(tx, p.first, warned, {
        kind: "REVIEW",
        content: hate,
        reason: "HATE_SPEECH",
        hoursAgo: 2,
      });
      // Harassment, one person, fresh: 45, normal.
      await seedReport(tx, p.third, p.other, {
        kind: "REVIEW",
        content: quiet,
        reason: "HARASSMENT",
        hoursAgo: 3,
      });

      await tx.become("authenticated", p.moderator);
      await tx.query(
        "select * from public.moderate_profile($1, 'WARN', 'Be civil.', null)",
        [warned],
      );

      const rows = await cases(tx);
      assert.deepEqual(
        rows.map((row) => [row.case_key, row.priority, row.priority_level]),
        [
          [`PROFILE:${p.other}`, 1100, "critical"],
          [`REVIEW:${hate}`, 60, "high"],
          [`REVIEW:${quiet}`, 45, "normal"],
          [`REVIEW:${spam}`, 40, "normal"],
          [`CONTENT_COMMENT:${reply}`, 20, "low"],
        ],
      );
      assert.equal(rows[0].critical, true);
      assert.equal(rows[1].author_upheld_90d, 1);

      // A second person on the harassment lifts it to high (45 + 8).
      await asSuperuser(tx);
      await seedReport(tx, p.second, p.other, {
        kind: "REVIEW",
        content: quiet,
        reason: "HARASSMENT",
        hoursAgo: 3,
      });
      await tx.become("authenticated", p.moderator);
      const lifted = (await cases(tx)).find(
        (row) => row.case_key === `REVIEW:${quiet}`,
      );
      assert.deepEqual(
        [lifted?.priority, lifted?.priority_level],
        [53, "high"],
      );

      // The other orders: by the first report, and by the latest activity.
      assert.deepEqual(
        (await cases(tx, "sort => 'oldest'")).map((row) => row.case_key),
        [
          `CONTENT_COMMENT:${reply}`,
          `REVIEW:${spam}`,
          `REVIEW:${quiet}`,
          `REVIEW:${hate}`,
          `PROFILE:${p.other}`,
        ],
      );
      assert.equal(
        (await cases(tx, "sort => 'newest'"))[0].case_key,
        `PROFILE:${p.other}`,
      );
    });
  },
);

test(
  "search finds cases by the author or a reporter, and pages count every match",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const posts: string[] = [];
      for (let index = 0; index < 7; index += 1) {
        const post = await review(tx, p.author);
        posts.push(post);
        await seedReport(tx, p.first, p.author, {
          kind: "REVIEW",
          content: post,
          hoursAgo: 20 - index,
        });
      }
      const elsewhere = await review(tx, p.other);
      await seedReport(tx, p.third, p.other, {
        kind: "REVIEW",
        content: elsewhere,
      });

      await tx.become("authenticated", p.moderator);
      const search = (term: string) =>
        cases(tx, "search => $1, page_limit => 100", [term]);
      assert.equal(
        (await search("caseauth")).length,
        7,
        "by the author's handle",
      );
      assert.equal(
        (await search("@CASEAUTHOR")).length,
        7,
        "@ and case ignored",
      );
      assert.equal((await search("zed")).length, 7, "by the display name");
      assert.deepEqual(
        (await search("casereporterth")).map((row) => row.case_key),
        [`REVIEW:${elsewhere}`],
        "by a reporter",
      );
      assert.equal((await search("nobodyhere")).length, 0);
      assert.equal((await search("  ")).length, 8, "blank is no search");
      assert.deepEqual(
        await refusal(
          tx,
          "select * from public.moderation_cases(search => 'c')",
        ),
        {
          code: "22023",
          hint: null,
        },
      );

      // Pages of three over eight cases, oldest first: every page says 8,
      // and together they are every case once.
      const seen: string[] = [];
      for (const offset of [0, 3, 6]) {
        const page = await cases(
          tx,
          "sort => 'oldest', page_limit => 3, page_offset => $1",
          [offset],
        );
        assert.ok(page.every((row) => row.total_count === "8"));
        seen.push(...page.map((row) => row.case_key));
      }
      assert.equal(seen.length, 8);
      assert.equal(new Set(seen).size, 8);
      assert.equal(seen[0], `REVIEW:${posts[0]}`);
      // A limit above 100 is 100; past the end is empty.
      assert.equal((await cases(tx, "page_limit => 500")).length, 8);
      assert.equal((await cases(tx, "page_offset => 8")).length, 0);
    });
  },
);

test("the overview's numbers are the queue's numbers", { skip }, async () => {
  await withRollback(async (tx) => {
    const p = await people(tx);
    const critical = await review(tx, p.author);
    const resolved = await review(tx, p.author);
    const [list] = await tx.query<{ id: string }>(
      "insert into public.game_lists (profile_id, name) values ($1, 'Case list') returning id",
      [p.author],
    );
    await seedReport(tx, p.first, p.author, {
      kind: "REVIEW",
      content: critical,
      reason: "VIOLENCE",
      hoursAgo: 5,
    });
    await seedReport(tx, p.second, p.author, {
      kind: "REVIEW",
      content: critical,
      hoursAgo: 4,
    });
    const mine = await seedReport(tx, p.first, p.author, {
      reason: "HARASSMENT",
    });
    const decided = [
      await seedReport(tx, p.first, p.author, {
        kind: "REVIEW",
        content: resolved,
        hoursAgo: 2,
      }),
      await seedReport(tx, p.second, p.author, {
        kind: "REVIEW",
        content: resolved,
        hoursAgo: 2,
      }),
    ];
    const dismissed = await seedReport(tx, p.third, p.author, {
      kind: "LIST",
      content: list.id,
      hoursAgo: 1,
    });
    // Decided three days ago: counts for the median, not for today.
    await seedReport(tx, p.third, p.other, {
      status: "RESOLVED",
      hoursAgo: 96,
      decidedHoursAgo: 72,
    });

    await tx.become("authenticated", p.moderator);
    await tx.query(
      "select * from public.moderate_reports(array[$1]::uuid[], 'REVIEWING', null, array['OPEN'])",
      [mine],
    );
    await tx.query(
      "select * from public.moderate_reports($1::uuid[], 'RESOLVED', 'Spam', array['OPEN', 'OPEN'])",
      [decided],
    );
    await tx.query(
      "select public.moderate_report($1, 'DISMISSED', null, 'OPEN')",
      [dismissed],
    );

    const [{ overview }] = await tx.query<{
      overview: Record<string, unknown> & {
        per_day: { day: string; received: number; decided: number }[];
      };
    }>("select public.moderation_overview() as overview");
    // What the numbers should be, read from the table itself.
    await asSuperuser(tx);
    const [truth] = await tx.query<{
      oldest: Date;
      received_today: number;
      decided_today: number;
      today: string;
    }>(
      `select (select min(created_at) from public.reports where status in ('OPEN', 'REVIEWING')) as oldest,
           (select count(*)::int from public.reports
             where created_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC') as received_today,
           (select count(*)::int from public.reports where status in ('RESOLVED', 'DISMISSED')
             and reviewed_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC') as decided_today,
           to_char(now() at time zone 'UTC', 'YYYY-MM-DD') as today`,
    );

    assert.equal(overview.open_cases, 2);
    assert.equal(overview.open_reports, 3);
    assert.equal(overview.critical_open, 1);
    assert.deepEqual(overview.open_by_level, {
      critical: 1,
      high: 0,
      normal: 1,
      low: 0,
    });
    assert.equal(overview.mine_reviewing, 1);
    assert.equal(overview.resolved_today, 1, "one case, two reports");
    assert.equal(overview.dismissed_today, 1);
    // 3600 (the list), 7200 twice (the review), 86400 (three days ago).
    assert.equal(overview.median_decision_seconds_7d, 7200);
    assert.equal(
      new Date(overview.oldest_open_at as string).getTime(),
      truth.oldest.getTime(),
    );
    assert.equal(overview.time_zone, "UTC");
    assert.equal(overview.per_day.length, 14);
    const today = overview.per_day[13];
    assert.equal(today.day, truth.today);
    assert.equal(today.received, truth.received_today);
    assert.equal(today.decided, truth.decided_today);

    // Another zone moves where today starts; an unknown one is refused.
    await tx.become("authenticated", p.moderator);
    const [{ zoned }] = await tx.query<{ zoned: { time_zone: string } }>(
      "select public.moderation_overview('America/Sao_Paulo') as zoned",
    );
    assert.equal(zoned.time_zone, "America/Sao_Paulo");
    assert.deepEqual(
      await refusal(tx, "select public.moderation_overview('Nowhere/Never')"),
      { code: "22023", hint: null },
    );
  });
});

test(
  "a case in full: its content, its reports and reporters, its history, its author",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const long = "x".repeat(600);
      const post = await review(tx, p.author, long);
      const parent = await comment(tx, post, p.other);
      const reply = await comment(tx, post, p.author, parent);
      const [list] = await tx.query<{ id: string }>(
        "insert into public.game_lists (profile_id, name) values ($1, 'Ten games') returning id",
        [p.author],
      );
      await tx.query(
        `insert into public.game_list_items (list_id, igdb_id, game_slug, position)
         select $1, g, 'game-' || g, g from generate_series(1, 10) g`,
        [list.id],
      );
      await tx.query("update public.profiles set bio = $2 where id = $1", [
        p.author,
        "b".repeat(700),
      ]);

      // The first reporter's record: one resolved, one dismissed, and the
      // one about this review still open.
      await seedReport(tx, p.first, p.other, {
        status: "RESOLVED",
        decidedHoursAgo: 5,
      });
      await seedReport(tx, p.first, p.admin, {
        status: "DISMISSED",
        decidedHoursAgo: 5,
      });
      const fromFirst = await seedReport(tx, p.first, p.author, {
        kind: "REVIEW",
        content: post,
        details: "Copied from elsewhere.",
      });
      const fromSecond = await seedReport(tx, p.second, p.author, {
        kind: "REVIEW",
        content: post,
        reason: "HARASSMENT",
      });
      // A third person reported the review last week and was dismissed.
      const dismissed = await seedReport(tx, p.third, p.author, {
        kind: "REVIEW",
        content: post,
        status: "DISMISSED",
        hoursAgo: 170,
        decidedHoursAgo: 168,
      });
      await seedReport(tx, p.second, p.author, {
        kind: "CONTENT_COMMENT",
        content: reply,
      });
      await seedReport(tx, p.third, p.author, {
        kind: "LIST",
        content: list.id,
      });
      await seedReport(tx, p.third, p.author, { reason: "IMPERSONATION" });

      await tx.become("authenticated", p.moderator);
      await tx.query(
        "select * from public.moderate_reports(array[$1]::uuid[], 'REVIEWING', null, array['OPEN'])",
        [fromFirst],
      );
      // A record with a suspension and its end: one of each, not two
      // suspensions.
      await tx.query(
        "select * from public.moderate_profile($1, 'BAN', 'Cool off.', 3)",
        [p.author],
      );
      await tx.query(
        "select * from public.moderate_profile($1, 'UNBAN', 'Served.', null)",
        [p.author],
      );

      type Detail = {
        case: CaseRow & { target: { body: string; excerpt: string } };
        reports: {
          id: string;
          reason: string;
          details: string | null;
          status: string;
          reviewer: { username: string } | null;
          reporter: { username: string };
          reporter_stats: Record<string, number>;
        }[];
        history: {
          action: string;
          report_id: string | null;
          content: unknown;
        }[];
        author_record: Record<string, unknown>;
        author_other_cases: { case_key: string; open_count: number }[];
      };
      const read = async (key: string) =>
        (
          await tx.query<{ detail: Detail }>(
            "select public.moderation_case($1) as detail",
            [key],
          )
        )[0].detail;

      const detail = await read(`review:${post.toUpperCase()}`);
      assert.deepEqual(Object.keys(detail).sort(), [
        "author_other_cases",
        "author_record",
        "case",
        "history",
        "reports",
      ]);
      assert.equal(detail.case.case_key, `REVIEW:${post}`);
      assert.equal(detail.case.target.body, long, "the whole text");
      assert.equal(detail.case.target.excerpt.length, 500);
      assert.equal("total_count" in detail.case, false);
      // Three reports from three people, two of them waiting.
      assert.deepEqual(
        [
          detail.case.report_count,
          detail.case.reporter_count,
          detail.case.open_count,
        ],
        [3, 3, 2],
      );

      assert.deepEqual(
        detail.reports.map((report) => report.id).sort(),
        [fromFirst, fromSecond, dismissed].sort(),
      );
      assert.equal(
        detail.reports[2].id,
        dismissed,
        "the open reports come first",
      );
      const first = detail.reports.find((report) => report.id === fromFirst);
      assert.equal(first?.details, "Copied from elsewhere.");
      assert.equal(first?.status, "REVIEWING");
      assert.equal(first?.reviewer?.username, "casemod");
      assert.equal(first?.reporter.username, "casereporterone");
      assert.deepEqual(first?.reporter_stats, {
        filed: 3,
        resolved: 1,
        dismissed: 1,
        open: 1,
      });

      assert.deepEqual(
        detail.history.map((line) => [line.action, line.report_id]),
        [["REPORT_REVIEWING", fromFirst]],
      );

      assert.equal(detail.author_record.username, "caseauthor");
      assert.equal(detail.author_record.ban_count, 1);
      assert.equal(detail.author_record.unban_count, 1);
      assert.equal(detail.author_record.warning_count, 0);
      assert.equal(detail.author_record.suspended, false);
      assert.equal(detail.author_record.upheld_90d, 1);
      assert.equal(detail.author_record.open_reports_against, 5);
      assert.deepEqual(
        detail.author_other_cases.map((other) => other.case_key).sort(),
        [
          `CONTENT_COMMENT:${reply}`,
          `LIST:${list.id}`,
          `PROFILE:${p.author}`,
        ].sort(),
      );

      // A reply shows what it answered; a list its first games; a profile
      // its whole bio.
      const onReply = await read(`CONTENT_COMMENT:${reply}`);
      const replyTarget = onReply.case.target as unknown as {
        parent: { id: string; owner: { username: string } };
        posted_on: { kind: string };
      };
      assert.equal(replyTarget.parent.id, parent);
      assert.equal(replyTarget.parent.owner.username, "caseother");
      assert.equal(replyTarget.posted_on.kind, "REVIEW");
      const onList = (await read(`LIST:${list.id}`)).case.target as unknown as {
        item_count: number;
        items: { position: number }[];
      };
      assert.equal(onList.item_count, 10);
      assert.deepEqual(
        onList.items.map((item) => item.position),
        [1, 2, 3, 4, 5, 6, 7, 8],
      );
      const onAccount = await read(`PROFILE:${p.author}`);
      assert.equal(onAccount.case.target.body.length, 700);

      // A removal with no report behind it is still this case's history.
      await tx.query(
        "select public.moderate_post('REVIEW', $1, 'Gone.', null::uuid)",
        [post],
      );
      // (Every line here shares the transaction's timestamp, so only what is
      // there is asserted, not its place.)
      const after = await read(`REVIEW:${post}`);
      assert.deepEqual(after.history.map((line) => line.action).sort(), [
        "REPORT_REVIEWING",
        "REVIEW_REMOVED",
      ]);
      assert.equal(after.case.target.exists, false);

      assert.deepEqual(
        await refusal(tx, "select public.moderation_case($1)", [
          `REVIEW:${crypto.randomUUID()}`,
        ]),
        { code: "P0002", hint: null },
      );
      for (const bad of ["REVIEW", "REVIEW:nope", `POST:${post}`, ""])
        assert.equal(
          (await refusal(tx, "select public.moderation_case($1)", [bad]))?.code,
          "22023",
          bad,
        );
    });
  },
);

test(
  "only staff read cases, and visitors cannot call them at all",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const report = await seedReport(tx, p.first, p.author, {
        reason: "SPAM",
      });
      const key = `PROFILE:${p.author}`;

      // An ordinary account, the reporter included, reads nothing.
      for (const who of [p.first, p.author]) {
        await tx.become("authenticated", who);
        assert.equal((await cases(tx, "case_status => 'ALL'")).length, 0);
        const [{ detail }] = await tx.query<{ detail: unknown }>(
          "select public.moderation_case($1) as detail",
          [key],
        );
        assert.equal(detail, null);
        const [{ overview }] = await tx.query<{ overview: unknown }>(
          "select public.moderation_overview() as overview",
        );
        assert.equal(overview, null);
        assert.equal(
          await tx.attempt(
            "select * from public.moderate_reports(array[$1]::uuid[], 'DISMISSED')",
            [report],
          ),
          "42501",
        );
        for (const call of [
          "select * from public.moderate_profile($1, 'WARN', 'x', null, array[$2]::uuid[])",
        ])
          assert.equal(await tx.attempt(call, [p.author, report]), "42501");
      }

      await tx.become("anon");
      for (const call of [
        "select * from public.moderation_cases()",
        "select public.moderation_case('PROFILE:00000000-0000-0000-0000-000000000000')",
        "select public.moderation_overview()",
        "select * from public.moderate_reports(array[gen_random_uuid()], 'DISMISSED')",
      ])
        assert.equal(await tx.attempt(call), "42501", call);

      // The helpers behind them are nobody's to call.
      await tx.become("authenticated", p.moderator);
      for (const call of [
        "select * from private.moderation_case_index('ALL', null, null, null, null, null)",
        "select private.moderation_case_target('PROFILE', null, gen_random_uuid())",
        "select private.resolve_case_reports(array[]::uuid[], null, gen_random_uuid(), null, null, 'X', null, false)",
      ])
        assert.equal(await tx.attempt(call), "42501", call);

      await asSuperuser(tx);
      const [row] = await tx.query<{ status: string }>(
        "select status::text from public.reports where id = $1",
        [report],
      );
      assert.equal(row.status, "OPEN");
    });
  },
);

test(
  "one decision over many reports: each answered on its own, at most 100",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const post = await review(tx, p.author);
      const fresh = await seedReport(tx, p.first, p.author, {
        kind: "REVIEW",
        content: post,
      });
      const decided = await seedReport(tx, p.second, p.author, {
        kind: "REVIEW",
        content: post,
      });
      const aboutStaff = await seedReport(tx, p.first, p.colleague);
      const aboutMe = await seedReport(tx, p.first, p.moderator);
      const missing = crypto.randomUUID();

      await tx.become("authenticated", p.colleague);
      await tx.query(
        "select public.moderate_report($1, 'RESOLVED', null, 'OPEN')",
        [decided],
      );

      await tx.become("authenticated", p.moderator);
      const ids = [fresh, decided, aboutStaff, aboutMe, missing];
      const rows = await tx.query<{
        report_id: string;
        ok: boolean;
        code: string | null;
        current_status: string | null;
      }>(
        "select * from public.moderate_reports($1::uuid[], 'DISMISSED', 'Not a problem.', $2::text[])",
        [ids, ["OPEN", "OPEN", "OPEN", "OPEN", "OPEN"]],
      );
      assert.deepEqual(
        rows.map((row) => row.report_id),
        [...ids].sort(),
        "answered in id order",
      );
      const outcome = Object.fromEntries(
        rows.map((row) => [
          row.report_id,
          [row.ok, row.code, row.current_status],
        ]),
      );
      assert.deepEqual(outcome[fresh], [true, null, "DISMISSED"]);
      assert.deepEqual(outcome[decided], [false, "55006", "RESOLVED"]);
      assert.deepEqual(outcome[aboutStaff], [false, "42501", null]);
      assert.deepEqual(outcome[aboutMe], [false, "22023", null]);
      assert.deepEqual(outcome[missing], [false, "P0002", null]);

      await asSuperuser(tx);
      const states = Object.fromEntries(
        (
          await tx.query<{
            id: string;
            status: string;
            moderator_note: string | null;
          }>(
            "select id, status::text, moderator_note from public.reports where id = any($1::uuid[])",
            [ids],
          )
        ).map((row) => [row.id, [row.status, row.moderator_note]]),
      );
      assert.deepEqual(states[fresh], ["DISMISSED", "Not a problem."]);
      assert.deepEqual(states[decided], ["RESOLVED", null], "not overridden");
      assert.deepEqual(states[aboutStaff], ["OPEN", null]);
      assert.deepEqual(states[aboutMe], ["OPEN", null]);

      // An admin decides both: the report about a moderator, and the one
      // about the moderator who could not decide it.
      await tx.become("authenticated", p.admin);
      const adminRows = await tx.query<{ ok: boolean }>(
        "select * from public.moderate_reports($1::uuid[], 'RESOLVED')",
        [[aboutStaff, aboutMe]],
      );
      assert.deepEqual(
        adminRows.map((row) => row.ok),
        [true, true],
      );

      // Refused as a whole, before anything is decided.
      await asSuperuser(tx);
      await tx.query(
        `insert into public.reports (reporter_id, target_profile_id, content_type, content_id, reason)
         select $1, $2, 'REVIEW', gen_random_uuid(), 'SPAM' from generate_series(1, 101)`,
        [p.third, p.author],
      );
      const [{ hundred }] = await tx.query<{ hundred: string[] }>(
        `select array_agg(id order by id) as hundred from public.reports
          where reporter_id = $1 and status = 'OPEN'`,
        [p.third],
      );
      await tx.become("authenticated", p.moderator);
      for (const [sql, values] of [
        [
          "select * from public.moderate_reports($1::uuid[], 'DISMISSED')",
          [hundred],
        ],
        [
          "select * from public.moderate_reports('{}'::uuid[], 'DISMISSED')",
          [],
        ],
        ["select * from public.moderate_reports(null, 'DISMISSED')", []],
        [
          "select * from public.moderate_reports($1::uuid[], 'DISMISSED', null, array['OPEN'])",
          [hundred.slice(0, 2)],
        ],
        [
          "select * from public.moderate_reports($1::uuid[], 'CLOSED')",
          [hundred.slice(0, 2)],
        ],
        [
          "select * from public.moderate_reports($1::uuid[], 'DISMISSED', null, array['OPEN', 'LOST'])",
          [hundred.slice(0, 2)],
        ],
        [
          "select * from public.moderate_reports($1::uuid[], 'DISMISSED', repeat('n', 1001))",
          [hundred.slice(0, 2)],
        ],
      ] as [string, unknown[]][])
        assert.equal(await tx.attempt(sql, values), "22023", sql);
      await asSuperuser(tx);
      const [{ open }] = await tx.query<{ open: number }>(
        "select count(*)::int as open from public.reports where reporter_id = $1 and status = 'OPEN'",
        [p.third],
      );
      assert.equal(open, 101, "a refused call decided nothing");

      // A hundred is a page of cases, and fits.
      await tx.become("authenticated", p.moderator);
      const done = await tx.query<{ ok: boolean }>(
        "select * from public.moderate_reports($1::uuid[], 'DISMISSED')",
        [hundred.slice(0, 100)],
      );
      assert.equal(done.length, 100);
      assert.ok(done.every((row) => row.ok));
    });
  },
);

test(
  "a whole case is taken, resolved and undone with its own statuses",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const post = await review(tx, p.author);
      for (const reporter of [p.first, p.second, p.third])
        await seedReport(tx, reporter, p.author, {
          kind: "REVIEW",
          content: post,
        });

      await tx.become("authenticated", p.moderator);
      const row = async () =>
        (
          await cases(tx, "case_status => 'ALL', case_keys => array[$1]", [
            `REVIEW:${post}`,
          ])
        )[0];
      const decide = async (status: string, expected: string[] | null) => {
        const current = await row();
        return tx.query<{ ok: boolean }>(
          "select * from public.moderate_reports($1::uuid[], $2, 'Spam wave', $3::text[])",
          [current.report_ids, status, expected ?? current.report_statuses],
        );
      };

      assert.ok((await decide("REVIEWING", null)).every((r) => r.ok));
      assert.equal((await row()).status, "REVIEWING");
      assert.ok((await decide("RESOLVED", null)).every((r) => r.ok));
      const closed = await row();
      assert.equal(closed.status, "RESOLVED");
      assert.equal(closed.report_ids.length, 3);
      // The undo names the status it undoes.
      assert.ok(
        (await decide("REVIEWING", ["RESOLVED", "RESOLVED", "RESOLVED"])).every(
          (r) => r.ok,
        ),
      );
      const reopened = await row();
      assert.equal(reopened.status, "REVIEWING");
      assert.equal(reopened.open_count, 3);
      assert.equal(reopened.claimed_by_me, true);
    });
  },
);

/**
 * "Devolver a fila" released a report that another moderator had taken over
 * since the page loaded: the decision checked the status (still REVIEWING,
 * as the page expected) and not who held it. A release gives back the
 * caller's own claim only, through the bulk decision and the single one.
 */
test(
  "a release gives back only one's own claim, and undo still works",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const post = await review(tx, p.author);
      const [mine, takenOver, orphaned] = [
        await seedReport(tx, p.first, p.author, {
          kind: "REVIEW",
          content: post,
        }),
        await seedReport(tx, p.second, p.author, {
          kind: "REVIEW",
          content: post,
        }),
        await seedReport(tx, p.third, p.author, {
          kind: "REVIEW",
          content: post,
        }),
      ];
      type Outcome = {
        ok: boolean;
        code: string | null;
        current_status: string | null;
      };
      const bulk = async (
        ids: string[],
        status: string,
        expected: string[],
      ) => {
        const rows = await tx.query<Outcome>(
          "select ok, code, current_status from public.moderate_reports($1::uuid[], $2, null, $3::text[])",
          [ids, status, expected],
        );
        return rows.map((row) => [row.ok, row.code, row.current_status]);
      };
      const holder = async (id: string) => {
        await asSuperuser(tx);
        const [row] = await tx.query<{
          status: string;
          reviewed_by: string | null;
        }>(
          "select status::text, reviewed_by from public.reports where id = $1",
          [id],
        );
        return row;
      };
      const released = async (id: string, by: string) => {
        await asSuperuser(tx);
        const [row] = await tx.query<{ n: number }>(
          `select count(*)::int as n from public.moderation_actions
            where report_id = $1 and moderator_id = $2 and action = 'REPORT_RELEASED'`,
          [id, by],
        );
        return row.n;
      };

      await tx.become("authenticated", p.moderator);
      assert.deepEqual(
        await bulk([mine, takenOver, orphaned], "REVIEWING", [
          "OPEN",
          "OPEN",
          "OPEN",
        ]),
        [
          [true, null, "REVIEWING"],
          [true, null, "REVIEWING"],
          [true, null, "REVIEWING"],
        ],
      );

      // My own claim goes back to the queue.
      assert.deepEqual(await bulk([mine], "OPEN", ["REVIEWING"]), [
        [true, null, "OPEN"],
      ]);
      assert.deepEqual(await holder(mine), {
        status: "OPEN",
        reviewed_by: null,
      });
      assert.equal(await released(mine, p.moderator), 1);

      // A colleague takes one over; my page still shows it as mine.
      await tx.become("authenticated", p.colleague);
      assert.deepEqual(await bulk([takenOver], "REVIEWING", ["REVIEWING"]), [
        [true, null, "REVIEWING"],
      ]);
      await tx.become("authenticated", p.moderator);
      assert.deepEqual(await bulk([takenOver], "OPEN", ["REVIEWING"]), [
        [false, "55006", "REVIEWING"],
      ]);
      await tx.become("authenticated", p.moderator);
      assert.deepEqual(
        await refusal(
          tx,
          "select public.moderate_report($1, 'OPEN', null, 'REVIEWING')",
          [takenOver],
        ),
        { code: "55006", hint: "REVIEWING" },
        "the single decision holds it too",
      );
      assert.deepEqual(
        await refusal(tx, "select public.moderate_report($1, 'OPEN')", [
          takenOver,
        ]),
        { code: "55006", hint: "REVIEWING" },
        "with or without an expected status",
      );
      // An admin cannot release it either; taking it over is the way.
      await tx.become("authenticated", p.admin);
      assert.deepEqual(await bulk([takenOver], "OPEN", ["REVIEWING"]), [
        [false, "55006", "REVIEWING"],
      ]);
      assert.deepEqual(await holder(takenOver), {
        status: "REVIEWING",
        reviewed_by: p.colleague,
      });
      assert.equal(await released(takenOver, p.moderator), 0);
      assert.equal(await released(takenOver, p.admin), 0);
      // Its holder can.
      await tx.become("authenticated", p.colleague);
      assert.deepEqual(await bulk([takenOver], "OPEN", ["REVIEWING"]), [
        [true, null, "OPEN"],
      ]);

      // A claim whose holder's account is gone protects nobody.
      await asSuperuser(tx);
      await tx.query(
        "update public.reports set reviewed_by = null where id = $1",
        [orphaned],
      );
      await tx.become("authenticated", p.colleague);
      assert.deepEqual(await bulk([orphaned], "OPEN", ["REVIEWING"]), [
        [true, null, "OPEN"],
      ]);

      // Undo: I decide a report a colleague had taken, undo it, and the
      // reopened report is mine to give back.
      await tx.become("authenticated", p.colleague);
      assert.deepEqual(await bulk([orphaned], "REVIEWING", ["OPEN"]), [
        [true, null, "REVIEWING"],
      ]);
      await tx.become("authenticated", p.moderator);
      assert.deepEqual(await bulk([orphaned], "RESOLVED", ["REVIEWING"]), [
        [true, null, "RESOLVED"],
      ]);
      assert.deepEqual(await bulk([orphaned], "REVIEWING", ["RESOLVED"]), [
        [true, null, "REVIEWING"],
      ]);
      assert.deepEqual(await holder(orphaned), {
        status: "REVIEWING",
        reviewed_by: p.moderator,
      });
      await tx.become("authenticated", p.moderator);
      assert.deepEqual(await bulk([orphaned], "OPEN", ["REVIEWING"]), [
        [true, null, "OPEN"],
      ]);
      // The single undo, as the console sends it, too.
      await tx.query(
        "select public.moderate_report($1, 'DISMISSED', null, 'OPEN')",
        [mine],
      );
      await tx.query(
        "select public.moderate_report($1, 'REVIEWING', null, 'DISMISSED')",
        [mine],
      );
      assert.deepEqual(await holder(mine), {
        status: "REVIEWING",
        reviewed_by: p.moderator,
      });
    });
  },
);

test(
  "a warning or a suspension from a case resolves the reports it names, or nothing happens",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const post = await review(tx, p.author);
      const named = [
        await seedReport(tx, p.first, p.author, {
          kind: "REVIEW",
          content: post,
        }),
        await seedReport(tx, p.second, p.author, {
          kind: "REVIEW",
          content: post,
        }),
        await seedReport(tx, p.third, p.author, {
          kind: "REVIEW",
          content: post,
        }),
      ];
      const onAccount = await seedReport(tx, p.first, p.author, {
        reason: "HARASSMENT",
      });
      const aboutOther = await seedReport(tx, p.second, p.other);
      const staffReport = await seedReport(tx, p.third, p.admin);

      // A colleague took one; another was dismissed before the warning.
      await tx.become("authenticated", p.colleague);
      await tx.query(
        "select * from public.moderate_reports(array[$1]::uuid[], 'REVIEWING', null, array['OPEN'])",
        [named[2]],
      );
      await tx.query(
        "select public.moderate_report($1, 'DISMISSED', null, 'OPEN')",
        [named[1]],
      );

      const counts = async () => {
        await asSuperuser(tx);
        const [row] = await tx.query<{
          warnings: number;
          infractions: number;
          lines: number;
        }>(
          `select
             (select count(*)::int from public.moderation_actions
               where target_profile_id = $1 and action = 'USER_WARNED') as warnings,
             (select count(*)::int from public.profile_infractions where profile_id = $1) as infractions,
             (select count(*)::int from public.moderation_actions) as lines`,
          [p.author],
        );
        return row;
      };
      const before = await counts();

      // Atomic: one report about somebody else and the warning is not given.
      await tx.become("authenticated", p.moderator);
      assert.equal(
        await tx.attempt(
          "select * from public.moderate_profile($1, 'WARN', 'Be civil.', null, $2::uuid[])",
          [p.author, [onAccount, aboutOther]],
        ),
        "22023",
      );
      // Only a warning or a suspension answers reports.
      assert.equal(
        await tx.attempt(
          "select * from public.moderate_profile($1, 'VERIFY', null, null, $2::uuid[])",
          [p.author, [onAccount]],
        ),
        "22023",
      );
      // A moderator still cannot warn staff, reports or not.
      assert.equal(
        await tx.attempt(
          "select * from public.moderate_profile($1, 'WARN', 'x', null, $2::uuid[])",
          [p.admin, [staffReport]],
        ),
        "42501",
      );
      assert.deepEqual(
        await counts(),
        before,
        "a refused warning left a trace",
      );

      await tx.become("authenticated", p.moderator);
      const [result] = await tx.query<{ banned: boolean }>(
        "select * from public.moderate_profile($1, 'WARN', 'Be civil.', null, $2::uuid[])",
        [p.author, named],
      );
      assert.equal(result.banned, false);

      await asSuperuser(tx);
      const reports = Object.fromEntries(
        (
          await tx.query<{
            id: string;
            status: string;
            reviewed_by: string | null;
            decided_by: string | null;
            moderator_note: string | null;
          }>(
            `select id, status::text, reviewed_by, decided_by, moderator_note
               from public.reports where id = any($1::uuid[])`,
            [[...named, onAccount]],
          )
        ).map((row) => [row.id, row]),
      );
      assert.deepEqual(
        [
          reports[named[0]].status,
          reports[named[0]].decided_by,
          reports[named[0]].moderator_note,
        ],
        ["RESOLVED", p.moderator, "Be civil."],
      );
      assert.equal(
        reports[named[1]].status,
        "DISMISSED",
        "a decided report stays decided",
      );
      assert.deepEqual(
        [
          reports[named[2]].status,
          reports[named[2]].reviewed_by,
          reports[named[2]].decided_by,
        ],
        ["RESOLVED", p.colleague, p.moderator],
        "who took it is kept",
      );
      assert.equal(
        reports[onAccount].status,
        "OPEN",
        "a report not named stays open",
      );

      const [warning] = await tx.query<{
        id: string;
        report_id: string;
        report_ids: string[];
      }>(
        `select id, report_id, metadata -> 'report_ids' as report_ids
           from public.moderation_actions
          where target_profile_id = $1 and action = 'USER_WARNED'`,
        [p.author],
      );
      const resolvedNow = [named[0], named[2]].sort();
      assert.deepEqual([...warning.report_ids].sort(), resolvedNow);
      assert.ok(
        resolvedNow.includes(warning.report_id),
        "the warning links a report",
      );
      const lines = await tx.query<{
        report_id: string;
        by: string;
        action_id: string;
      }>(
        `select report_id, metadata ->> 'by' as by, metadata ->> 'action_id' as action_id
           from public.moderation_actions
          where action = 'REPORT_RESOLVED' and report_id = any($1::uuid[])
          order by report_id`,
        [named],
      );
      assert.deepEqual(
        lines.map((line) => [line.report_id, line.by, line.action_id]),
        resolvedNow.map((id) => [id, "USER_WARNED", warning.id]),
      );

      // A suspension from the account's case resolves it the same way.
      await tx.become("authenticated", p.moderator);
      await tx.query(
        "select * from public.moderate_profile($1, 'BAN', 'Cool off.', 3, array[$2]::uuid[])",
        [p.author, onAccount],
      );
      await asSuperuser(tx);
      const [ban] = await tx.query<{ status: string; linked: string }>(
        `select (select status::text from public.reports where id = $2) as status,
                (select report_id::text from public.moderation_actions
                  where target_profile_id = $1 and action = 'USER_BANNED') as linked`,
        [p.author, onAccount],
      );
      assert.deepEqual(ban, { status: "RESOLVED", linked: onAccount });
    });
  },
);

test(
  "a removal or a spoiler mark from a case resolves the reports it names, or nothing happens",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const post = await review(tx, p.author);
      const otherPost = await review(tx, p.author);
      const reply = await comment(tx, post, p.author);
      const onReply = [
        await seedReport(tx, p.first, p.author, {
          kind: "CONTENT_COMMENT",
          content: reply,
        }),
        await seedReport(tx, p.second, p.author, {
          kind: "CONTENT_COMMENT",
          content: reply,
        }),
      ];
      const onPost = [
        await seedReport(tx, p.first, p.author, {
          kind: "REVIEW",
          content: post,
        }),
        await seedReport(tx, p.second, p.author, {
          kind: "REVIEW",
          content: post,
        }),
      ];
      const onAccount = await seedReport(tx, p.third, p.author, {
        reason: "HARASSMENT",
      });
      const onOtherPost = await seedReport(tx, p.third, p.author, {
        kind: "REVIEW",
        content: otherPost,
      });

      await tx.become("authenticated", p.moderator);
      // A report about another post of the same author is not this removal's
      // to answer, and the post stays.
      assert.equal(
        await tx.attempt(
          "select public.moderate_post('REVIEW', $1, 'Spam.', null, $2::uuid[])",
          [post, [...onPost, onOtherPost]],
        ),
        "22023",
      );
      await asSuperuser(tx);
      assert.equal(
        (await tx.query("select 1 from public.reviews where id = $1", [post]))
          .length,
        1,
      );

      // The comment and both its reports, in one call.
      await tx.become("authenticated", p.moderator);
      const [{ removed }] = await tx.query<{ removed: boolean }>(
        "select public.moderate_content_comment($1, 'Abuse.', null, $2::uuid[]) as removed",
        [reply, onReply],
      );
      assert.equal(removed, true);
      // Removing it again changes nothing but still answers what it names.
      await asSuperuser(tx);
      const late = await seedReport(tx, p.third, p.author, {
        kind: "CONTENT_COMMENT",
        content: reply,
      });
      await tx.become("authenticated", p.moderator);
      const [{ again }] = await tx.query<{ again: boolean }>(
        "select public.moderate_content_comment($1, 'Abuse.', $2, null) as again",
        [reply, late],
      );
      assert.equal(again, false);

      // The review, with its reports and the account report about its author.
      const [{ gone }] = await tx.query<{ gone: boolean }>(
        "select public.moderate_post('REVIEW', $1, 'Spam.', $2, $3::uuid[]) as gone",
        [post, onPost[1], [onPost[0], onAccount]],
      );
      assert.equal(gone, true);

      await asSuperuser(tx);
      const statuses = Object.fromEntries(
        (
          await tx.query<{ id: string; status: string }>(
            "select id, status::text from public.reports where id = any($1::uuid[])",
            [[...onReply, ...onPost, onAccount, onOtherPost, late]],
          )
        ).map((row) => [row.id, row.status]),
      );
      for (const id of [...onReply, ...onPost, onAccount, late])
        assert.equal(statuses[id], "RESOLVED", id);
      assert.equal(statuses[onOtherPost], "OPEN");

      const [removal] = await tx.query<{
        report_id: string;
        report_ids: string[];
      }>(
        `select report_id, metadata -> 'report_ids' as report_ids
           from public.moderation_actions where action = 'REVIEW_REMOVED'
            and metadata ->> 'content_id' = $1`,
        [post],
      );
      assert.equal(removal.report_id, onPost[1], "the lead report is the link");
      assert.deepEqual(
        [...removal.report_ids].sort(),
        [onPost[0], onPost[1], onAccount].sort(),
      );
      const [unchanged] = await tx.query<{ flag: string }>(
        `select metadata ->> 'content_unchanged' as flag from public.moderation_actions
          where action = 'REPORT_RESOLVED' and report_id = $1`,
        [late],
      );
      assert.equal(unchanged.flag, "true");

      // A spoiler mark and a screenshot removal take the list too.
      const [shot] = await tx.query<{ id: string }>(
        `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url)
         values ($1, 4501, 'case-game', 1920, 1080, 'https://cdn.imgchest.com/files/case.webp') returning id`,
        [p.author],
      );
      const marked = await review(tx, p.author);
      const onShot = await seedReport(tx, p.first, p.author, {
        kind: "SCREENSHOT",
        content: shot.id,
      });
      const onMarked = await seedReport(tx, p.first, p.author, {
        kind: "REVIEW",
        content: marked,
        reason: "SPOILER",
      });
      await tx.become("authenticated", p.moderator);
      await tx.query(
        "select public.moderate_screenshot($1, null, null, array[$2]::uuid[])",
        [shot.id, onShot],
      );
      await tx.query(
        "select public.moderate_spoiler('REVIEW', $1, true, null, null, array[$2]::uuid[])",
        [marked, onMarked],
      );
      await asSuperuser(tx);
      const [rest] = await tx.query<{ shot: string; mark: string }>(
        `select (select status::text from public.reports where id = $1) as shot,
                (select status::text from public.reports where id = $2) as mark`,
        [onShot, onMarked],
      );
      assert.deepEqual(rest, { shot: "RESOLVED", mark: "RESOLVED" });
    });
  },
);

test(
  "the build running during a deploy calls every old signature as before",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const post = await review(tx, p.author);
      const list = await review(tx, p.author);
      const reply = await comment(tx, post, p.author);
      const [wall] = await tx.query<{ id: string }>(
        "insert into public.profile_comments (profile_id, author_id, body) values ($1, $2, 'wall') returning id",
        [p.other, p.author],
      );
      const [shot] = await tx.query<{ id: string }>(
        `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url)
         values ($1, 4501, 'case-game', 1920, 1080, 'https://cdn.imgchest.com/files/old.webp') returning id`,
        [p.author],
      );
      const first = await seedReport(tx, p.first, p.author, {
        kind: "REVIEW",
        content: post,
      });
      const second = await seedReport(tx, p.second, p.author, {
        kind: "REVIEW",
        content: post,
      });

      await tx.become("authenticated", p.moderator);
      // As the previous build sends them: named arguments, untyped values
      // where it sends no cast. None may be ambiguous (42725) or reach the
      // new overloads.
      await tx.query(
        "select public.moderate_profile(target_profile=>$1::uuid,moderation_action=>$2,reason=>$3,duration_days=>$4::int)",
        [p.author, "WARN", "Old build.", null],
      );
      await tx.query(
        "select public.moderate_report(target_report=>$1::uuid,next_status=>$2::text,note=>$3,expected_status=>$4::text)",
        [first, "REVIEWING", null, "OPEN"],
      );
      await tx.query(
        "select public.moderate_spoiler(post_kind=>$1,target_post=>$2::uuid,spoilers=>$3::boolean,reason=>$4,target_report=>$5::uuid) as value",
        ["REVIEW", list, true, null, null],
      );
      await tx.query(
        "select public.moderate_profile_comment(target_comment=>$1::uuid,reason=>$2,target_report=>$3::uuid) as value",
        [wall.id, null, null],
      );
      await tx.query(
        "select public.moderate_screenshot(target_screenshot=>$1::uuid,reason=>$2,target_report=>$3::uuid) as value",
        [shot.id, null, null],
      );
      await tx.query(
        "select public.moderate_content_comment(target_comment=>$1::uuid,reason=>$2,target_report=>$3::uuid) as value",
        [reply, null, null],
      );
      // And positionally, as the tests and scripts do, with untyped values.
      for (const [sql, values] of [
        ["select * from public.moderate_profile($1, $2)", [p.author, "VERIFY"]],
        [
          "select * from public.moderate_profile($1, $2, $3, $4)",
          [p.author, "UNVERIFY", null, null],
        ],
        [
          "select public.moderate_content_comment($1, $2, $3)",
          [reply, null, null],
        ],
        [
          "select public.moderate_profile_comment($1, $2, $3)",
          [wall.id, null, null],
        ],
        [
          "select public.moderate_screenshot($1, $2, $3)",
          [shot.id, null, null],
        ],
        [
          "select public.moderate_spoiler($1, $2, $3, $4, $5)",
          ["REVIEW", list, false, null, null],
        ],
        [
          "select public.moderate_post($1, $2, $3, $4)",
          ["REVIEW", list, null, null],
        ],
      ] as [string, unknown[]][])
        assert.equal(await tx.attempt(sql, values), null, sql);
      // Last, since removing the review takes the comment under it along.
      await tx.query(
        "select public.moderate_post(post_kind=>$1,target_post=>$2::uuid,reason=>$3,target_report=>$4::uuid) as value",
        ["REVIEW", post, "Old build.", second],
      );
      // The readers it uses are untouched.
      for (const sql of [
        "select * from public.moderation_reports()",
        "select * from public.moderation_reports('ALL', null, null, null, 12, 0, false, null)",
        "select * from public.moderation_report_counts()",
        "select * from public.moderation_account_record($1)",
      ])
        assert.equal(
          await tx.attempt(sql, sql.includes("$1") ? [p.author] : []),
          null,
          sql,
        );

      // Today's behaviour: the old warning answered no report, the old
      // removal answered only the one it named, and its line names it.
      await asSuperuser(tx);
      const [state] = await tx.query<{
        first: string;
        second: string;
        warned_link: string | null;
      }>(
        `select (select status::text from public.reports where id = $1) as first,
                (select status::text from public.reports where id = $2) as second,
                (select report_id::text from public.moderation_actions
                  where target_profile_id = $3 and action = 'USER_WARNED') as warned_link`,
        [first, second, p.author],
      );
      assert.deepEqual(state, {
        first: "REVIEWING",
        second: "RESOLVED",
        warned_link: null,
      });
    });
  },
);

/**
 * A crowd: 130 people report one review, a moderator takes 40 of the reports
 * and then warns the author from the case. Every move writes one line per
 * report in the same instant, and the history used to send the newest 50 of
 * them in an order that fell to random ids, so the console could say "50
 * resolved" and rarely showed the warning. Folded, the case reads as three
 * lines, in a fixed order, that account for every report.
 */
test(
  "a case of 130 reports warned at once: the warning and every resolution are in its history",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const p = await people(tx);
      const post = await review(tx, p.author);
      const crowd = (
        await tx.query<{ id: string }>(
          `insert into uloggd_auth."user" (id, name, email, email_verified)
           select gen_random_uuid(), '', 'case-crowd-' || g || '-' || gen_random_uuid() || '@uloggd.invalid', true
             from generate_series(1, 130) g
           returning id`,
        )
      ).map((row) => row.id);
      await tx.query(
        `insert into public.reports (reporter_id, target_profile_id, content_type, content_id, reason)
         select reporter, $2, 'REVIEW', $3, 'SPAM' from unnest($1::uuid[]) reporter`,
        [crowd, p.author, post],
      );

      await tx.become("authenticated", p.moderator);
      const key = `REVIEW:${post}`;
      const [open] = await cases(tx, "case_keys => array[$1]", [key]);
      assert.equal(open.open_count, 130);
      assert.equal(open.report_ids.length, 130);
      const taken = open.report_ids.slice(0, 40);
      await tx.query(
        "select * from public.moderate_reports($1::uuid[], 'REVIEWING', null, $2::text[])",
        [taken, taken.map(() => "OPEN")],
      );
      // The warning names the whole case, more than a bulk decision takes.
      await tx.query(
        "select * from public.moderate_profile($1, 'WARN', 'Be civil.', null, $2::uuid[])",
        [p.author, open.report_ids],
      );

      type Line = {
        id: string;
        action: string;
        count: number;
        report_id: string | null;
        report_ids: string[];
        reason: string | null;
        metadata: Record<string, unknown>;
      };
      const read = async () =>
        (
          await tx.query<{ detail: { history: Line[]; case: CaseRow } }>(
            "select public.moderation_case($1) as detail",
            [key],
          )
        )[0].detail;
      const detail = await read();
      assert.deepEqual(
        detail.history.map((line) => [line.action, line.count]),
        [
          ["USER_WARNED", 1],
          ["REPORT_RESOLVED", 130],
          ["REPORT_REVIEWING", 40],
        ],
        "the warning first, then the moves it caused, then by action",
      );
      const [warning, resolved, reviewing] = detail.history;
      assert.equal(warning.reason, "Be civil.");
      assert.equal(warning.report_ids.length, 1);
      assert.equal(warning.report_id, warning.report_ids[0]);
      assert.equal((warning.metadata.report_ids as string[]).length, 130);
      assert.deepEqual(
        [...resolved.report_ids].sort(),
        [...open.report_ids].sort(),
        "every resolution is accounted for",
      );
      assert.equal(resolved.report_id, resolved.report_ids[0]);
      assert.equal(resolved.metadata.by, "USER_WARNED");
      assert.equal(resolved.metadata.action_id, warning.id);
      assert.equal(
        "from" in resolved.metadata,
        false,
        "40 were taken and 90 were not: no single `from`",
      );
      assert.deepEqual([...reviewing.report_ids].sort(), [...taken].sort());
      assert.equal(reviewing.metadata.from, "OPEN");
      // The same answer every time.
      assert.deepEqual((await read()).history, detail.history);

      assert.equal(detail.case.status, "RESOLVED");
      assert.deepEqual(
        [
          detail.case.report_count,
          detail.case.reporter_count,
          detail.case.open_count,
        ],
        [130, 130, 0],
      );

      // A selection is still capped at 100; a case action at 1000.
      assert.equal(
        await tx.attempt(
          "select * from public.moderate_reports($1::uuid[], 'DISMISSED')",
          [open.report_ids],
        ),
        "22023",
      );
      assert.equal(
        await tx.attempt(
          "select * from public.moderate_profile($1, 'WARN', 'x', null, $2::uuid[])",
          [p.author, Array.from({ length: 1001 }, () => crypto.randomUUID())],
        ),
        "22023",
      );
    });
  },
);
