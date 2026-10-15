import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";
import {
  act,
  arcadeSettings,
  asSuperuser,
  checkResult,
  draftRelease,
  launch,
  liveGame,
  person,
  refusal,
} from "./arcade-fixtures.mts";
import {
  PASSKEY,
  ageChecks,
  notices,
  staffCheck,
  staffMember,
  timeline,
} from "./arcade-staff-fixtures.mts";

/**
 * Notices from nobody and a developer's ban
 * (db/migrations/0128_arcade_moderation.sql, arcade.md 9.4): system kinds go
 * without an actor, every other kind still names one and never its own
 * recipient; a re-check that hides a game tells its developer; a ban writes
 * the games' timelines and denylists the hosts the developer proved. Since
 * 0132 a report hold tells the developer when it hides the game, never
 * before, and staff putting it back tell them only when players can open it.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const ARCADE_KINDS = [
  "arcade_release_decided",
  "arcade_listing_decided",
  "arcade_app_suspended",
  "arcade_app_restored",
  "arcade_app_hidden",
];

test(
  "only a system notice goes without an actor, and nobody notifies themselves",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const recipient = await makeProfile(tx);
      const actor = await makeProfile(tx);
      const insert =
        "insert into public.notifications (recipient_id, actor_id, kind, target_id) values ($1, $2, $3, gen_random_uuid())";

      for (const kind of ARCADE_KINDS) {
        assert.equal(
          await refusal(tx, insert, [recipient, null, kind]),
          null,
          kind,
        );
        const [{ on }] = await tx.query<{ on: boolean }>(
          "select public.notification_preference_enabled($1, $2) as on",
          [recipient, kind],
        );
        assert.equal(on, true, `${kind} is always delivered`);
      }
      // The moderation notices may lose their actor too, later.
      assert.equal(
        await refusal(tx, insert, [recipient, null, "moderation_warning"]),
        null,
      );
      // A like or a follow always names who did it.
      assert.match(
        (await refusal(tx, insert, [recipient, null, "follow"])) ?? "",
        /^23514 /,
      );
      assert.match(
        (await refusal(tx, insert, [recipient, null, "review_like"])) ?? "",
        /^23514 /,
      );
      // Still nobody notified of their own act, system kinds included.
      assert.match(
        (await refusal(tx, insert, [recipient, recipient, "follow"])) ?? "",
        /^23514 /,
      );
      assert.match(
        (await refusal(tx, insert, [
          recipient,
          recipient,
          "arcade_app_hidden",
        ])) ?? "",
        /^23514 /,
      );
      assert.equal(
        await refusal(tx, insert, [recipient, actor, "follow"]),
        null,
      );
      assert.match(
        (await refusal(tx, insert, [recipient, null, "arcade_made_up"])) ?? "",
        /^23514 /,
      );

      // The inbox the previous build reads left-joins the actor: the row is
      // there with no one behind it.
      await act(tx, "authenticated", recipient);
      const rows = await tx.query<{
        kind: string;
        actor_username: string | null;
      }>(
        `select n.kind, actor.username as actor_username
         from public.notifications n
         left join public.profiles actor on actor.id = n.actor_id
        where n.recipient_id = $1 and n.kind like 'arcade_%'
        order by n.kind`,
        [recipient],
      );
      assert.deepEqual(
        rows.map((row) => row.kind),
        [...ARCADE_KINDS].sort(),
      );
      assert.ok(rows.every((row) => row.actor_username === null));
    });
  },
);

test("a re-check that hides a game tells its developer", skip, async () => {
  await withRollback(async (tx) => {
    const { owner, app, release } = await liveGame(tx);
    const staff = await staffMember(tx, { reviewer: false });
    const failing = checkResult({ framing: false });

    await staffCheck(tx, staff, app, release, "staff", failing);
    assert.deepEqual(
      await notices(tx, owner, app),
      [],
      "one failure hides nothing",
    );
    await tx.query(
      "update public.arcade_apps set first_failure_at = now() - interval '2 hours' where id = $1",
      [app],
    );
    await ageChecks(tx, release);
    await staffCheck(tx, staff, app, release, "staff", failing);
    assert.deepEqual(await notices(tx, owner, app), [
      {
        kind: "arcade_app_hidden",
        actor_id: null,
        target_title: "Pixel Quest",
      },
    ]);
    assert.equal((await timeline(tx, app)).at(-1)?.kind, "auto_hidden");

    // The developer reads it, from nobody.
    await act(tx, "authenticated", owner);
    const [mine] = await tx.query<{ kind: string; actor_id: string | null }>(
      "select kind, actor_id from public.notifications where target_id = $1",
      [app],
    );
    assert.deepEqual(mine, { kind: "arcade_app_hidden", actor_id: null });
    const [{ view }] = await tx.query<{
      view: { notice: { kind: string; reason: string | null } | null };
    }>("select public.arcade_owner_view($1) as view", [app]);
    assert.deepEqual(
      [view.notice?.kind, view.notice?.reason],
      ["hidden", "invariant"],
    );

    // A passing check lists it again, and says so: the inbox and the lock
    // screen do not go on saying hidden.
    await ageChecks(tx, release);
    await staffCheck(tx, staff, app, release, "staff");
    await asSuperuser(tx);
    const [{ status }] = await tx.query<{ status: string }>(
      "select status from public.arcade_apps where id = $1",
      [app],
    );
    assert.equal(status, "listed");
    assert.deepEqual(
      (await notices(tx, owner, app)).map((notice) => notice.kind).sort(),
      ["arcade_app_hidden", "arcade_app_restored"],
    );
    assert.equal((await timeline(tx, app)).at(-1)?.kind, "relisted");
    await act(tx, "authenticated", owner);
    const [{ view: back }] = await tx.query<{ view: { notice: unknown } }>(
      "select public.arcade_owner_view($1) as view",
      [app],
    );
    assert.equal(back.notice, null);
  });
});

test(
  "a developer's ban writes their games' timelines and denylists the hosts they proved",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, slug } = await liveGame(tx);
      // A draft naming somebody else's host proves nothing about it.
      await draftRelease(tx, owner, app, {
        entry_url: "https://somebody-else.example.com/",
      });
      const moderator = await staffMember(tx, { reviewer: false });
      const bystander = await person(tx);
      await asSuperuser(tx);
      const [{ before }] = await tx.query<{ before: number }>(
        "select count(*)::int as before from private.arcade_host_denylist",
      );

      // An account without Arcade apps: nothing.
      await act(tx, "authenticated", moderator);
      await tx.query("select public.moderate_profile($1, 'BAN', 'spam', 3)", [
        bystander,
      ]);
      await asSuperuser(tx);
      const [{ after }] = await tx.query<{ after: number }>(
        "select count(*)::int as after from private.arcade_host_denylist",
      );
      assert.equal(after, before);

      await act(tx, "authenticated", moderator);
      await tx.query(
        "select public.moderate_profile($1, 'BAN', 'golpe com o jogo', 7)",
        [owner],
      );
      await asSuperuser(tx);
      const banned = (await timeline(tx, app)).filter(
        (event) => event.kind === "banned",
      );
      assert.deepEqual(banned, [{ kind: "banned", actor_id: moderator }]);
      const [{ hosts }] = await tx.query<{ hosts: string[] }>(
        "select metadata -> 'hosts' as hosts from public.arcade_app_events where app_id = $1 and kind = 'banned'",
        [app],
      );
      assert.deepEqual(hosts, ["pixel-quest.example.com"]);
      const denied = await tx.query<{
        pattern: string;
        reason: string;
        added_by: string;
      }>(
        "select pattern, reason, added_by from private.arcade_host_denylist where pattern like '%.example.com' order by pattern",
      );
      assert.deepEqual(denied, [
        {
          pattern: "pixel-quest.example.com",
          reason: "developer banned",
          added_by: moderator,
        },
      ]);

      // Playability already followed the ban; the denylist outlives it.
      const player = await person(tx);
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(
          tx,
          "select public.launch_arcade_app('live', $1, 'desktop', 'pt-BR')",
          [slug],
        ),
        "42501 not_playable",
      );
      await act(tx, "authenticated", moderator);
      await tx.query(
        "select public.moderate_profile($1, 'UNBAN', 'appeal', null)",
        [owner],
      );
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(
          tx,
          "select public.launch_arcade_app('live', $1, 'desktop', 'pt-BR')",
          [slug],
        ),
        "42501 not_playable",
      );

      // Writing the same ban again is not a second ban; a ban already over
      // is none.
      await asSuperuser(tx);
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, reason, banned_at, banned_until) values ($1, 'old', now() - interval '2 days', now() - interval '1 day')",
        [owner],
      );
      await tx.query(
        "update public.profile_moderation_state set reason = 'still old' where profile_id = $1",
        [owner],
      );
      assert.equal(
        (await timeline(tx, app)).filter((event) => event.kind === "banned")
          .length,
        1,
      );
    });
  },
);

test(
  "a report hold tells its developer from nobody once it hides the game, and putting it back says so only when players can open it",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, slug } = await liveGame(tx);
      await asSuperuser(tx);
      // The caps count every game's holds of the day: a browser run's are
      // moved out of the day inside this transaction.
      await tx.query(
        "update public.arcade_app_events set at = at - interval '2 days' where kind = 'auto_hidden' and at > now() - interval '25 hours'",
      );
      await arcadeSettings(tx, {
        report_hold_mode: "child_safety",
        report_hold_child_safety_daily_cap: 50,
      });
      // A player of a month, who played the game, reports it.
      const player = await person(tx, 30);
      await tx.query(
        "update public.profiles set created_at = now() - interval '30 days' where id = $1",
        [player],
      );
      const record = await launch(tx, player, "live", slug);
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_plays set active_seconds = 60, started_at = now() - interval '1 hour' where id = $1",
        [record.instance_id],
      );
      await act(tx, "authenticated", player);
      await tx.query(
        "select public.report_arcade_app($1, 'CHILD_SAFETY', null, $2)",
        [app, record.instance_id],
      );
      assert.deepEqual(
        await notices(tx, owner, app),
        [],
        "a hold that is only due is not told",
      );

      await tx.query(
        "update public.arcade_apps set report_hold_due_at = now() - interval '1 second' where id = $1",
        [app],
      );
      await act(tx, "backend");
      await tx.query("select * from private.settle_arcade_report_holds(50)");
      assert.deepEqual(await notices(tx, owner, app), [
        {
          kind: "arcade_app_hidden",
          actor_id: null,
          target_title: "Pixel Quest",
        },
      ]);

      // Put back while the game's kill switch is on: relisted, but players
      // cannot open it, so the developer hears nothing yet.
      const moderator = await staffMember(tx, { reviewer: false });
      await tx.query(
        "insert into private.arcade_flags (level, app_id, reason) values ('app', $1, 'checking')",
        [app],
      );
      await act(tx, "authenticated", moderator, PASSKEY);
      await tx.query(
        "select public.moderate_arcade_app($1, 'release_hold', null, null, '{}'::uuid[])",
        [app],
      );
      assert.deepEqual(
        (await notices(tx, owner, app)).map((notice) => notice.kind),
        ["arcade_app_hidden"],
      );
      // Once the switch clears, they are told it is back, from nobody.
      await act(tx, "authenticated", moderator, PASSKEY);
      await tx.query("select public.set_arcade_flag('app', $1, false, null)", [
        app,
      ]);
      const told = await notices(tx, owner, app);
      assert.deepEqual(
        told.map((notice) => [notice.kind, notice.actor_id]).sort(),
        [
          ["arcade_app_hidden", null],
          ["arcade_app_restored", null],
        ],
      );
    });
  },
);
