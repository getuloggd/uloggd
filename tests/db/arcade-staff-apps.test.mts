import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, withRollback } from "./harness.mts";
import {
  act,
  asSuperuser,
  check,
  checkResult,
  launch,
  liveGame,
  OTHER_SHA,
  person,
  refusal,
  refusalDetail,
} from "./arcade-fixtures.mts";
import {
  ageChecks,
  auditLines,
  CHECKLIST,
  claim,
  notices,
  PASSKEY,
  personaPlay,
  staffCheck,
  staffMember,
  timeline,
} from "./arcade-staff-fixtures.mts";
import type {
  ArcadeAccessOverview,
  ArcadePublishedItem,
} from "../../src/features/arcade/contracts";

/**
 * What staff do to a published game and to Arcade itself
 * (db/migrations/0128_arcade_moderation.sql, arcade.md 10): re-reviews,
 * suspension and restoration, the kill switch, access, the host denylist
 * and the settings. Restrictive actions never wait for a passkey; the ones
 * that make a game playable again, or change who may do what, do.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const MODERATE =
  "select (public.moderate_arcade_app($1, $2, $3, $4, $5::uuid[])).status";
const FLAG = "select public.set_arcade_flag($1, $2, $3, $4)";

async function appRow(tx: Parameters<typeof asSuperuser>[0], app: string) {
  await asSuperuser(tx);
  const [row] = await tx.query<{
    status: string;
    hidden_reason: string | null;
    rereview_requested_at: string | null;
    next_check_due: boolean;
  }>(
    `select status, hidden_reason, rereview_requested_at,
            coalesce(next_check_at <= now(), false) as next_check_due
       from public.arcade_apps where id = $1`,
    [app],
  );
  return row;
}

const DECIDE_REREVIEW =
  "select (public.decide_arcade_rereview($1, $2, $3::text[], $4, $5, $6::jsonb)).decision";

type OwnerView = {
  status: string;
  notice: { kind: string; reason: string | null; at: string } | null;
  events: { kind: string }[];
  releases: {
    last_check: { kind: string; changed_since_approval: boolean } | null;
  }[];
};

async function ownerView(
  tx: Parameters<typeof asSuperuser>[0],
  owner: string,
  app: string,
) {
  await act(tx, "authenticated", owner);
  const [{ view }] = await tx.query<{ view: OwnerView }>(
    "select public.arcade_owner_view($1) as view",
    [app],
  );
  return view;
}

test(
  "a re-review is scheduled without a passkey, claimed with a persona and passed with one",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, release } = await liveGame(tx);
      const moderator = await staffMember(tx, { reviewer: false });
      const reviewer = await staffMember(tx);

      await act(tx, "authenticated", moderator, { passkey: false });
      assert.equal(
        await refusal(tx, MODERATE, [
          app,
          "schedule_rereview",
          "mystery shopper",
          null,
          [],
        ]),
        null,
      );
      assert.ok((await appRow(tx, app)).rereview_requested_at);
      assert.deepEqual(
        await notices(tx, owner, app),
        [],
        "a re-review is never announced",
      );

      await act(tx, "authenticated", reviewer, PASSKEY);
      const [{ page }] = await tx.query<{
        page: { data: { item_kind: string; id: string }[] };
      }>("select public.arcade_review_queue('rereview', null, 100) as page");
      assert.ok(
        page.data.some(
          (item) => item.item_kind === "rereview" && item.id === app,
        ),
      );

      const held = await claim(tx, reviewer, "rereview", app);
      assert.ok(held.persona);
      const record = await personaPlay(tx, reviewer, release, 200);
      assert.equal(record.mode, "live");

      const decide =
        "select (public.decide_arcade_rereview($1, $2, $3::text[], $4, $5, $6::jsonb)).decision";
      await act(tx, "authenticated", reviewer, { passkey: false });
      assert.equal(
        await refusal(tx, decide, [
          app,
          "passed",
          [],
          null,
          null,
          JSON.stringify(CHECKLIST),
        ]),
        "42501 passkey_required",
      );
      await act(tx, "authenticated", reviewer, PASSKEY);
      // The live release's newest check is what a pass certifies: not older
      // than a day.
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_url_checks set completed_at = now() - interval '25 hours' where release_id = $1",
        [release],
      );
      await act(tx, "authenticated", reviewer, PASSKEY);
      assert.equal(
        await refusal(tx, decide, [
          app,
          "passed",
          [],
          null,
          null,
          JSON.stringify(CHECKLIST),
        ]),
        "55006 check_stale",
      );
      await staffCheck(tx, reviewer, app, release, "staff");
      assert.equal(
        await refusal(tx, decide, [
          app,
          "passed",
          [],
          null,
          null,
          JSON.stringify(CHECKLIST),
        ]),
        null,
      );
      const state = await appRow(tx, app);
      assert.equal(state.status, "listed");
      assert.equal(state.rereview_requested_at, null);
      const lines = (await auditLines(tx, app))
        .map((line) => line.action)
        .sort();
      assert.deepEqual(lines, [
        "ARCADE_REREVIEW_PASSED",
        "ARCADE_REREVIEW_SCHEDULED",
      ]);
      assert.deepEqual(
        await notices(tx, owner, app),
        [],
        "a pass that changes nothing says nothing",
      );
    });
  },
);

test(
  "a provider change hides the game and tells the developer; a passed re-review lists it again",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, release, slug } = await liveGame(tx);
      const reviewer = await staffMember(tx);
      const moved = checkResult({ provider: "vercel.app", spki: "spki-two" });

      await ageChecks(tx, release);
      await staffCheck(tx, reviewer, app, release, "staff", moved);
      let state = await appRow(tx, app);
      assert.equal(state.status, "hidden");
      assert.equal(state.hidden_reason, "provider_change");
      assert.deepEqual(await notices(tx, owner, app), [
        {
          kind: "arcade_app_hidden",
          actor_id: null,
          target_title: "Pixel Quest",
        },
      ]);

      await claim(tx, reviewer, "rereview", app);
      await personaPlay(tx, reviewer, release, 180);
      await tx.query(
        "select (public.decide_arcade_rereview($1, 'passed', '{}', null, null, $2::jsonb)).decision",
        [app, JSON.stringify(CHECKLIST)],
      );
      state = await appRow(tx, app);
      assert.equal(state.status, "listed");
      assert.equal(state.hidden_reason, null);
      const kinds = (await notices(tx, owner, app))
        .map((notice) => notice.kind)
        .sort();
      assert.deepEqual(kinds, ["arcade_app_hidden", "arcade_app_restored"]);
      // The developer's timeline says it was listed again, not that a
      // re-review passed.
      const ownerKinds = (await ownerView(tx, owner, app)).events.map(
        (event) => event.kind,
      );
      assert.ok(ownerKinds.includes("relisted"));
      assert.equal(ownerKinds.includes("rereview_passed"), false);
      // The new host is what was certified: the next check keeps it listed.
      const [{ provider }] = await tx.query<{ provider: string }>(
        "select approved_fingerprint ->> 'provider' as provider from public.arcade_releases where id = $1",
        [release],
      );
      assert.equal(provider, "vercel.app");
      await staffCheck(tx, reviewer, app, release, "staff", moved);
      assert.equal((await appRow(tx, app)).status, "listed");
      const player = await person(tx);
      assert.ok(await launch(tx, player, "live", slug), "playable again");
    });
  },
);

test(
  "suspension needs no passkey and resolves the case; restoring needs one",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, slug } = await liveGame(tx);
      const moderator = await staffMember(tx, { reviewer: false });
      const player = await person(tx);
      const other = await liveGame(tx, {
        url: "https://other-quest.example.com/play/",
      });

      await act(tx, "authenticated", player);
      const [{ id: report }] = await tx.query<{ id: string }>(
        "select public.report_arcade_app($1, 'SCAM', 'Pede a senha do banco.', null) as id",
        [app],
      );
      const [{ id: elsewhere }] = await tx.query<{ id: string }>(
        "select public.report_arcade_app($1, 'SPAM', null, null) as id",
        [other.app],
      );

      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(tx, MODERATE, [app, "suspend", null, null, []]),
        "42501 not_reviewer",
      );
      await act(tx, "authenticated", moderator, { passkey: false });
      assert.equal(
        await refusal(tx, MODERATE, [
          app,
          "suspend",
          "golpe",
          null,
          [report, elsewhere],
        ]),
        "22023 report " + elsewhere + " is not about this",
        "a report about another game is not this case's",
      );
      assert.equal(
        await refusal(tx, MODERATE, [
          app,
          "suspend",
          "golpe",
          "phishing",
          [report],
        ]),
        null,
      );
      assert.equal((await appRow(tx, app)).status, "suspended");
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(
          tx,
          "select public.launch_arcade_app('live', $1, 'desktop', 'pt-BR')",
          [slug],
        ),
        "42501 not_playable",
      );

      await asSuperuser(tx);
      const [closed] = await tx.query<{ status: string }>(
        "select status::text from public.reports where id = $1",
        [report],
      );
      assert.equal(closed.status, "RESOLVED");
      const lines = await auditLines(tx, app);
      assert.equal(lines[0].action, "ARCADE_APP_SUSPENDED");
      assert.equal(lines[0].reason, "golpe");
      assert.deepEqual(lines[0].metadata.report_ids, [report]);
      const [resolvedLine] = await tx.query<{ by: string }>(
        "select metadata ->> 'by' as by from public.moderation_actions where report_id = $1 and action = 'REPORT_RESOLVED'",
        [report],
      );
      assert.equal(resolvedLine.by, "ARCADE_APP_SUSPENDED");
      assert.deepEqual(await notices(tx, owner, app), [
        {
          kind: "arcade_app_suspended",
          actor_id: null,
          target_title: "Pixel Quest",
        },
      ]);
      assert.deepEqual((await timeline(tx, app)).at(-1), {
        kind: "suspended",
        actor_id: moderator,
      });

      // Suspending again changes nothing.
      await act(tx, "authenticated", moderator, { passkey: false });
      await tx.query(MODERATE, [app, "suspend", "de novo", null, []]);
      assert.equal(
        (await auditLines(tx, app)).filter(
          (line) => line.action === "ARCADE_APP_SUSPENDED",
        ).length,
        1,
      );

      // Restoring makes it playable again: a passkey session.
      await act(tx, "authenticated", moderator, { passkey: false });
      assert.equal(
        await refusal(tx, MODERATE, [app, "restore", null, null, []]),
        "42501 passkey_required",
      );
      await act(tx, "authenticated", moderator, PASSKEY);
      assert.equal(
        await refusal(tx, MODERATE, [app, "restore", null, null, [report]]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, MODERATE, [app, "restore", "engano", null, []]),
        null,
      );
      const state = await appRow(tx, app);
      assert.equal(state.status, "listed");
      assert.equal(state.next_check_due, true, "re-checked within the minute");
      assert.equal(
        (await notices(tx, owner, app))[0].kind,
        "arcade_app_restored",
      );

      // Nobody acts on their own game.
      await asSuperuser(tx);
      await tx.query(
        "update public.profiles set role = 'MODERATOR' where id = $1",
        [owner],
      );
      await act(tx, "authenticated", owner, PASSKEY);
      assert.equal(
        await refusal(tx, MODERATE, [app, "suspend", null, null, []]),
        "42501 own_app",
      );
      assert.equal(
        await refusal(tx, FLAG, ["app", app, true, null]),
        "42501 own_app",
      );
    });
  },
);

test(
  "the kill switch: a global flag is an admin's, clearing any flag needs a passkey",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, slug } = await liveGame(tx);
      const moderator = await staffMember(tx, { reviewer: false });
      const admin = await staffMember(tx, { role: "ADMIN", reviewer: false });
      const player = await person(tx);
      const playable = async () => {
        await act(tx, "authenticated", player);
        return (
          (await refusal(
            tx,
            "select public.launch_arcade_app('live', $1, 'desktop', 'pt-BR')",
            [slug],
          )) === null
        );
      };

      // Global: admins only, and no passkey to stop everything.
      await act(tx, "authenticated", moderator, { passkey: false });
      assert.equal(
        await refusal(tx, FLAG, ["global", null, true, "incident"]),
        "42501 admin_required",
      );
      await act(tx, "authenticated", admin, { passkey: false });
      assert.equal(
        await refusal(tx, FLAG, ["global", app, true, "incident"]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, FLAG, ["global", null, true, "incident"]),
        null,
      );
      assert.equal(
        await refusal(tx, FLAG, ["global", null, true, "again"]),
        null,
      );
      await asSuperuser(tx);
      const [{ active }] = await tx.query<{ active: number }>(
        "select count(*)::int as active from private.arcade_flags where level = 'global' and cleared_at is null",
      );
      assert.equal(active, 1);
      assert.equal(await playable(), false);
      await act(tx, "authenticated", admin, { passkey: false });
      assert.equal(
        await refusal(tx, FLAG, ["global", null, false, null]),
        "42501 passkey_required",
      );
      await act(tx, "authenticated", admin, PASSKEY);
      assert.equal(
        await refusal(tx, FLAG, ["global", null, false, "over"]),
        null,
      );
      assert.equal(await playable(), true);
      await asSuperuser(tx);
      const globalLines = await tx.query<{
        action: string;
        target_profile_id: string | null;
      }>(
        `select action, target_profile_id from public.moderation_actions
        where moderator_id = $1 and metadata ->> 'level' = 'global' order by action desc`,
        [admin],
      );
      assert.deepEqual(globalLines, [
        { action: "ARCADE_FLAG_SET", target_profile_id: null },
        { action: "ARCADE_FLAG_CLEARED", target_profile_id: null },
      ]);

      // One game: any staff member, at once, without a passkey; the developer
      // is told as for a suspension.
      await act(tx, "authenticated", moderator, { passkey: false });
      assert.equal(
        await refusal(tx, FLAG, ["app", null, true, null]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, FLAG, ["app", app, true, "phishing"]),
        null,
      );
      assert.equal(await playable(), false);
      assert.equal(
        (await notices(tx, owner, app))[0].kind,
        "arcade_app_suspended",
      );
      assert.equal((await timeline(tx, app)).at(-1)?.kind, "flagged");
      await act(tx, "authenticated", moderator, { passkey: false });
      assert.equal(
        await refusal(tx, FLAG, ["app", app, false, null]),
        "42501 passkey_required",
      );
      await act(tx, "authenticated", moderator, PASSKEY);
      assert.equal(await refusal(tx, FLAG, ["app", app, false, null]), null);
      assert.equal(await playable(), true);
      assert.equal(
        (await notices(tx, owner, app))[0].kind,
        "arcade_app_restored",
      );
      assert.deepEqual(
        (await auditLines(tx, app)).map((line) => line.action).sort(),
        ["ARCADE_FLAG_CLEARED", "ARCADE_FLAG_SET"],
      );
    });
  },
);

test(
  "access, the denylist and the settings: admins on a passkey session, adding a host by anyone",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const moderator = await staffMember(tx, { reviewer: false });
      const admin = await staffMember(tx, { role: "ADMIN", reviewer: false });
      const someone = await person(tx);
      const ACCESS = "select public.set_arcade_access($1, $2, $3, $4)";
      const DENY = "select public.set_arcade_host_denylist($1, $2, $3)";
      const SETTINGS =
        "select public.set_arcade_settings($1::jsonb) as settings";

      await act(tx, "authenticated", moderator, PASSKEY);
      assert.equal(
        await refusal(tx, ACCESS, ["publisher", someone, true, null]),
        "42501 admin_required",
      );
      assert.equal(
        await refusal(tx, "select public.arcade_access_overview()"),
        "42501 admin_required",
      );
      await act(tx, "authenticated", admin, { passkey: false });
      assert.equal(
        await refusal(tx, ACCESS, ["publisher", someone, true, null]),
        "42501 passkey_required",
      );

      await act(tx, "authenticated", admin, PASSKEY);
      assert.equal(
        await refusal(tx, ACCESS, ["publisher", someone, true, "convite"]),
        null,
      );
      assert.equal(
        await refusal(tx, ACCESS, ["publisher", someone, true, "convite"]),
        null,
      );
      assert.equal(
        await refusal(tx, ACCESS, ["reviewer", someone, true, null]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, ACCESS, ["reviewer", moderator, true, null]),
        null,
      );
      assert.equal(
        await refusal(tx, ACCESS, [
          "publisher",
          "00000000-0000-0000-0000-000000000000",
          true,
          null,
        ]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, ACCESS, ["owner", someone, true, null]),
        "22023 fields_invalid",
      );
      await asSuperuser(tx);
      const accessLines = await tx.query<{ target_profile_id: string }>(
        "select target_profile_id from public.moderation_actions where moderator_id = $1 and action = 'ARCADE_ACCESS_CHANGED'",
        [admin],
      );
      assert.equal(accessLines.length, 2, "adding twice writes one line");

      // A host: any staff member adds it at once; lifting it is an admin's,
      // on a passkey session.
      await act(tx, "authenticated", moderator, { passkey: false });
      assert.equal(
        await refusal(tx, DENY, ["not a host", true, null]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, DENY, [" Evil-Games.Example.com ", true, "phishing"]),
        null,
      );
      assert.equal(
        await refusal(tx, DENY, ["evil-games.example.com", false, null]),
        "42501 admin_required",
      );
      await act(tx, "authenticated", admin, { passkey: false });
      assert.equal(
        await refusal(tx, DENY, ["evil-games.example.com", false, null]),
        "42501 passkey_required",
      );

      await act(tx, "authenticated", admin, PASSKEY);
      const [{ overview }] = await tx.query<{ overview: ArcadeAccessOverview }>(
        "select public.arcade_access_overview() as overview",
      );
      // 0130 adds the publisher blocks, 0131 the network denylist, 0132 how
      // the report holds stand against their caps.
      assert.deepEqual(Object.keys(overview).sort(), [
        "denylist",
        "global_kill",
        "network_denylist",
        "publisher_blocks",
        "publishers",
        "report_holds",
        "reviewers",
        "settings",
      ]);
      assert.ok(
        overview.publishers.some(
          (row) => row.profile_id === someone && row.note === "convite",
        ),
      );
      assert.ok(overview.reviewers.some((row) => row.profile_id === moderator));
      assert.ok(
        overview.denylist.some(
          (row) => row.pattern === "evil-games.example.com" && row.active,
        ),
      );
      assert.equal(
        await refusal(tx, DENY, ["evil-games.example.com", false, null]),
        null,
      );

      // The settings.
      assert.equal(
        await refusal(tx, SETTINGS, [JSON.stringify({ min_player_age: 11 })]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, SETTINGS, [JSON.stringify({ colour: "red" })]),
        "22023 fields_invalid",
      );
      // The terms and consent versions ship with their texts in a build; a
      // setting the build cannot satisfy would refuse every enable or every
      // consent, so the console cannot change them.
      for (const changes of [
        { terms_version: "2026-11-01" },
        { consent_version: "2026-11-01" },
        { min_player_age: 14, consent_version: "2026-11-01" },
      ])
        assert.equal(
          await refusal(tx, SETTINGS, [JSON.stringify(changes)]),
          "22023 fields_invalid",
        );
      const [{ settings }] = await tx.query<{
        settings: Record<string, unknown>;
      }>(SETTINGS, [JSON.stringify({ min_player_age: 14 })]);
      assert.equal(settings.min_player_age, 14);
      assert.equal(settings.consent_version, "2026-10-13");
      assert.equal(settings.terms_version, "2026-10-13");
      assert.equal(settings.require_staff_passkey, true);

      // Turning the passkey rule off is itself passkey-gated; once off, a
      // claim from a code-only session goes through.
      await tx.query(SETTINGS, [
        JSON.stringify({ require_staff_passkey: false }),
      ]);
      const { release } = await liveGame(tx).then(async (game) => {
        await act(tx, "authenticated", game.owner);
        const [draft] = await tx.query<{ id: string }>(
          "select id from public.save_arcade_release($1, null, $2::jsonb)",
          [
            game.app,
            JSON.stringify({
              entry_url: "https://pixel-quest.example.com/v2/",
              capabilities: [],
              scopes: [],
              orientation: "any",
              platforms: ["desktop"],
              third_parties: [],
              data_events_url: null,
              notes: "",
            }),
          ],
        );
        const [begun] = await tx.query<{
          check_id: string;
          check_token: string;
        }>("select * from public.begin_arcade_url_check($1, $2, 'submit')", [
          game.app,
          draft.id,
        ]);
        await act(tx, "backend");
        await tx.query(
          "select private.complete_arcade_url_check($1, $2, $3::jsonb)",
          [begun.check_id, begun.check_token, JSON.stringify(checkResult())],
        );
        await act(tx, "authenticated", game.owner);
        await tx.query(
          "select * from public.submit_arcade_release($1, $2, $3)",
          [game.app, draft.id, begun.check_id],
        );
        return { release: draft.id };
      });
      const reviewer = await staffMember(tx);
      await act(tx, "authenticated", reviewer, { passkey: false });
      assert.equal(
        await refusal(tx, "select public.claim_arcade_review('release', $1)", [
          release,
        ]),
        null,
      );
    });
  },
);

test("the published games read as staff see them", skip, async () => {
  await withRollback(async (tx) => {
    const { app, slug, release } = await liveGame(tx);
    const moderator = await staffMember(tx, { reviewer: false });
    const player = await person(tx);
    // The make-live check is the newest, as it would be outside one
    // transaction.
    await asSuperuser(tx);
    await tx.query(
      "update public.arcade_url_checks set completed_at = completed_at - interval '1 minute' where release_id = $1 and kind = 'submit'",
      [release],
    );
    await act(tx, "authenticated", player);
    await tx.query("select public.report_arcade_app($1, 'SPAM', null, null)", [
      app,
    ]);
    await act(tx, "authenticated", moderator, { passkey: false });
    await tx.query(FLAG, ["app", app, true, "checking"]);

    type Item = ArcadePublishedItem;
    const read = async (search: string | null) => {
      await act(tx, "authenticated", moderator);
      const [{ page }] = await tx.query<{
        page: { data: Item[]; next: string | null };
      }>("select public.arcade_published($1, null, 100) as page", [search]);
      return page;
    };
    for (const search of [slug, app, slug.toUpperCase()]) {
      const page = await read(search);
      const item = page.data.find((one) => one.app_id === app);
      assert.ok(item, `found by ${search}`);
      assert.deepEqual(Object.keys(item).sort(), [
        "app_id",
        "changed_since_approval",
        "data_events",
        "entry_url",
        "flagged",
        "hidden_reason",
        "icon_url",
        "last_check",
        "last_reviewed_at",
        "listed_at",
        "live_release_id",
        "name",
        "open_reports",
        "report_hold",
        "rereview",
        "slug",
        "status",
        "timeline",
      ]);
      assert.equal(item.name, "Pixel Quest");
      assert.equal(item.live_release_id, release);
      assert.equal(item.flagged, true);
      assert.equal(item.open_reports, 1);
      assert.equal(item.last_check?.kind, "make_live");
      assert.deepEqual(item.data_events, { pending: 0, failed: 0 });
      assert.equal(item.timeline[0].kind, "flagged");
    }
    assert.equal((await read("no-such-game-anywhere")).data.length, 0);
    await act(tx, "authenticated", player);
    assert.equal(
      await refusal(tx, "select public.arcade_published(null, null, 10)"),
      "42501 not_reviewer",
    );
    await act(tx, "authenticated", moderator);
    assert.equal(
      await refusal(tx, "select public.arcade_published(null, 'bad', 10)"),
      "22023 fields_invalid",
    );
  });
});

test(
  "a re-review passes only on a staff check the reviewer ran since the claim",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, release } = await liveGame(tx);
      const reviewer = await staffMember(tx);
      const colleague = await staffMember(tx, { reviewer: false });
      await claim(tx, reviewer, "rereview", app);
      await personaPlay(tx, reviewer, release, 200);
      const pass = [app, "passed", [], null, null, JSON.stringify(CHECKLIST)];
      const decide = async () => {
        await act(tx, "authenticated", reviewer, PASSKEY);
        return refusal(tx, DECIDE_REREVIEW, pass);
      };

      // The make-live check is the newest: the developer's, not the
      // reviewer's.
      assert.equal(await decide(), "55006 check_required");
      // The reviewer's own staff check, but from before the claim.
      await ageChecks(tx, release);
      await staffCheck(tx, reviewer, app, release, "staff");
      await ageChecks(tx, release, 1);
      assert.equal(await decide(), "55006 check_required");
      // A manual check the developer ran after the reviewer's, from wherever
      // they like, is never what the reviewer vouches for.
      await check(
        tx,
        owner,
        app,
        release,
        "manual",
        checkResult({ provider: "elsewhere.example", spki: "spki-dev" }),
      );
      assert.equal(await decide(), "55006 check_required");
      // Nor is another staff member's.
      await ageChecks(tx, release, 1);
      await staffCheck(tx, colleague, app, release, "staff");
      assert.equal(await decide(), "55006 check_required");
      // The reviewer's own, now: certified.
      await ageChecks(tx, release, 1);
      const own = await staffCheck(tx, reviewer, app, release, "staff");
      assert.equal(await decide(), null);
      await asSuperuser(tx);
      const [{ approved }] = await tx.query<{ approved: string }>(
        "select approved_check_id::text as approved from public.arcade_releases where id = $1",
        [release],
      );
      assert.equal(approved, own);
    });
  },
);

test(
  "a re-review scheduled by hand never reaches the developer",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, release } = await liveGame(tx);
      const moderator = await staffMember(tx, { reviewer: false });
      const reviewer = await staffMember(tx);
      // What the developer reads of the game and its live release: neither
      // the scheduling, the reviewer's checks nor a quiet pass moves any of
      // it. Everything is a day old, the approval included.
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_apps set updated_at = now() - interval '1 day' where id = $1",
        [app],
      );
      await tx.query(
        `update public.arcade_releases
            set updated_at = now() - interval '1 day', approved_at = now() - interval '1 day'
          where id = $1`,
        [release],
      );
      const readable = async () => {
        await act(tx, "authenticated", owner);
        const [row] = await tx.query<Record<string, unknown>>(
          `select a.updated_at as app_updated_at, r.updated_at as release_updated_at,
                  r.approved_check_id, r.approved_entry_sha256, r.approved_fingerprint
             from public.arcade_apps a
             join public.arcade_releases r on r.id = a.live_release_id
            where a.id = $1`,
          [app],
        );
        return row;
      };
      const lastCheck = async () =>
        (await ownerView(tx, owner, app)).releases[0].last_check;
      const before = await readable();

      await act(tx, "authenticated", moderator, { passkey: false });
      await tx.query(MODERATE, [
        app,
        "schedule_rereview",
        "cloaking?",
        null,
        [],
      ]);
      assert.deepEqual(await readable(), before, "scheduling");
      await claim(tx, reviewer, "rereview", app);
      await personaPlay(tx, reviewer, release, 200);
      // The reviewer's checks, of a page that is no longer the approved one,
      // read as scheduled ones and change nothing else the developer sees.
      const changed = checkResult({ sha: OTHER_SHA });
      await ageChecks(tx, release);
      await staffCheck(tx, reviewer, app, release, "approval", changed);
      assert.equal((await lastCheck())?.kind, "scheduled", "approval");
      await ageChecks(tx, release, 1);
      const certified = await staffCheck(
        tx,
        reviewer,
        app,
        release,
        "staff",
        changed,
      );
      const shown = await lastCheck();
      assert.equal(shown?.kind, "scheduled", "staff");
      assert.equal(shown?.changed_since_approval, true);
      assert.deepEqual(await readable(), before, "the reviewer's checks");

      await act(tx, "authenticated", reviewer, PASSKEY);
      const [decided] = await tx.query<{ check_id: string }>(
        `select v.check_id::text as check_id
           from public.decide_arcade_rereview($1, 'passed', '{}', null, null, $2::jsonb) v`,
        [app, JSON.stringify(CHECKLIST)],
      );
      assert.equal(decided.check_id, certified, "the review names its check");
      assert.deepEqual(await readable(), before, "a quiet pass");
      assert.equal((await lastCheck())?.changed_since_approval, true);
      const staffSide = (await timeline(tx, app)).map((event) => event.kind);
      assert.ok(staffSide.includes("rereview_scheduled"));
      assert.ok(staffSide.includes("rereview_passed"));

      const view = await ownerView(tx, owner, app);
      const kinds = view.events.map((event) => event.kind);
      assert.equal(kinds.includes("rereview_scheduled"), false);
      assert.equal(kinds.includes("rereview_passed"), false);
      assert.equal(view.notice, null);
      const [{ data }] = await tx.query<{
        data: {
          arcade_apps: {
            events: { kind: string }[];
            checks: { kind: string }[];
          }[];
        };
      }>("select public.export_account_data() as data");
      assert.equal(
        data.arcade_apps[0].events.some((event) =>
          event.kind.startsWith("rereview"),
        ),
        false,
      );
      const checkKinds = data.arcade_apps[0].checks.map((one) => one.kind);
      assert.equal(checkKinds.includes("staff"), false);
      assert.equal(checkKinds.includes("approval"), false);
      assert.equal(checkKinds.filter((kind) => kind === "scheduled").length, 2);
    });
  },
);

test(
  "a pass on a provider change certifies the new network, also where nothing was hidden",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { app, release } = await liveGame(tx);
      const reviewer = await staffMember(tx);
      const moved = checkResult({ provider: "vercel.app", spki: "spki-two" });
      // A game with a live release and no listed page is not hidden by a
      // provider change, but its re-check still asks for a re-review, and
      // its timeline shows the developer the change.
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_apps set status = 'draft' where id = $1",
        [app],
      );
      await claim(tx, reviewer, "rereview", app);
      await personaPlay(tx, reviewer, release, 200);
      await ageChecks(tx, release);
      const seen = await staffCheck(tx, reviewer, app, release, "staff", moved);
      let state = await appRow(tx, app);
      assert.equal(state.status, "draft");
      assert.ok(state.rereview_requested_at);
      assert.equal(
        (await timeline(tx, app)).some(
          (event) => event.kind === "provider_changed",
        ),
        true,
      );

      await act(tx, "authenticated", reviewer, PASSKEY);
      assert.equal(
        await refusal(tx, DECIDE_REREVIEW, [
          app,
          "passed",
          [],
          null,
          null,
          JSON.stringify(CHECKLIST),
        ]),
        null,
      );
      await asSuperuser(tx);
      const [row] = await tx.query<{ approved: string; provider: string }>(
        `select approved_check_id::text as approved,
                approved_fingerprint ->> 'provider' as provider
           from public.arcade_releases where id = $1`,
        [release],
      );
      assert.deepEqual(row, { approved: seen, provider: "vercel.app" });
      // The next check of that network asks for no other re-review.
      await staffCheck(tx, reviewer, app, release, "staff", moved);
      state = await appRow(tx, app);
      assert.equal(state.rereview_requested_at, null);
    });
  },
);

test(
  "a re-review that suspends needs no passkey and tells the developer why",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await liveGame(tx);
      const reviewer = await staffMember(tx);
      await claim(tx, reviewer, "rereview", app);
      await act(tx, "authenticated", reviewer, { passkey: false });
      assert.equal(
        await refusal(tx, DECIDE_REREVIEW, [
          app,
          "suspended",
          [],
          null,
          null,
          null,
        ]),
        "22023 fields_invalid",
        "a canned reason",
      );
      assert.equal(
        await refusal(tx, DECIDE_REREVIEW, [
          app,
          "suspended",
          ["credential_or_payment_form"],
          "Fake sign-in form on the title screen.",
          "seen through the VPN",
          null,
        ]),
        null,
      );
      const state = await appRow(tx, app);
      assert.equal(state.status, "suspended");
      assert.equal(state.rereview_requested_at, null);
      assert.equal(
        (await auditLines(tx, app)).at(-1)?.action,
        "ARCADE_APP_SUSPENDED",
      );
      assert.deepEqual(
        (await notices(tx, owner, app)).map((notice) => notice.kind),
        ["arcade_app_suspended"],
      );
      assert.equal((await timeline(tx, app)).at(-1)?.kind, "suspended");
      const view = await ownerView(tx, owner, app);
      assert.deepEqual(
        [view.notice?.kind, view.notice?.reason],
        ["suspended", "Fake sign-in form on the title screen."],
      );
      assert.ok(view.notice?.at);
    });
  },
);

test(
  "notices say only what is true: a flag on a suspended game, a restore under a flag",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await liveGame(tx);
      const moderator = await staffMember(tx, { reviewer: false });
      const player = await person(tx);
      const STATE = "select public.arcade_app_moderation_state($1) as state";
      const stateOf = async () => {
        await act(tx, "authenticated", moderator);
        const [{ state }] = await tx.query<{ state: unknown }>(STATE, [app]);
        return state;
      };
      const noticeRows = async () => {
        await asSuperuser(tx);
        return tx.query<{ id: string; kind: string }>(
          "select id::text, kind from public.notifications where recipient_id = $1 and target_id = $2 order by created_at, kind",
          [owner, app],
        );
      };

      // Where the game stands, for staff only.
      assert.deepEqual(await stateOf(), { status: "listed", flagged: false });
      await act(tx, "authenticated", moderator);
      const [{ state: none }] = await tx.query<{ state: unknown }>(STATE, [
        "00000000-0000-4000-8000-000000000000",
      ]);
      assert.equal(none, null);
      await act(tx, "authenticated", player);
      assert.equal(await refusal(tx, STATE, [app]), "42501 not_reviewer");

      // Suspended, with the reason the developer reads.
      await act(tx, "authenticated", moderator, { passkey: false });
      await tx.query(MODERATE, [app, "suspend", "scam", "internal", []]);
      const suspended = await noticeRows();
      assert.deepEqual(
        suspended.map((row) => row.kind),
        ["arcade_app_suspended"],
      );
      let view = await ownerView(tx, owner, app);
      assert.deepEqual(
        [view.notice?.kind, view.notice?.reason],
        ["suspended", "scam"],
      );

      // A flag on the suspended game: no second "suspended" push.
      await act(tx, "authenticated", moderator, { passkey: false });
      await tx.query(FLAG, ["app", app, true, "phishing"]);
      assert.deepEqual(await noticeRows(), suspended, "the same notice row");
      assert.deepEqual(await stateOf(), { status: "suspended", flagged: true });

      // Restored while the flag still holds it: not "back on Arcade".
      await act(tx, "authenticated", moderator, PASSKEY);
      await tx.query(MODERATE, [app, "restore", null, null, []]);
      assert.deepEqual(
        (await noticeRows()).map((row) => row.kind),
        ["arcade_app_suspended"],
      );
      view = await ownerView(tx, owner, app);
      assert.equal(view.status, "listed");
      assert.deepEqual(
        [view.notice?.kind, view.notice?.reason],
        ["flagged", "phishing"],
        "a flagged game is shown as flagged, not live",
      );

      // The flag cleared: playable, and told so.
      await act(tx, "authenticated", moderator, PASSKEY);
      await tx.query(FLAG, ["app", app, false, null]);
      assert.deepEqual((await noticeRows()).map((row) => row.kind).sort(), [
        "arcade_app_restored",
        "arcade_app_suspended",
      ]);
      view = await ownerView(tx, owner, app);
      assert.equal(view.notice, null);

      // A flag cleared on a game still suspended says nothing.
      await act(tx, "authenticated", moderator, { passkey: false });
      await tx.query(MODERATE, [app, "suspend", "again", null, []]);
      await tx.query(FLAG, ["app", app, true, "phishing"]);
      const before = await noticeRows();
      await act(tx, "authenticated", moderator, PASSKEY);
      await tx.query(FLAG, ["app", app, false, null]);
      assert.deepEqual(await noticeRows(), before);
    });
  },
);

test("staff reasons and notes take up to 1000 characters", skip, async () => {
  await withRollback(async (tx) => {
    const { app } = await liveGame(tx);
    const admin = await staffMember(tx, { role: "ADMIN", reviewer: false });
    const someone = await person(tx);
    const long = "r".repeat(1000);
    await act(tx, "authenticated", admin, PASSKEY);
    assert.equal(
      await refusalDetail(tx, FLAG, ["app", app, true, long + "r"]),
      "22023 fields_invalid reason",
    );
    assert.equal(await refusal(tx, FLAG, ["app", app, true, long]), null);
    assert.equal(
      await refusal(tx, "select public.set_arcade_access($1, $2, $3, $4)", [
        "publisher",
        someone,
        true,
        long,
      ]),
      null,
    );
    assert.equal(
      await refusal(tx, "select public.set_arcade_host_denylist($1, $2, $3)", [
        "long-reason.example.com",
        true,
        long,
      ]),
      null,
    );
  });
});
