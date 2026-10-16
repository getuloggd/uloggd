import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Client } from "pg";
import {
  DATABASE_URL,
  hasDatabase,
  withRollback,
  type Tx,
} from "./harness.mts";
import {
  act,
  arcadeSettings,
  asSuperuser,
  checkResult,
  freshSlug,
  launch,
  liveGame,
  person,
  refusal,
  refusalDetail,
} from "./arcade-fixtures.mts";
import {
  PASSKEY,
  ageChecks,
  auditLines,
  claim,
  notices,
  staffCheck,
  staffMember,
  timeline,
} from "./arcade-staff-fixtures.mts";
import type { ArcadePublishedItem } from "../../src/features/arcade/contracts";

/** How one kind of hold stands against its daily cap (`report_holds`). */
type CapStanding = {
  used: number;
  cap: number;
  full: boolean;
  room_at: string | null;
  stopped: number;
  stopped_at: string | null;
};
type ReportHoldCaps = {
  mode: string;
  volume: CapStanding;
  child_safety: CapStanding;
};

/**
 * Report holds (db/migrations/0132_arcade_report_holds.sql, arcade.md 10.4):
 * reports that count, weighed by how much the reporter played, their record
 * and the reason, bring a game to a hold the worker applies a few minutes
 * later, under a daily cap per kind; staff put it back. Every account here
 * acts as the role it has in production: reporters through
 * report_arcade_app, the worker as uloggd_backend, staff on a passkey
 * session, the developer through what is granted to them.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const REPORT = "select public.report_arcade_app($1, $2, $3, $4) as id";
const SETTLE = "select * from private.settle_arcade_report_holds(10)";
const MODERATE =
  "select (public.moderate_arcade_app($1, $2, $3, $4, $5::uuid[])).status";
const PUBLISHED = "select public.arcade_published($1, null, 100, $2) as page";

/** Report holds on, with room under both caps unless a test says otherwise. */
const HOLDS_ON = {
  report_hold_mode: "all",
  report_hold_threshold: 3,
  report_hold_window_hours: 24,
  report_hold_daily_cap: 50,
  report_hold_child_safety_daily_cap: 50,
};

/**
 * The caps count every game's holds of the last 24 hours. A browser run
 * may have committed some; inside the test's transaction they move two
 * days back, so the counts are the test's own.
 */
async function quietHolds(tx: Tx) {
  await asSuperuser(tx);
  await tx.query(
    `update public.arcade_app_events set at = at - interval '2 days'
      where kind in ('auto_hidden', 'report_hold_capped') and at > now() - interval '25 hours'`,
  );
}

type Reporter = {
  /** Days since the account was made. */
  days?: number;
  verified?: boolean;
  /** Active seconds of live play of the game in the last 7 days. */
  played?: number;
  /** Earlier reports of theirs that moderation upheld, and dismissed. */
  upheld?: number;
  dismissed?: number;
};

/**
 * A live play of the game by `who`, `seconds` of it active, started an hour
 * ago. Answers its instance; the caller is left as the superuser.
 */
async function playOf(tx: Tx, who: string, slug: string, seconds: number) {
  const record = await launch(tx, who, "live", slug);
  await asSuperuser(tx);
  await tx.query(
    `update public.arcade_plays
        set active_seconds = $2, started_at = now() - interval '1 hour', last_seen_at = now()
      where id = $1`,
    [record.instance_id, seconds],
  );
  return record.instance_id;
}

/**
 * An account that will report the game: 30 days old with a verified email,
 * unless told otherwise, with the play and the record asked for. Answers
 * the account and its play (null without one). The caller is left as the
 * superuser.
 */
async function reporter(
  tx: Tx,
  slug: string,
  {
    days = 30,
    verified = true,
    played = 0,
    upheld = 0,
    dismissed = 0,
  }: Reporter = {},
) {
  const id = await person(tx, 30);
  await tx.query(
    "update public.profiles set created_at = now() - make_interval(days => $2::int) where id = $1",
    [id, days],
  );
  if (!verified)
    await tx.query(
      'update uloggd_auth."user" set email_verified = false where id = $1',
      [id],
    );
  const instance = played > 0 ? await playOf(tx, id, slug, played) : null;
  if (upheld + dismissed > 0) {
    const somebody = await person(tx);
    await tx.query(
      `insert into public.reports (reporter_id, target_profile_id, content_type, reason, status)
       select $1, $2, 'PROFILE', 'SPAM', s.status::public."ReportStatus"
         from (
           select 'RESOLVED' as status from generate_series(1, $3::int)
           union all
           select 'DISMISSED' from generate_series(1, $4::int)
         ) as s`,
      [id, somebody, upheld, dismissed],
    );
  }
  await asSuperuser(tx);
  return { id, instance };
}

/** Reports the game as `who`, from their play when they have one. */
async function report(
  tx: Tx,
  who: { id: string; instance: string | null },
  app: string,
  reason = "SCAM",
) {
  await act(tx, "authenticated", who.id);
  const [{ id }] = await tx.query<{ id: string }>(REPORT, [
    app,
    reason,
    reason === "OTHER" ? "O jogo pede a senha da conta." : null,
    who.instance,
  ]);
  await asSuperuser(tx);
  return id;
}

/** A trusted player's report: played the game, a clean record. */
async function trustedReport(
  tx: Tx,
  game: { app: string; slug: string },
  reason = "SCAM",
) {
  const who = await reporter(tx, game.slug, { played: 60 });
  return { reporter: who.id, report: await report(tx, who, game.app, reason) };
}

type Hold = {
  status: string;
  hidden_reason: string | null;
  kind: string | null;
  due_in: number | null;
  released: boolean;
  touched: boolean;
};

/** The app's hold as the database holds it; `touched` is updated_at = now(). */
async function holdOf(tx: Tx, app: string) {
  await asSuperuser(tx);
  const [row] = await tx.query<Hold>(
    `select status, hidden_reason, report_hold_kind as kind,
            extract(epoch from report_hold_due_at - now())::float8 as due_in,
            report_hold_released_at is not null as released,
            updated_at = now() as touched
       from public.arcade_apps where id = $1`,
    [app],
  );
  return row;
}

/**
 * Runs the worker's step on this game as if its hold had come due: other
 * games' holds are moved an hour on inside the test's transaction, so the
 * ten the step takes are this one. Answers whether it hid this game.
 */
async function settle(tx: Tx, app: string) {
  await asSuperuser(tx);
  await tx.query(
    `update public.arcade_apps
        set report_hold_due_at = case when id = $1 then now() - interval '1 second'
                                      else now() + interval '1 hour' end
      where report_hold_due_at is not null`,
    [app],
  );
  await act(tx, "backend");
  const rows = await tx.query<{ app_id: string; slug: string }>(SETTLE);
  await asSuperuser(tx);
  return rows.some((row) => row.app_id === app);
}

/** Each report's weight towards a hold of the game, by reporter. */
async function weights(tx: Tx, app: string) {
  await asSuperuser(tx);
  const rows = await tx.query<{ reporter_id: string; weight: string }>(
    `select r.reporter_id, private.arcade_report_weight(r, a)::text as weight
       from public.reports r, public.arcade_apps a
      where a.id = $1 and r.content_type = 'ARCADE_APP' and r.content_id = a.id`,
    [app],
  );
  return new Map(rows.map((row) => [row.reporter_id, Number(row.weight)]));
}

/** A live game on a host of its own, for tests that hold several. */
async function game(tx: Tx, slug = freshSlug("hold")) {
  return liveGame(tx, {
    slug,
    url: `https://${freshSlug("hold")}.example.com/play/`,
  });
}

/** The timeline kinds of a game's hold lines, oldest first. */
async function holdLines(tx: Tx, app: string) {
  await asSuperuser(tx);
  return tx.query<{
    kind: string;
    actor_id: string | null;
    metadata: Record<string, unknown>;
  }>(
    `select kind, actor_id, metadata from public.arcade_app_events
      where app_id = $1
        and (kind in ('report_hold_capped', 'report_hold_released', 'restored')
             or (kind = 'auto_hidden' and metadata ->> 'reason' = 'reports'))
      order by at, id`,
    [app],
  );
}

test(
  "report holds stay off until an ADMIN turns them on, and a hold is due a few minutes after the report that reached it",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietHolds(tx);
      const subject = await game(tx);
      await arcadeSettings(tx, { ...HOLDS_ON, report_hold_mode: "off" });
      await tx.query(
        "update public.arcade_apps set updated_at = now() - interval '1 day' where id = $1",
        [subject.app],
      );

      // Off: three trusted reports of a scam hold nothing.
      for (let n = 0; n < 3; n++) await trustedReport(tx, subject);
      assert.deepEqual(await holdOf(tx, subject.app), {
        status: "listed",
        hidden_reason: null,
        kind: null,
        due_in: null,
        released: false,
        touched: false,
      });
      assert.equal(await settle(tx, subject.app), false);

      // On: the next report finds the three before it, and the hold is due
      // one to ten minutes ahead, so its moment does not name the report.
      // Nothing the developer reads moves.
      await arcadeSettings(tx, HOLDS_ON);
      await trustedReport(tx, subject, "SPAM");
      const due = await holdOf(tx, subject.app);
      assert.equal(due.status, "listed");
      assert.equal(due.kind, "volume");
      assert.ok(due.due_in !== null && due.due_in >= 60 && due.due_in <= 600);
      assert.equal(due.touched, false, "the developer reads updated_at");

      // Turned off before the worker looks: the hold is dropped, and the
      // game stays.
      await arcadeSettings(tx, { report_hold_mode: "off" });
      assert.equal(await settle(tx, subject.app), false);
      const dropped = await holdOf(tx, subject.app);
      assert.deepEqual(
        [dropped.status, dropped.due_in, dropped.touched],
        ["listed", null, false],
      );
      assert.deepEqual(await holdLines(tx, subject.app), []);
    });
  },
);

test(
  "a report's weight: who reported, how much they played, their record and the reason",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const subject = await game(tx);
      await arcadeSettings(tx, HOLDS_ON);
      const cases: [string, Reporter, string, number][] = [
        ["a trusted player's scam", { played: 60 }, "SCAM", 1.5],
        ["from the store page", {}, "SCAM", 0.75],
        ["after 29 seconds", { played: 29 }, "SCAM", 0.75],
        ["spam", { played: 60 }, "SPAM", 0.5],
        ["other", { played: 60 }, "OTHER", 0.5],
        ["violence", { played: 60 }, "VIOLENCE", 1],
        ["child safety", { played: 60 }, "CHILD_SAFETY", 1.5],
        ["a good record", { played: 60, upheld: 2 }, "SCAM", 2.25],
        [
          "upheld twice as often as dismissed",
          { played: 60, upheld: 4, dismissed: 2 },
          "SCAM",
          2.25,
        ],
        [
          "dismissed three times, upheld once",
          { played: 60, upheld: 1, dismissed: 3 },
          "SCAM",
          0,
        ],
        [
          "dismissed as often as upheld",
          { played: 60, upheld: 3, dismissed: 3 },
          "SCAM",
          1.5,
        ],
        ["an account of 6 days", { days: 6, played: 60 }, "SCAM", 0],
        ["an email not verified", { verified: false, played: 60 }, "SCAM", 0],
      ];
      const ids = new Map<string, string>();
      for (const [label, who, reason] of cases) {
        const one = await reporter(tx, subject.slug, who);
        await report(tx, one, subject.app, reason);
        ids.set(label, one.id);
      }
      const weighed = await weights(tx, subject.app);
      for (const [label, , , expected] of cases)
        assert.equal(weighed.get(ids.get(label)!), expected, label);

      // A reporter banned since, a report moderation closed, and one older
      // than the window weigh nothing.
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test ban')",
        [ids.get("a trusted player's scam")],
      );
      await tx.query(
        "update public.reports set status = 'DISMISSED' where reporter_id = $1 and content_id = $2",
        [ids.get("violence"), subject.app],
      );
      await tx.query(
        "update public.reports set created_at = now() - interval '25 hours' where reporter_id = $1 and content_id = $2",
        [ids.get("spam"), subject.app],
      );
      const later = await weights(tx, subject.app);
      for (const label of ["a trusted player's scam", "violence", "spam"])
        assert.equal(later.get(ids.get(label)!), 0, label);
      // A play of another game says nothing about this one.
      const other = await game(tx);
      const elsewhere = await reporter(tx, other.slug, { played: 600 });
      await report(tx, { id: elsewhere.id, instance: null }, subject.app);
      assert.equal((await weights(tx, subject.app)).get(elsewhere.id), 0.75);
    });
  },
);

test(
  "a volume hold needs the threshold from two people at least; untrusted reports add nothing",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietHolds(tx);
      await arcadeSettings(tx, { ...HOLDS_ON, report_hold_threshold: 2 });
      // One person alone never holds a game, however much they weigh.
      const alone = await game(tx);
      const strong = await reporter(tx, alone.slug, { played: 60, upheld: 2 });
      await report(tx, strong, alone.app);
      assert.equal((await holdOf(tx, alone.app)).due_in, null);

      // Five new accounts weigh nothing together.
      const brigaded = await game(tx);
      for (let n = 0; n < 5; n++)
        await report(
          tx,
          await reporter(tx, brigaded.slug, { days: 2, played: 60 }),
          brigaded.app,
        );
      assert.equal((await holdOf(tx, brigaded.app)).due_in, null);

      // Store page reports weigh half: a player's scam (1.5) and two from
      // the store page (0.75 each) reach 3.
      await arcadeSettings(tx, { report_hold_threshold: 3 });
      const subject = await game(tx);
      await report(
        tx,
        await reporter(tx, subject.slug, { played: 60 }),
        subject.app,
      );
      await report(tx, await reporter(tx, subject.slug), subject.app);
      assert.equal((await holdOf(tx, subject.app)).due_in, null, "2.25");
      await report(tx, await reporter(tx, subject.slug), subject.app);
      const due = await holdOf(tx, subject.app);
      assert.equal(due.kind, "volume", "3.0");
      assert.ok(due.due_in !== null && due.due_in > 0);

      // A child safety switch alone holds nothing by volume.
      await arcadeSettings(tx, { report_hold_mode: "child_safety" });
      const quiet = await game(tx);
      for (let n = 0; n < 3; n++) await trustedReport(tx, quiet);
      assert.equal((await holdOf(tx, quiet.app)).due_in, null);
    });
  },
);

test(
  "one trusted report of child safety holds the game, and the worker hides it with nobody's name",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietHolds(tx);
      await arcadeSettings(tx, {
        ...HOLDS_ON,
        report_hold_mode: "child_safety",
      });
      const subject = await game(tx);
      // From the store page, or by somebody whose reports were mostly
      // dismissed: not enough on its own.
      await report(
        tx,
        await reporter(tx, subject.slug),
        subject.app,
        "CHILD_SAFETY",
      );
      await report(
        tx,
        await reporter(tx, subject.slug, {
          played: 60,
          upheld: 1,
          dismissed: 3,
        }),
        subject.app,
        "CHILD_SAFETY",
      );
      assert.equal((await holdOf(tx, subject.app)).due_in, null);
      const { reporter: player, report: started } = await trustedReport(
        tx,
        subject,
        "CHILD_SAFETY",
      );
      assert.equal((await holdOf(tx, subject.app)).kind, "child_safety");

      assert.equal(await settle(tx, subject.app), true);
      const held = await holdOf(tx, subject.app);
      assert.deepEqual(
        [held.status, held.hidden_reason, held.kind, held.due_in, held.touched],
        ["hidden", "reports", "child_safety", null, true],
      );
      const [line] = await holdLines(tx, subject.app);
      assert.deepEqual(line, {
        kind: "auto_hidden",
        actor_id: null,
        metadata: {
          reason: "reports",
          hold: "child_safety",
          reporters: 2,
          window_hours: 24,
          top_reason: "CHILD_SAFETY",
          // The report that started it, not the other two, and by id: the
          // line names no account.
          child_safety_reports: [started],
        },
      });
      assert.deepEqual(await notices(tx, subject.owner, subject.app), [
        {
          kind: "arcade_app_hidden",
          actor_id: null,
          target_title: "Pixel Quest",
        },
      ]);
      // Settled once: the next run finds nothing due.
      await act(tx, "backend");
      assert.equal(
        (await tx.query<{ app_id: string }>(SETTLE)).some(
          (row) => row.app_id === subject.app,
        ),
        false,
      );
      // The reporter is in no line the developer could read.
      await asSuperuser(tx);
      const [{ named }] = await tx.query<{ named: boolean }>(
        `select exists (
           select 1 from public.arcade_app_events e
            where e.app_id = $1 and (e.actor_id = $2 or e.metadata::text like '%' || $2::text || '%')
         ) as named`,
        [subject.app, player],
      );
      assert.equal(named, false);

      // Nobody but the worker settles holds.
      for (const role of ["authenticated", "anon"] as const) {
        await act(tx, role, role === "anon" ? null : subject.owner);
        assert.match((await refusal(tx, SETTLE)) ?? "", /^42501/);
      }
    });
  },
);

test(
  "one reporter starts one child safety hold a day, and their next child safety report weighs towards a volume hold only",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietHolds(tx);
      await arcadeSettings(tx, HOLDS_ON);
      const first = await game(tx);
      const second = await game(tx);
      const third = await game(tx);
      // One account the hold trusts (30 days old, a verified email, a clean
      // record) that played all three games.
      const one = await reporter(tx, first.slug, { played: 60 });
      const on = async (subject: { slug: string }) => ({
        id: one.id,
        instance: await playOf(tx, one.id, subject.slug, 60),
      });
      const onSecond = await on(second);
      const onThird = await on(third);

      // Before either hold applies, both games are due for child safety...
      const started = await report(tx, one, first.app, "CHILD_SAFETY");
      await report(tx, onSecond, second.app, "CHILD_SAFETY");
      for (const subject of [first, second]) {
        const due = await holdOf(tx, subject.app);
        assert.equal(due.kind, "child_safety");
        assert.ok(due.due_in !== null);
      }

      // ...and the worker, finding both due in one run, hides the first
      // only. The second's hold is dropped as no longer reached: no cap
      // stopped it, so no line says one did.
      await tx.query(
        `update public.arcade_apps
            set report_hold_due_at = case id
                  when $1 then now() - interval '2 seconds'
                  when $2 then now() - interval '1 second'
                  else now() + interval '1 hour' end
          where report_hold_due_at is not null`,
        [first.app, second.app],
      );
      await act(tx, "backend");
      const hid = await tx.query<{ app_id: string }>(SETTLE);
      assert.deepEqual(
        hid.map((row) => row.app_id),
        [first.app],
      );
      const held = await holdOf(tx, first.app);
      assert.deepEqual(
        [held.status, held.hidden_reason, held.kind],
        ["hidden", "reports", "child_safety"],
      );
      const [line] = await holdLines(tx, first.app);
      assert.equal(line.metadata.hold, "child_safety");
      assert.deepEqual(line.metadata.child_safety_reports, [started]);
      const dropped = await holdOf(tx, second.app);
      assert.deepEqual(
        [dropped.status, dropped.hidden_reason, dropped.due_in],
        ["listed", null, null],
      );
      assert.deepEqual(await holdLines(tx, second.app), []);

      // Staff put the first game back and dismiss the report that started
      // its hold. The reporter stays marked for the day all the same, so a
      // dismissal is no way to start another: the mark reads the line, not
      // whether the report is still open.
      const moderator = await staffMember(tx, { reviewer: false });
      await act(tx, "authenticated", moderator, PASSKEY);
      assert.equal(
        await refusalDetail(tx, MODERATE, [
          first.app,
          "release_hold",
          "denúncia sem fundamento",
          "verificado",
          [started],
        ]),
        null,
      );
      assert.equal((await holdOf(tx, first.app)).status, "listed");
      const [{ status }] = await tx.query<{ status: string }>(
        "select status::text as status from public.reports where id = $1",
        [started],
      );
      assert.equal(status, "DISMISSED");

      // A child safety report after the hold applied, and after its report
      // was dismissed, reaches none at all.
      await report(tx, onThird, third.app, "CHILD_SAFETY");
      assert.equal((await holdOf(tx, third.app)).due_in, null);
      assert.deepEqual(await holdLines(tx, third.app), []);
      // It still weighs as any report does, and with a second person's scam
      // the two reach a volume hold, whose line keeps no reports.
      assert.equal((await weights(tx, third.app)).get(one.id), 1.5);
      await trustedReport(tx, third, "SCAM");
      assert.equal((await holdOf(tx, third.app)).kind, "volume");
      assert.equal(await settle(tx, third.app), true);
      const [volumeLine] = await holdLines(tx, third.app);
      assert.equal(volumeLine.metadata.hold, "volume");
      assert.equal("child_safety_reports" in volumeLine.metadata, false);

      // Somebody else's child safety report holds the second game, and its
      // line keeps that report alone.
      const { report: other } = await trustedReport(tx, second, "CHILD_SAFETY");
      assert.ok((await holdOf(tx, second.app)).due_in !== null);
      assert.equal(await settle(tx, second.app), true);
      const [secondLine] = await holdLines(tx, second.app);
      assert.deepEqual(
        [secondLine.metadata.hold, secondLine.metadata.child_safety_reports],
        ["child_safety", [other]],
      );

      // Two people, two games: both held for child safety.
      for (const subject of [await game(tx), await game(tx)]) {
        await trustedReport(tx, subject, "CHILD_SAFETY");
        assert.equal(await settle(tx, subject.app), true);
        const both = await holdOf(tx, subject.app);
        assert.deepEqual(
          [both.hidden_reason, both.kind],
          ["reports", "child_safety"],
        );
      }

      // A day after their hold, the first reporter can start another.
      await tx.query(
        `update public.arcade_app_events set at = at - interval '25 hours'
          where app_id = $1 and kind = 'auto_hidden'`,
        [first.app],
      );
      const later = await game(tx);
      await report(tx, await on(later), later.app, "CHILD_SAFETY");
      const again = await holdOf(tx, later.app);
      assert.equal(again.kind, "child_safety");
      assert.ok(again.due_in !== null);
    });
  },
);

test(
  "the caps: each kind counts its own holds, and staff are told when one stops a hold",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietHolds(tx);
      await arcadeSettings(tx, {
        ...HOLDS_ON,
        report_hold_daily_cap: 1,
        report_hold_child_safety_daily_cap: 1,
      });
      const volume = async (subject: { app: string; slug: string }) => {
        for (let n = 0; n < 2; n++) await trustedReport(tx, subject);
      };

      // The day's one volume hold.
      const first = await game(tx);
      await volume(first);
      assert.equal(await settle(tx, first.app), true);

      // The next one is stopped at the report: nothing due, a line for
      // staff, once however many reports follow.
      const second = await game(tx);
      await volume(second);
      await trustedReport(tx, second, "SPAM");
      assert.equal((await holdOf(tx, second.app)).due_in, null);
      const capped = await holdLines(tx, second.app);
      assert.deepEqual(capped, [
        {
          kind: "report_hold_capped",
          actor_id: null,
          metadata: {
            holds: ["volume"],
            daily_cap: 1,
            child_safety_daily_cap: 1,
          },
        },
      ]);

      // The volume holds never use up child safety's cap.
      await trustedReport(tx, second, "CHILD_SAFETY");
      assert.equal((await holdOf(tx, second.app)).kind, "child_safety");
      assert.equal(await settle(tx, second.app), true);
      assert.equal((await holdOf(tx, second.app)).hidden_reason, "reports");

      // And child safety's cap is its own too.
      const third = await game(tx);
      await trustedReport(tx, third, "CHILD_SAFETY");
      assert.equal((await holdOf(tx, third.app)).due_in, null);
      assert.deepEqual(
        (await holdLines(tx, third.app)).map((line) => line.metadata.holds),
        [["child_safety"]],
      );

      // Staff learn that auto-hide stopped where they look first, without
      // opening the games: the published page, whatever it lists, and the
      // access view say how each cap stands.
      const moderator = await staffMember(tx, { reviewer: false });
      const admin = await staffMember(tx, { role: "ADMIN", reviewer: false });
      const caps = async () => {
        await act(tx, "authenticated", moderator, PASSKEY);
        const [{ page }] = await tx.query<{
          page: { data: unknown[]; report_holds: ReportHoldCaps };
        }>(PUBLISHED, [freshSlug("nothing"), "all"]);
        assert.deepEqual(page.data, []);
        await act(tx, "authenticated", admin, PASSKEY);
        const [{ overview }] = await tx.query<{
          overview: { report_holds: ReportHoldCaps };
        }>("select public.arcade_access_overview() as overview");
        assert.deepEqual(overview.report_holds, page.report_holds);
        await asSuperuser(tx);
        return page.report_holds;
      };
      await asSuperuser(tx);
      const [{ dayLater, now }] = await tx.query<{
        dayLater: Date;
        now: Date;
      }>(`select now() + interval '24 hours' as "dayLater", now() as now`);
      const full = await caps();
      assert.equal(full.mode, "all");
      for (const kind of ["volume", "child_safety"] as const) {
        const standing = full[kind];
        assert.deepEqual(
          [standing.used, standing.cap, standing.full, standing.stopped],
          [1, 1, true, 1],
          kind,
        );
        // Room again when the day's hold leaves the 24 hours.
        assert.equal(
          new Date(standing.room_at ?? 0).getTime(),
          dayLater.getTime(),
          kind,
        );
        assert.equal(
          new Date(standing.stopped_at ?? 0).getTime(),
          now.getTime(),
          kind,
        );
      }

      // A hold due while the cap had room, settled after another took it,
      // is dropped with its line. One volume hold so far: room for one more.
      await arcadeSettings(tx, { report_hold_daily_cap: 2 });
      const roomy = await caps();
      assert.deepEqual(roomy.volume, {
        used: 1,
        cap: 2,
        full: false,
        room_at: null,
        stopped: 1,
        stopped_at: roomy.volume.stopped_at,
      });
      assert.ok(roomy.volume.stopped_at);
      const fourth = await game(tx);
      const fifth = await game(tx);
      await volume(fourth);
      await volume(fifth);
      assert.equal((await holdOf(tx, fourth.app)).kind, "volume");
      assert.equal((await holdOf(tx, fifth.app)).kind, "volume");
      assert.equal(await settle(tx, fifth.app), true);
      assert.equal(await settle(tx, fourth.app), false);
      const fourthHold = await holdOf(tx, fourth.app);
      assert.deepEqual(
        [fourthHold.status, fourthHold.due_in],
        ["listed", null],
      );
      assert.deepEqual(
        (await holdLines(tx, fourth.app)).map((line) => line.kind),
        ["report_hold_capped"],
      );
      const later = await caps();
      assert.deepEqual(
        [
          later.volume.used,
          later.volume.full,
          later.volume.stopped,
          later.child_safety.stopped,
        ],
        [2, true, 2, 1],
      );

      // Neither the developer's view nor their export says a cap stopped
      // a hold of their game.
      await act(tx, "authenticated", second.owner);
      const [{ view }] = await tx.query<{
        view: { events: { kind: string }[] };
      }>("select public.arcade_owner_view($1) as view", [second.app]);
      assert.equal(
        view.events.some((event) => event.kind === "report_hold_capped"),
        false,
      );
      assert.ok(view.events.some((event) => event.kind === "auto_hidden"));
      const [{ data }] = await tx.query<{
        data: { arcade_apps: { events: { kind: string }[] }[] };
      }>("select public.export_account_data() as data");
      assert.equal(
        data.arcade_apps[0].events.some(
          (event) => event.kind === "report_hold_capped",
        ),
        false,
      );

      // A day later nothing counts any more. A cap of zero is full with no
      // room in sight until it is raised.
      await quietHolds(tx);
      await arcadeSettings(tx, { report_hold_child_safety_daily_cap: 0 });
      const quiet = await caps();
      assert.deepEqual(quiet.child_safety, {
        used: 0,
        cap: 0,
        full: true,
        room_at: null,
        stopped: 0,
        stopped_at: null,
      });
      assert.deepEqual(quiet.volume, {
        used: 0,
        cap: 2,
        full: false,
        room_at: null,
        stopped: 0,
        stopped_at: null,
      });
    });
  },
);

test(
  "a game hidden for reports: off the directory, the store page and launches, closed at its heartbeat; its owner tests it and a reviewer opens it",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietHolds(tx);
      await arcadeSettings(tx, HOLDS_ON);
      const subject = await game(tx);
      const player = await person(tx, 30);
      const running = await launch(tx, player, "live", subject.slug);
      await trustedReport(tx, subject, "CHILD_SAFETY");
      assert.equal(await settle(tx, subject.app), true);

      await act(tx, "anon");
      const [{ page }] = await tx.query<{ page: unknown }>(
        "select public.arcade_app_page($1) as page",
        [subject.slug],
      );
      assert.equal(page, null);
      const [{ directory }] = await tx.query<{
        directory: { data: { slug: string }[] };
      }>("select public.arcade_directory($1, null, 60) as directory", [
        subject.slug,
      ]);
      assert.deepEqual(directory.data, []);
      await act(tx, "authenticated", await person(tx, 30));
      assert.equal(
        await refusal(
          tx,
          "select public.launch_arcade_app('live', $1, 'desktop', 'pt-BR')",
          [subject.slug],
        ),
        "42501 not_playable",
      );
      await act(tx, "authenticated", player);
      const [{ state }] = await tx.query<{
        state: { state: string; close_code: number };
      }>("select public.touch_arcade_play($1, $2, 30) as state", [
        running.instance_id,
        running.frame_id,
      ]);
      assert.deepEqual([state.state, state.close_code], ["closed", 4010]);

      // The owner still tests the game, and a reviewer still plays it.
      const own = await launch(tx, subject.owner, "test", subject.release);
      assert.equal(own.mode, "test");
      const reviewer = await staffMember(tx);
      await claim(tx, reviewer, "rereview", subject.app);
      const review = await launch(
        tx,
        reviewer,
        "review",
        subject.release,
        PASSKEY,
      );
      assert.ok(review.instance_id);

      // A passing re-check does not put it back: only staff do.
      await ageChecks(tx, subject.release);
      await staffCheck(tx, reviewer, subject.app, subject.release, "staff");
      assert.deepEqual(
        [
          (await holdOf(tx, subject.app)).status,
          (await holdOf(tx, subject.app)).hidden_reason,
        ],
        ["hidden", "reports"],
      );
    });
  },
);

test(
  "the developer never sees a hold before it hides the game",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietHolds(tx);
      await arcadeSettings(tx, HOLDS_ON);
      const subject = await game(tx);
      await tx.query(
        "update public.arcade_apps set updated_at = now() - interval '1 day' where id = $1",
        [subject.app],
      );
      const read = async () => {
        await act(tx, "authenticated", subject.owner);
        const [{ view }] = await tx.query<{
          view: {
            status: string;
            hidden_reason: string | null;
            notice: { kind: string; reason: string | null } | null;
            events: { kind: string }[];
          };
        }>("select public.arcade_owner_view($1) as view", [subject.app]);
        const [{ summary }] = await tx.query<{
          summary: {
            status: string;
            hidden_reason: string | null;
            notice: string | null;
          };
        }>("select public.arcade_owner_summary($1) as summary", [subject.app]);
        const [{ data }] = await tx.query<{
          data: { arcade_apps: Record<string, unknown>[] };
        }>("select public.export_account_data() as data");
        return { view, summary, exported: data.arcade_apps[0] };
      };
      const before = await read();

      await trustedReport(tx, subject, "CHILD_SAFETY");
      assert.equal((await holdOf(tx, subject.app)).kind, "child_safety");
      assert.deepEqual(await read(), before, "a due hold changes nothing");
      await act(tx, "authenticated", subject.owner);
      for (const column of [
        "report_hold_due_at",
        "report_hold_kind",
        "report_hold_released_at",
      ]) {
        assert.equal(
          await refusal(
            tx,
            `select ${column} from public.arcade_apps where id = $1`,
            [subject.app],
          ),
          "42501 permission denied for table arcade_apps",
        );
        assert.equal(column in before.exported, false, column);
      }

      // Hidden, the developer is told why.
      assert.equal(await settle(tx, subject.app), true);
      const after = await read();
      assert.deepEqual(
        [
          after.view.status,
          after.view.hidden_reason,
          after.view.notice?.kind,
          after.view.notice?.reason,
        ],
        ["hidden", "reports", "hidden", "reports"],
      );
      assert.deepEqual(
        [
          after.summary.status,
          after.summary.hidden_reason,
          after.summary.notice,
        ],
        ["hidden", "reports", "hidden"],
      );
      assert.equal(after.view.events[0].kind, "auto_hidden");
      for (const column of [
        "report_hold_due_at",
        "report_hold_kind",
        "report_hold_released_at",
      ])
        assert.equal(column in after.exported, false, column);
    });
  },
);

test(
  "staff put a game back: a passkey, the reports dismissed, the developer told, and seven days before volume holds it again",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietHolds(tx);
      await arcadeSettings(tx, HOLDS_ON);
      const subject = await game(tx);
      const reports: string[] = [];
      for (let n = 0; n < 3; n++)
        reports.push((await trustedReport(tx, subject)).report);
      assert.equal(await settle(tx, subject.app), true);
      const moderator = await staffMember(tx, { reviewer: false });
      const elsewhere = await game(tx);
      const foreign = (await trustedReport(tx, elsewhere)).report;

      const release = (ids: string[], passkey = true, who = moderator) =>
        act(tx, "authenticated", who, { passkey }).then(() =>
          refusalDetail(tx, MODERATE, [
            subject.app,
            "release_hold",
            "denúncias sem fundamento",
            "verificado",
            ids,
          ]),
        );
      assert.equal(await release([], false), "42501 passkey_required");
      assert.equal(
        await release([], true, await person(tx)),
        "42501 not_reviewer",
      );
      assert.equal(
        await release([reports[0], foreign]),
        "22023 fields_invalid report_ids",
      );
      assert.equal(
        await release(["00000000-0000-0000-0000-000000000000"]),
        "22023 fields_invalid report_ids",
      );
      await act(tx, "authenticated", subject.owner, PASSKEY);
      assert.equal(
        await refusal(tx, MODERATE, [
          subject.app,
          "release_hold",
          null,
          null,
          [],
        ]),
        "42501 not_reviewer",
      );
      await asSuperuser(tx);
      await tx.query(
        "update public.profiles set role = 'MODERATOR' where id = $1",
        [subject.owner],
      );
      await act(tx, "authenticated", subject.owner, PASSKEY);
      assert.equal(
        await refusal(tx, MODERATE, [
          subject.app,
          "release_hold",
          null,
          null,
          [],
        ]),
        "42501 own_app",
      );
      await asSuperuser(tx);
      await tx.query("update public.profiles set role = 'USER' where id = $1", [
        subject.owner,
      ]);

      // Back, with two of the three reports dismissed.
      assert.equal(await release(reports.slice(0, 2)), null);
      const back = await holdOf(tx, subject.app);
      assert.deepEqual(
        [back.status, back.hidden_reason, back.due_in, back.released],
        ["listed", null, null, true],
      );
      const statuses = await tx.query<{ id: string; status: string }>(
        "select id, status::text as status from public.reports where id = any($1::uuid[]) order by id",
        [reports],
      );
      assert.deepEqual(
        new Map(statuses.map((row) => [row.id, row.status])),
        new Map([
          [reports[0], "DISMISSED"],
          [reports[1], "DISMISSED"],
          [reports[2], "OPEN"],
        ]),
      );
      const [{ due_soon }] = await tx.query<{ due_soon: boolean }>(
        "select next_check_at <= now() as due_soon from public.arcade_apps where id = $1",
        [subject.app],
      );
      assert.equal(due_soon, true, "re-checked within the minute");
      const lines = await auditLines(tx, subject.app);
      const restored = lines.find(
        (line) => line.action === "ARCADE_APP_RESTORED",
      );
      assert.equal(restored?.moderator_id, moderator);
      assert.equal(restored?.reason, "denúncias sem fundamento");
      assert.equal(restored?.metadata.release_hold, true);
      assert.equal(restored?.metadata.hold, "volume");
      assert.deepEqual(
        [...(restored?.metadata.report_ids as string[])].sort(),
        reports.slice(0, 2).sort(),
      );
      const dismissed = await tx.query<{ action_id: string }>(
        `select metadata ->> 'action_id' as action_id from public.moderation_actions
          where action = 'REPORT_DISMISSED' and report_id = any($1::uuid[])`,
        [reports],
      );
      assert.equal(dismissed.length, 2);
      assert.deepEqual(
        (await notices(tx, subject.owner, subject.app))
          .map((one) => one.kind)
          .sort(),
        ["arcade_app_hidden", "arcade_app_restored"],
      );
      assert.deepEqual(
        (await holdLines(tx, subject.app)).map((line) => [
          line.kind,
          line.actor_id,
        ]),
        [
          ["auto_hidden", null],
          ["restored", moderator],
        ],
      );
      await act(tx, "authenticated", subject.owner);
      const [{ view }] = await tx.query<{ view: { notice: unknown } }>(
        "select public.arcade_owner_view($1) as view",
        [subject.app],
      );
      assert.equal(view.notice, null);

      // Releasing it again changes nothing and writes nothing.
      const before = (await timeline(tx, subject.app)).length;
      assert.equal(await release([]), null);
      assert.equal((await timeline(tx, subject.app)).length, before);

      // The reports came two minutes ago and the release one (in one
      // transaction every row shares one now()). Those filed before it no
      // longer count, and for seven days new ones by volume hold nothing;
      // a child safety report still does.
      await tx.query(
        "update public.reports set created_at = now() - interval '2 minutes' where content_id = $1",
        [subject.app],
      );
      await tx.query(
        "update public.arcade_apps set report_hold_released_at = now() - interval '1 minute' where id = $1",
        [subject.app],
      );
      const [{ open_weight }] = await tx.query<{ open_weight: string }>(
        `select private.arcade_report_weight(r, a)::text as open_weight
           from public.reports r, public.arcade_apps a
          where r.id = $1 and a.id = $2`,
        [reports[2], subject.app],
      );
      assert.equal(Number(open_weight), 0, "filed before the release");
      for (let n = 0; n < 3; n++) await trustedReport(tx, subject);
      assert.equal((await holdOf(tx, subject.app)).due_in, null, "immune");
      await tx.query(
        "update public.arcade_apps set report_hold_released_at = now() - interval '8 days' where id = $1",
        [subject.app],
      );
      await trustedReport(tx, subject, "SPAM");
      assert.equal((await holdOf(tx, subject.app)).kind, "volume", "8 days on");
      await tx.query(
        "update public.arcade_apps set report_hold_released_at = now() - interval '1 minute', report_hold_due_at = null where id = $1",
        [subject.app],
      );
      await trustedReport(tx, subject, "CHILD_SAFETY");
      assert.equal((await holdOf(tx, subject.app)).kind, "child_safety");

      // A hold only due is dropped before anyone knew: no updated_at, a line
      // for staff only.
      await tx.query(
        "update public.arcade_apps set updated_at = now() - interval '1 day' where id = $1",
        [subject.app],
      );
      assert.equal(await release([]), null);
      const dropped = await holdOf(tx, subject.app);
      assert.deepEqual(
        [dropped.status, dropped.due_in, dropped.touched],
        ["listed", null, false],
      );
      assert.equal(
        (await holdLines(tx, subject.app)).at(-1)?.kind,
        "report_hold_released",
      );
      await act(tx, "authenticated", subject.owner);
      const [{ view: quiet }] = await tx.query<{
        view: { events: { kind: string }[] };
      }>("select public.arcade_owner_view($1) as view", [subject.app]);
      assert.equal(
        quiet.events.some((event) => event.kind === "report_hold_released"),
        false,
      );
    });
  },
);

test(
  "a suspension and a restore drop a hold that is only due",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietHolds(tx);
      await arcadeSettings(tx, HOLDS_ON);
      const subject = await game(tx);
      // Players who will report once the game is down played it before.
      const later = await reporter(tx, subject.slug, { played: 60 });
      await trustedReport(tx, subject, "CHILD_SAFETY");
      assert.equal((await holdOf(tx, subject.app)).kind, "child_safety");
      const moderator = await staffMember(tx, { reviewer: false });
      await act(tx, "authenticated", moderator, PASSKEY);
      await tx.query(MODERATE, [subject.app, "suspend", "golpe", null, []]);
      assert.deepEqual(
        [
          (await holdOf(tx, subject.app)).status,
          (await holdOf(tx, subject.app)).due_in,
        ],
        ["suspended", null],
      );
      // A suspended game is not held, and a restore leaves nothing due.
      await report(tx, later, subject.app, "CHILD_SAFETY");
      assert.equal((await holdOf(tx, subject.app)).due_in, null);
      await tx.query(
        "update public.arcade_apps set report_hold_due_at = now() + interval '5 minutes', report_hold_kind = 'volume' where id = $1",
        [subject.app],
      );
      await act(tx, "authenticated", moderator, PASSKEY);
      await tx.query(MODERATE, [subject.app, "restore", null, null, []]);
      assert.deepEqual(
        [
          (await holdOf(tx, subject.app)).status,
          (await holdOf(tx, subject.app)).due_in,
        ],
        ["listed", null],
      );

      // A game hidden by its failing checks is held too, and stays hidden
      // for reports once its site recovers.
      const failing = await game(tx);
      const player = await reporter(tx, failing.slug, { played: 60 });
      await tx.query(
        "update public.arcade_apps set status = 'hidden', hidden_reason = 'invariant' where id = $1",
        [failing.app],
      );
      await report(tx, player, failing.app, "CHILD_SAFETY");
      assert.equal(await settle(tx, failing.app), true);
      assert.equal((await holdOf(tx, failing.app)).hidden_reason, "reports");
      await ageChecks(tx, failing.release);
      await staffCheck(
        tx,
        moderator,
        failing.app,
        failing.release,
        "staff",
        checkResult(),
      );
      assert.deepEqual(
        [
          (await holdOf(tx, failing.app)).status,
          (await holdOf(tx, failing.app)).hidden_reason,
        ],
        ["hidden", "reports"],
      );
    });
  },
);

test(
  "the published games say each hold and filter by state",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietHolds(tx);
      await arcadeSettings(tx, HOLDS_ON);
      const tag = freshSlug("pub");
      const untouched = await game(tx, freshSlug(tag));
      const reported = await game(tx, freshSlug(tag));
      const due = await game(tx, freshSlug(tag));
      const hidden = await game(tx, freshSlug(tag));
      const suspended = await game(tx, freshSlug(tag));
      await report(tx, await reporter(tx, reported.slug), reported.app, "SPAM");
      await trustedReport(tx, due, "CHILD_SAFETY");
      await trustedReport(tx, hidden, "CHILD_SAFETY");
      await trustedReport(tx, hidden, "SCAM");
      await trustedReport(tx, hidden, "SCAM");
      assert.equal(await settle(tx, hidden.app), true);
      const moderator = await staffMember(tx, { reviewer: false });
      await act(tx, "authenticated", moderator);
      await tx.query(MODERATE, [suspended.app, "suspend", "golpe", null, []]);

      const read = async (state: string) => {
        await act(tx, "authenticated", moderator);
        const [{ page }] = await tx.query<{
          page: { data: ArcadePublishedItem[] };
        }>(PUBLISHED, [tag, state]);
        return page.data;
      };
      const slugsOf = (items: ArcadePublishedItem[]) =>
        new Set(items.map((item) => item.slug));
      const all = await read("all");
      assert.deepEqual(
        slugsOf(all),
        new Set(
          [untouched, reported, due, hidden, suspended].map((one) => one.slug),
        ),
      );
      assert.deepEqual(
        slugsOf(await read("report_hidden")),
        new Set([hidden.slug]),
      );
      assert.deepEqual(
        slugsOf(await read("reported")),
        new Set([reported.slug, due.slug, hidden.slug]),
      );
      assert.deepEqual(
        slugsOf(await read("suspended")),
        new Set([suspended.slug]),
      );

      const item = (slug: string) => all.find((one) => one.slug === slug)!;
      assert.equal(item(untouched.slug).report_hold, null);
      assert.equal(item(reported.slug).report_hold, null);
      const dueHold = item(due.slug).report_hold;
      assert.ok(dueHold?.due_at);
      assert.deepEqual(
        { ...dueHold, due_at: null },
        {
          state: "due",
          kind: "child_safety",
          due_at: null,
          applied_at: null,
          released_at: null,
          reporters: 1,
          window_hours: 24,
          top_reason: "CHILD_SAFETY",
        },
      );
      const applied = item(hidden.slug).report_hold;
      assert.ok(applied?.applied_at);
      assert.deepEqual(
        { ...applied, applied_at: null },
        {
          state: "applied",
          kind: "child_safety",
          due_at: null,
          applied_at: null,
          released_at: null,
          reporters: 3,
          window_hours: 24,
          top_reason: "SCAM",
        },
      );

      // The three arguments of the previous build read every state.
      const [{ page: old }] = await tx.query<{
        page: { data: ArcadePublishedItem[] };
      }>("select public.arcade_published($1, null, 100) as page", [tag]);
      assert.deepEqual(slugsOf(old.data), slugsOf(all));
      const [{ page: unset }] = await tx.query<{
        page: { data: ArcadePublishedItem[] };
      }>(PUBLISHED, [tag, null]);
      assert.deepEqual(slugsOf(unset.data), slugsOf(all));
      assert.equal(
        await refusalDetail(tx, PUBLISHED, [tag, "hidden"]),
        "22023 fields_invalid state",
      );
      await act(tx, "authenticated", untouched.owner);
      assert.equal(
        await refusal(tx, PUBLISHED, [tag, "all"]),
        "42501 not_reviewer",
      );
      await act(tx, "anon");
      assert.match(
        (await refusal(tx, PUBLISHED, [tag, "all"])) ?? "",
        /^42501/,
      );
    });
  },
);

test(
  "the child safety cap is a setting of its own, and lowering a cap needs a passkey",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const admin = await staffMember(tx, { role: "ADMIN", reviewer: false });
      const SETTINGS =
        "select public.set_arcade_settings($1::jsonb) as settings";
      const change = async (changes: unknown, passkey = true) => {
        await act(tx, "authenticated", admin, { passkey });
        return refusalDetail(tx, SETTINGS, [JSON.stringify(changes)]);
      };
      await act(tx, "authenticated", admin, PASSKEY);
      const [{ settings }] = await tx.query<{
        settings: Record<string, unknown>;
      }>(SETTINGS, [JSON.stringify({ report_hold_child_safety_daily_cap: 0 })]);
      assert.equal(settings.report_hold_child_safety_daily_cap, 0);
      assert.equal(typeof settings.report_hold_daily_cap, "number");
      for (const bad of [-1, 51, 2.5, "3", null])
        assert.equal(
          await change({ report_hold_child_safety_daily_cap: bad }),
          "22023 fields_invalid report_hold_child_safety_daily_cap",
          String(bad),
        );
      assert.equal(
        await change({ report_hold_child_safety_daily_cap: 1 }, false),
        "42501 passkey_required",
      );
      assert.equal(
        await change({ report_hold_mode: "off" }, false),
        null,
        "turning holds off never waits for a passkey",
      );
      const moderator = await staffMember(tx, { reviewer: false });
      await act(tx, "authenticated", moderator, PASSKEY);
      assert.equal(
        await refusal(tx, SETTINGS, [
          JSON.stringify({ report_hold_child_safety_daily_cap: 1 }),
        ]),
        "42501 admin_required",
      );
      // A cap of zero holds nothing of its kind, and says so to staff.
      await quietHolds(tx);
      await arcadeSettings(tx, {
        ...HOLDS_ON,
        report_hold_child_safety_daily_cap: 0,
      });
      const subject = await game(tx);
      await trustedReport(tx, subject, "CHILD_SAFETY");
      assert.equal((await holdOf(tx, subject.app)).due_in, null);
      assert.deepEqual(
        (await holdLines(tx, subject.app)).map((line) => line.kind),
        ["report_hold_capped"],
      );
    });
  },
);

// --- Two sessions at once -------------------------------------------------

type Committed = {
  owner: string;
  app: string;
  slug: string;
  player: string;
  instance: string;
  frame: string;
  reporters: string[];
};

/** Runs `body` in a transaction that commits, as the fixtures expect a Tx. */
async function committed<T>(body: (tx: Tx) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  let savepoint = 0;
  const tx: Tx = {
    query: async <R,>(sql: string, values?: unknown[]) =>
      (await client.query(sql, values as never)).rows as R[],
    attempt: async (sql, values) => {
      const name = `holds${savepoint++}`;
      await client.query(`savepoint ${name}`);
      try {
        await client.query(sql, values as never);
        await client.query(`release savepoint ${name}`);
        return null;
      } catch (error) {
        await client.query(`rollback to savepoint ${name}`);
        return (error as { code?: string }).code ?? "unknown";
      }
    },
    become: async () => {
      throw new Error("not used here");
    },
  };
  try {
    await client.query("begin");
    const result = await body(tx);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

/**
 * A live game with a running play and three trusted reports of a scam,
 * committed so that other sessions see it, with a volume hold already due
 * when asked. The settings are never committed (holds stay off for every
 * other test): each session turns them on in its own transaction. Deleted
 * by `forget`.
 */
async function committedGame({ due }: { due: boolean }): Promise<Committed> {
  return committed(async (tx) => {
    const subject = await game(tx);
    const player = await person(tx, 30);
    const record = await launch(tx, player, "live", subject.slug);
    const reporters: string[] = [];
    for (let n = 0; n < 3; n++)
      reporters.push((await trustedReport(tx, subject)).reporter);
    await asSuperuser(tx);
    if (due)
      await tx.query(
        "update public.arcade_apps set report_hold_due_at = now() - interval '1 second', report_hold_kind = 'volume' where id = $1",
        [subject.app],
      );
    return {
      owner: subject.owner,
      app: subject.app,
      slug: subject.slug,
      player,
      instance: record.instance_id,
      frame: record.frame_id,
      reporters,
    };
  });
}

async function forget(watch: Client, made: Committed) {
  // Deleting the accounts retires the game and takes the plays and the
  // reports with them; what outlives an app on purpose (its data events,
  // its origin claim, its retired slug) is the test's own, and goes too, as
  // does a hold left due.
  await watch.query(
    "update public.arcade_apps set report_hold_due_at = null where id = $1",
    [made.app],
  );
  await watch.query(
    `delete from uloggd_auth."user" where id = any($1::uuid[])`,
    [[made.player, made.owner, ...made.reporters]],
  );
  for (const table of [
    "private.arcade_data_events",
    "private.arcade_origins",
    "private.arcade_retired_slugs",
  ])
    await watch.query(`delete from ${table} where app_id = $1`, [made.app]);
}

/** A connection inside an open transaction; answers it and its backend. */
async function open(lockTimeout = "20s") {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  const {
    rows: [{ pid }],
  } = await client.query<{ pid: number }>("select pg_backend_pid() as pid");
  await client.query("begin");
  await client.query(
    `select set_config('lock_timeout', $1, true),
            set_config('statement_timeout', '120s', true)`,
    [lockTimeout],
  );
  return { client, pid };
}

/**
 * Turns holds on in this session's transaction (its row lock on the
 * settings lasts until the session ends), as the superuser.
 */
async function holdsOn(client: Client) {
  await client.query(
    `update private.arcade_settings
        set report_hold_mode = 'all', report_hold_threshold = 3,
            report_hold_window_hours = 24, report_hold_daily_cap = 50,
            report_hold_child_safety_daily_cap = 50
      where id`,
  );
}

/** The worker's step, as uloggd_backend; the session goes back to the superuser. */
async function settledBy(client: Client, app: string) {
  await client.query("set local role uloggd_backend");
  const { rows } = await client.query<{ app_id: string }>(SETTLE);
  await client.query("reset role");
  return rows.some((row) => row.app_id === app);
}

async function stillDue(client: Client, app: string) {
  const {
    rows: [row],
  } = await client.query<{ due: boolean; lines: number }>(
    `select a.report_hold_due_at is not null as due,
            (select count(*)::int from public.arcade_app_events e
              where e.app_id = a.id and e.kind = 'auto_hidden') as lines
       from public.arcade_apps a where a.id = $1`,
    [app],
  );
  return row;
}

test(
  "one session settles at a time, and a game another transaction holds waits for the next run",
  skip,
  async () => {
    const made = await committedGame({ due: true });
    const watch = new Client({ connectionString: DATABASE_URL });
    await watch.connect();
    const sessions: Client[] = [];
    const session = async () => {
      const opened = await open();
      sessions.push(opened.client);
      return opened.client;
    };
    try {
      // While one session settles, another answers nothing at once, rather
      // than waiting or hiding the game a second time.
      const first = await session();
      const second = await session();
      await holdsOn(first);
      assert.equal(await settledBy(first, made.app), true);
      assert.equal(await settledBy(second, made.app), false);
      assert.deepEqual(await stillDue(second, made.app), {
        due: true,
        lines: 0,
      });
      await first.query("rollback");
      await second.query("rollback");

      // A staff action or a report holding the game's row, or an owner's
      // write holding the developer's: skipped, never waited for.
      for (const [label, hold] of [
        [
          "the game's row",
          "select 1 from public.arcade_apps where id = $1 for update",
        ],
        [
          "the developer's row",
          "select 1 from public.profiles where id = (select profile_id from public.arcade_apps where id = $1) for update",
        ],
      ] as const) {
        const holder = await session();
        await holder.query(hold, [made.app]);
        const worker = await session();
        await holdsOn(worker);
        assert.equal(await settledBy(worker, made.app), false, label);
        assert.deepEqual(
          await stillDue(worker, made.app),
          { due: true, lines: 0 },
          label,
        );
        await holder.query("rollback");
        // Once it is free, the same session settles it, once.
        assert.equal(await settledBy(worker, made.app), true, label);
        assert.equal(await settledBy(worker, made.app), false, label);
        assert.deepEqual(
          await stillDue(worker, made.app),
          { due: false, lines: 1 },
          label,
        );
        await worker.query("rollback");
      }
    } finally {
      for (const client of sessions) {
        await client.query("rollback").catch(() => {});
        await client.end().catch(() => {});
      }
      await forget(watch, made);
      await watch.end();
    }
  },
);

// --- The file against the requests running while it is applied -----------

const MIGRATION = new URL(
  "../../db/migrations/0132_arcade_report_holds.sql",
  import.meta.url,
);

type Outcome = { ok: true } | { ok: false; code?: string; message: string };

function outcome(work: Promise<unknown>): Promise<Outcome> {
  return work.then(
    () => ({ ok: true }) as const,
    (error: { code?: string; message: string }) => ({
      ok: false,
      code: error.code,
      message: error.message,
    }),
  );
}

/** Waits until `pid` is waiting on a lock that `holder` holds. */
async function waitsOn(watch: Client, pid: number, holder: number) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const {
      rows: [row],
    } = await watch.query<{ blocked: boolean }>(
      "select $2::int = any(pg_blocking_pids($1)) as blocked",
      [pid, holder],
    );
    if (row.blocked) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`the file (backend ${pid}) never waited on the request`);
}

/** The request's identity, as src/server/db/transaction-context.ts sets it. */
async function asAccount(client: Client, profile: string) {
  await client.query("set local role uloggd_authenticated");
  await client.query(
    `select set_config('uloggd.profile_id', $1, true),
            set_config('uloggd.mfa_verified', 'true', true),
            set_config('uloggd.passkey_verified', 'false', true)`,
    [profile],
  );
}

type Request = {
  name: string;
  /** What the request has run when the file arrives, as the superuser. */
  first: (client: Client, made: Committed) => Promise<void>;
  /** The request itself, as the route sends it. */
  rest: (client: Client, made: Committed) => Promise<void>;
};

const REQUESTS: Request[] = [
  {
    // launch_arcade_app: the settings first, then the game and a new play.
    name: "a launch, which reads the settings before the game",
    first: async (client) => {
      await client.query("select 1 from private.arcade_settings s where s.id");
    },
    rest: async (client, made) => {
      await asAccount(client, made.player);
      const { rows } = await client.query<{ record: { instance_id: string } }>(
        "select public.launch_arcade_app('live', $1, 'desktop', 'pt-BR') as record",
        [made.slug],
      );
      assert.ok(rows[0].record.instance_id);
    },
  },
  {
    // report_arcade_app: the report, then the game's row, then the
    // settings (whether holds are on), as an owner's or a staff member's
    // write takes the game before the settings.
    name: "a report, which locks the game before it reads the settings",
    first: async (client, made) => {
      await client.query(
        "select 1 from public.arcade_apps where id = $1 for update",
        [made.app],
      );
    },
    rest: async (client, made) => {
      await asAccount(client, made.player);
      const { rows } = await client.query<{ id: string }>(REPORT, [
        made.app,
        "SPAM",
        null,
        null,
      ]);
      assert.ok(rows[0].id);
    },
  },
];

test(
  "0132 waits for a request caught halfway in either order, and the request finishes: no circle",
  skip,
  async (t) => {
    const sql = (await readFile(MIGRATION, "utf8")).replace(/\r\n/g, "\n");
    // No hold due, so the report reads whether holds are on.
    const made = await committedGame({ due: false });
    const watch = new Client({ connectionString: DATABASE_URL });
    await watch.connect();
    try {
      for (const request of REQUESTS)
        await t.test(request.name, async () => {
          const req = await open();
          const file = await open("8s");
          try {
            await request.first(req.client, made);
            const applying = outcome(file.client.query(sql));
            await waitsOn(watch, file.pid, req.pid);
            const answered = await outcome(request.rest(req.client, made));
            await req.client.query("rollback");
            const applied = await applying;
            assert.deepEqual(answered, { ok: true }, `${request.name} failed`);
            assert.deepEqual(applied, { ok: true }, "the file failed");
          } finally {
            await req.client.query("rollback").catch(() => {});
            await file.client.query("rollback").catch(() => {});
            await req.client.end();
            await file.client.end();
          }
        });
    } finally {
      await forget(watch, made);
      await watch.end();
    }
  },
);
