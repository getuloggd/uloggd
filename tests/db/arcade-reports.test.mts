import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, withRollback } from "./harness.mts";
import {
  act,
  asSuperuser,
  checkResult,
  launch,
  liveGame,
  person,
  refusal,
} from "./arcade-fixtures.mts";
import { ageChecks, PASSKEY, staffMember } from "./arcade-staff-fixtures.mts";
import type {
  ModerationCase,
  ModerationCaseDetail,
} from "../../src/features/moderation/types";

/**
 * Reports about a game and the cases they make
 * (db/migrations/0128_arcade_moderation.sql, arcade.md 9.4 and 10.4): the
 * database finds the developer, keeps the play the report came from (only
 * the reporter's own), allows one open report per reporter and game, asks
 * for at most one re-check an hour, and the console reads the game as a
 * case with its evidence.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const REPORT = "select public.report_arcade_app($1, $2, $3, $4) as id";

test(
  "a report names the developer and keeps the reporter's own play",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, slug, release } = await liveGame(tx);
      // The make-live check is the newest, as it would be outside one
      // transaction.
      await tx.query(
        "update public.arcade_url_checks set completed_at = completed_at - interval '1 minute' where release_id = $1 and kind = 'submit'",
        [release],
      );
      const player = await person(tx);
      const stranger = await person(tx);
      const record = await launch(tx, player, "live", slug);
      const theirs = await launch(tx, stranger, "live", slug);

      await act(tx, "authenticated", player);
      // Someone else's play is not evidence the reporter can attach.
      assert.equal(
        await refusal(tx, REPORT, [app, "SCAM", null, theirs.instance_id]),
        "P0002 play_not_found",
      );
      const [{ id }] = await tx.query<{ id: string }>(REPORT, [
        app,
        "SCAM",
        "  Pede o código do autenticador.  ",
        record.instance_id,
      ]);
      await asSuperuser(tx);
      const [row] = await tx.query<Record<string, unknown>>(
        `select r.reporter_id, r.target_profile_id, r.content_type, r.content_id,
              r.reason::text as reason, r.details, r.status::text as status,
              x.instance_id, x.release_id, x.origin,
              x.check_id = (select c.id from public.arcade_url_checks c
                             where c.release_id = $2 and c.kind = 'make_live') as newest_check
         from public.reports r join private.arcade_report_context x on x.report_id = r.id
        where r.id = $1`,
        [id, release],
      );
      assert.deepEqual(row, {
        reporter_id: player,
        target_profile_id: owner,
        content_type: "ARCADE_APP",
        content_id: app,
        reason: "SCAM",
        details: "Pede o código do autenticador.",
        status: "OPEN",
        instance_id: record.instance_id,
        release_id: release,
        origin: "https://pixel-quest.example.com",
        newest_check: true,
      });

      // One open report per person and game; somebody else may still report.
      await act(tx, "authenticated", player);
      assert.match(
        (await refusal(tx, REPORT, [app, "SPAM", null, null])) ?? "",
        /^23505 /,
      );
      await act(tx, "authenticated", stranger);
      const [{ id: fromStore }] = await tx.query<{ id: string }>(REPORT, [
        app,
        "VIOLENCE",
        null,
        null,
      ]);
      await asSuperuser(tx);
      const [store] = await tx.query<{
        instance_id: string | null;
        release_id: string;
      }>(
        "select instance_id, release_id from private.arcade_report_context where report_id = $1",
        [fromStore],
      );
      assert.deepEqual(
        store,
        { instance_id: null, release_id: release },
        "the store page names the live release",
      );

      // Once moderation closes the first, the player may report again.
      await tx.query(
        "update public.reports set status = 'DISMISSED' where id = $1",
        [id],
      );
      await act(tx, "authenticated", player);
      assert.equal(await refusal(tx, REPORT, [app, "SPAM", null, null]), null);

      // Nobody reports their own game; a game is never a spoiler; OTHER says
      // what is wrong.
      await act(tx, "authenticated", owner);
      assert.equal(
        await refusal(tx, REPORT, [app, "SCAM", null, null]),
        "42501 own_app",
      );
      const third = await person(tx);
      await act(tx, "authenticated", third);
      assert.equal(
        await refusal(tx, REPORT, [app, "SPOILER", null, null]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, REPORT, [app, "OTHER", "ruim", null]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, REPORT, [app, "NOT_A_REASON", null, null]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, REPORT, [
          "00000000-0000-0000-0000-000000000000",
          "SCAM",
          null,
          null,
        ]),
        "P0002 app_not_found",
      );

      // A suspended reporter, a session missing its second factor, a visitor.
      await asSuperuser(tx);
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test suspension')",
        [third],
      );
      await act(tx, "authenticated", third);
      assert.equal(
        await refusal(tx, REPORT, [app, "SCAM", null, null]),
        "42501 account_suspended",
      );
      const careful = await person(tx);
      await tx.query(
        'update uloggd_auth."user" set two_factor_enabled = true where id = $1',
        [careful],
      );
      await act(tx, "authenticated", careful, { mfa: false });
      assert.equal(
        await refusal(tx, REPORT, [app, "SCAM", null, null]),
        "42501 mfa_required",
      );
      await act(tx, "anon");
      assert.match(
        (await refusal(tx, REPORT, [app, "SCAM", null, null])) ?? "",
        /^42501/,
      );
    });
  },
);

test(
  "reports ask for a re-check within the hour, at most once an hour",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, release } = await liveGame(tx);
      // Due within the hour: at a random moment of the next 50 minutes, so
      // the check's time does not give the report's away.
      const state = async () => {
        await asSuperuser(tx);
        const [row] = await tx.query<{
          asked: boolean;
          due: boolean;
          report_check_at: string | null;
          touched: boolean;
        }>(
          `select report_check_at = now() as asked,
                  next_check_at <= now() + interval '50 minutes' as due,
                  report_check_at::text, updated_at = now() as touched
           from public.arcade_apps where id = $1`,
          [app],
        );
        return row;
      };
      assert.equal((await state()).due, false, "a fresh live game is not due");
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_apps set updated_at = now() - interval '1 day' where id = $1",
        [app],
      );

      await act(tx, "authenticated", await person(tx));
      await tx.query(REPORT, [app, "SCAM", null, null]);
      assert.deepEqual(
        {
          asked: (await state()).asked,
          due: (await state()).due,
          touched: (await state()).touched,
        },
        { asked: true, due: true, touched: false },
        "the developer reads updated_at",
      );
      // The worker reaches it.
      await tx.query(
        "update public.arcade_apps set next_check_at = now() - interval '1 second' where id = $1",
        [app],
      );
      // The claim takes at most 50, null dates first, and the test database
      // is shared with E2E runs that leave games due: inside this rolled-back
      // transaction, the others wait a day so this one is claimed.
      await tx.query(
        "update public.arcade_apps set next_check_at = now() + interval '1 day' where id <> $1 and coalesce(next_check_at, '-infinity'::timestamptz) <= now()",
        [app],
      );
      await act(tx, "backend");
      const claimed = await tx.query<{ check_id: string; check_token: string }>(
        "select * from private.claim_arcade_rechecks(50)",
      );
      await asSuperuser(tx);
      const [kind] = await tx.query<{ id: string; kind: string }>(
        "select id, kind from public.arcade_url_checks where app_id = $1 and id = any($2::uuid[])",
        [app, claimed.map((row) => row.check_id)],
      );
      assert.equal(kind.kind, "report");

      // The developer sees a scheduled check, and never when the report
      // came: not in the owner view, the export or the table. The claim may
      // also hold checks of games the shared database left due, so this
      // game's is picked by its id.
      const done = claimed.find((row) => row.check_id === kind.id);
      assert.ok(done);
      await ageChecks(tx, release);
      await act(tx, "backend");
      await tx.query(
        "select private.complete_arcade_url_check($1, $2, $3::jsonb)",
        [done.check_id, done.check_token, JSON.stringify(checkResult())],
      );
      await act(tx, "authenticated", owner);
      const [{ view }] = await tx.query<{
        view: { releases: { last_check: { kind: string } | null }[] };
      }>("select public.arcade_owner_view($1) as view", [app]);
      assert.equal(view.releases[0].last_check?.kind, "scheduled");
      const [{ data }] = await tx.query<{
        data: {
          arcade_apps: (Record<string, unknown> & {
            checks: { kind: string }[];
          })[];
        };
      }>("select public.export_account_data() as data");
      const [exported] = data.arcade_apps;
      assert.equal("report_check_at" in exported, false);
      assert.equal("rereview_requested_at" in exported, false);
      assert.equal("next_check_at" in exported, false);
      assert.equal(
        exported.checks.some((one) => one.kind === "report"),
        false,
      );
      for (const column of [
        "report_check_at",
        "rereview_requested_at",
        "next_check_at",
      ])
        assert.equal(
          await refusal(
            tx,
            `select ${column} from public.arcade_apps where id = $1`,
            [app],
          ),
          "42501 permission denied for table arcade_apps",
        );
      assert.equal(
        await refusal(
          tx,
          "select status, updated_at from public.arcade_apps where id = $1",
          [app],
        ),
        null,
      );
      assert.equal(
        await refusal(
          tx,
          "select kind from public.arcade_url_checks where app_id = $1",
          [app],
        ),
        "42501 permission denied for table arcade_url_checks",
      );
      assert.equal(
        await refusal(
          tx,
          "select completed_at, passed from public.arcade_url_checks where app_id = $1",
          [app],
        ),
        null,
      );
      await asSuperuser(tx);

      // Half an hour later another report asks for nothing more.
      await tx.query(
        `update public.arcade_apps
          set report_check_at = now() - interval '30 minutes', next_check_at = now() + interval '20 hours'
        where id = $1`,
        [app],
      );
      await act(tx, "authenticated", await person(tx));
      await tx.query(REPORT, [app, "SPAM", null, null]);
      assert.equal((await state()).due, false);

      // An hour on, the next report asks again.
      await tx.query(
        "update public.arcade_apps set report_check_at = now() - interval '61 minutes' where id = $1",
        [app],
      );
      await act(tx, "authenticated", await person(tx));
      await tx.query(REPORT, [app, "SPAM", null, null]);
      assert.deepEqual(
        { asked: (await state()).asked, due: (await state()).due },
        { asked: true, due: true },
      );
    });
  },
);

test(
  "a game is a case: its evidence, the play behind each report, and a scam waiting first",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, slug, release } = await liveGame(tx);
      const moderator = await staffMember(tx, { reviewer: false });
      const player = await person(tx);
      const record = await launch(tx, player, "live", slug);
      await act(tx, "authenticated", player);
      const [{ id: scam }] = await tx.query<{ id: string }>(REPORT, [
        app,
        "SCAM",
        null,
        record.instance_id,
      ]);

      // A hate speech report about some account, for comparison.
      await asSuperuser(tx);
      const other = await person(tx);
      const [{ id: hate }] = await tx.query<{ id: string }>(
        `insert into public.reports (reporter_id, target_profile_id, content_type, reason)
       values ($1, $2, 'PROFILE', 'HATE_SPEECH') returning id`,
        [player, other],
      );

      const key = `ARCADE_APP:${app}`;
      await act(tx, "authenticated", moderator);
      const cases = await tx.query<ModerationCase>(
        "select * from public.moderation_cases(case_status => 'ALL', case_keys => $1::text[])",
        [[key, `PROFILE:${other}`]],
      );
      const game = cases.find((row) => row.case_key === key)!;
      const account = cases.find((row) => row.case_key === `PROFILE:${other}`)!;
      assert.ok(game && account);
      assert.equal(game.content_type, "ARCADE_APP");
      assert.equal(game.target_profile_id, owner);
      assert.equal(game.priority_level, "high", "a single scam report is high");
      assert.ok(
        game.priority > account.priority,
        "a scam waits before hate speech",
      );
      assert.equal(game.critical, false);
      assert.deepEqual(game.reasons, [{ reason: "SCAM", count: 1 }]);
      assert.equal(game.target.kind, "ARCADE_APP");
      assert.equal(game.target.title, "Pixel Quest");
      assert.equal(game.target.slug, slug);
      assert.equal(game.target.status, "listed");
      assert.equal(
        game.target.entry_url,
        "https://pixel-quest.example.com/play/",
      );
      assert.equal(game.target.exists, true);
      assert.equal(game.target.owner?.id, owner);

      // Narrowing the queue to games.
      const games = await tx.query<{ case_key: string }>(
        "select case_key from public.moderation_cases(case_status => 'OPEN', target_kind => 'ARCADE_APP', page_limit => 100)",
      );
      assert.ok(games.some((row) => row.case_key === key));
      assert.ok(games.every((row) => row.case_key.startsWith("ARCADE_APP:")));

      // A suspension from the case, then the case in full.
      await act(tx, "authenticated", moderator, PASSKEY);
      await tx.query(
        "select public.moderate_arcade_app($1, 'suspend', 'golpe', null, $2::uuid[])",
        [app, [scam]],
      );
      const [{ detail }] = await tx.query<{ detail: ModerationCaseDetail }>(
        "select public.moderation_case($1) as detail",
        [key.toLowerCase()],
      );
      assert.equal(detail.case.case_key, key);
      assert.equal(
        detail.case.target.body,
        "Um jogo de quebra-cabeça.\nCom linhas.",
      );
      assert.equal(detail.case.target.status, "suspended");
      assert.equal(detail.case.target.play?.instance_id, record.instance_id);
      const [report] = detail.reports;
      assert.equal(report.id, scam);
      assert.equal(report.status, "RESOLVED");
      const play = report.play;
      assert.ok(play && play.check, "the report keeps where it was made");
      assert.deepEqual(Object.keys(play).sort(), [
        "check",
        "instance_id",
        "origin",
        "release_id",
        "release_number",
      ]);
      assert.equal(play.release_id, release);
      assert.equal(play.release_number, 1);
      assert.equal(play.origin, "https://pixel-quest.example.com");
      assert.equal(play.check.passed, true);
      assert.equal(play.check.changed_since_approval, false);
      const actions = detail.history.map(
        (line: { action: string }) => line.action,
      );
      assert.ok(
        actions.includes("ARCADE_APP_SUSPENDED"),
        "the game's own action is in its history",
      );
      assert.ok(actions.includes("REPORT_RESOLVED"));
      const suspended = detail.history.find(
        (line: { action: string }) => line.action === "ARCADE_APP_SUSPENDED",
      );
      assert.equal(suspended?.content?.kind, "ARCADE_APP");
      assert.equal(suspended?.content?.slug, slug);
      assert.equal(detail.author_record?.profile_id, owner);
      assert.deepEqual(
        detail.author_other_cases.map(
          (one: { case_key: string }) => one.case_key,
        ),
        [],
      );
      void hate;

      // The audit log links the game; the developer's content lists it.
      const [line] = await tx.query<{ content: Record<string, unknown> }>(
        "select content from public.moderation_audit_log(with_action => 'ARCADE_APP_SUSPENDED', target_handle => null) where moderator_id = $1",
        [moderator],
      );
      assert.equal(line.content.kind, "ARCADE_APP");
      assert.equal(line.content.status, "suspended");
      const written = await tx.query<{
        kind: string;
        id: string;
        body: string;
        context: string;
        removed: boolean;
      }>(
        "select kind, id, body, context, removed from public.moderation_account_content($1, 50) where kind = 'ARCADE_APP'",
        [owner],
      );
      assert.deepEqual(written, [
        {
          kind: "ARCADE_APP",
          id: app,
          body: "Pixel Quest",
          context: slug,
          removed: false,
        },
      ]);

      // Nobody but staff reads it.
      await act(tx, "authenticated", player);
      const [{ none }] = await tx.query<{ none: unknown }>(
        "select public.moderation_case($1) as none",
        [key],
      );
      assert.equal(none, null);
      const [{ n }] = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.moderation_cases(case_status => 'ALL', target_kind => 'ARCADE_APP')",
      );
      assert.equal(n, 0);
    });
  },
);

test(
  "a report about a game whose developer is gone still reads as a case",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await liveGame(tx);
      const moderator = await staffMember(tx, { reviewer: false });
      await act(tx, "authenticated", await person(tx));
      await tx.query(REPORT, [app, "SCAM", null, null]);
      await asSuperuser(tx);
      await tx.query('delete from uloggd_auth."user" where id = $1', [owner]);
      await act(tx, "authenticated", moderator);
      const [{ detail }] = await tx.query<{ detail: ModerationCaseDetail }>(
        "select public.moderation_case($1) as detail",
        [`ARCADE_APP:${app}`],
      );
      assert.equal(detail.case.target_profile_id, null);
      assert.equal(detail.case.target.status, "removed");
      assert.equal(detail.case.target.deleted, true);
      assert.equal(detail.case.target.owner, null);
      assert.equal(detail.author_record, null);
    });
  },
);
