import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, withRollback } from "./harness.mts";
import {
  OTHER_SHA,
  SHA,
  TERMS,
  act,
  approve,
  approvedListing,
  arcadeApp,
  arcadeSettings,
  asSuperuser,
  check,
  developer,
  developerApp,
  draftGame,
  draftRelease,
  freshSlug,
  launch,
  listingFields,
  liveGame,
  makeLive,
  person,
  refusal,
  refusalDetail,
  refusalHint,
  releaseFields,
  setOverride,
  submitted,
} from "./arcade-fixtures.mts";
import { PASSKEY, staffMember } from "./arcade-staff-fixtures.mts";

/**
 * Who may publish on Arcade (db/migrations/0130, arcade.md 2.2 and 9.1): the
 * switches and how they move, open publishing and its app limit, publisher
 * blocks, accepting a new version of the developer terms, and the ceiling
 * on the development URL route's host lookups, as the accounts that would
 * try.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const SETTINGS = "select public.set_arcade_settings($1::jsonb) as settings";
const OVERVIEW = "select public.arcade_access_overview() as overview";
const ELIGIBILITY = "select public.arcade_eligibility() as facts";
const ENABLE = "select * from public.enable_arcade_app($1, $2, $3, $4)";
const BLOCK = "select public.set_arcade_publisher_block($1, $2, $3)";
const ACCEPT = "select public.accept_arcade_terms($1, $2) as terms";
const LOOKUP = "select public.claim_arcade_override_lookup($1)";
const SAVE_LISTING = "select id from public.save_arcade_listing($1, $2::jsonb)";
const SUBMIT_LISTING = "select id from public.submit_arcade_listing($1)";
const SAVE = "select * from public.save_arcade_release($1, $2, $3::jsonb)";
const SUBMIT = "select * from public.submit_arcade_release($1, $2, $3)";
const LIVE = "select * from public.set_arcade_live_release($1, $2, $3)";
const OVERRIDE = "select public.set_arcade_dev_override($1, $2, $3)";

type Eligibility = {
  eligible: boolean;
  allowlisted: boolean;
  open_publishing: boolean;
  blocked: boolean;
  terms: { current: string; accepted: string | null };
  arcade_apps: { used: number; limit: number | null };
};

async function eligibility(tx: Parameters<typeof act>[0], who: string) {
  await act(tx, "authenticated", who);
  const [row] = await tx.query<{ facts: Eligibility }>(ELIGIBILITY);
  return row.facts;
}

/** The settings audit lines an ADMIN wrote. */
async function settingsLines(tx: Parameters<typeof act>[0], admin: string) {
  await asSuperuser(tx);
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from public.moderation_actions
      where moderator_id = $1 and action = 'ARCADE_ACCESS_CHANGED' and metadata ->> 'access' = 'settings'`,
    [admin],
  );
  return row.n;
}

test(
  "the switches: an ADMIN moves them, a passkey only to turn one on, and open publishing waits for the terms counsel approved",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const admin = await staffMember(tx, { role: "ADMIN", reviewer: false });
      const moderator = await staffMember(tx, { reviewer: false });
      const change = async (changes: unknown, passkey = true, who = admin) => {
        await act(tx, "authenticated", who, { passkey });
        return refusalDetail(tx, SETTINGS, [JSON.stringify(changes)]);
      };
      const settings = async (changes: unknown, passkey = true) => {
        await act(tx, "authenticated", admin, { passkey });
        const [row] = await tx.query<{ settings: Record<string, unknown> }>(
          SETTINGS,
          [JSON.stringify(changes)],
        );
        return row.settings;
      };

      // Every switch is off until an ADMIN turns it on; the readiness value
      // only a migration sets reads as null.
      await act(tx, "authenticated", admin, PASSKEY);
      const [{ overview }] = await tx.query<{
        overview: { settings: Record<string, unknown> };
      }>(OVERVIEW);
      assert.deepEqual(Object.keys(overview.settings).sort(), [
        "allow_idn",
        "consent_version",
        "min_domain_age_days",
        "min_player_age",
        "network_lookups",
        "open_publisher_app_limit",
        "open_publishing",
        "open_publishing_min_terms",
        "report_hold_child_safety_daily_cap",
        "report_hold_daily_cap",
        "report_hold_mode",
        "report_hold_threshold",
        "report_hold_window_hours",
        "require_staff_passkey",
        "rereview_sample_size",
        "terms_version",
      ]);
      assert.deepEqual(
        {
          open_publishing: overview.settings.open_publishing,
          open_publishing_min_terms:
            overview.settings.open_publishing_min_terms,
          open_publisher_app_limit: overview.settings.open_publisher_app_limit,
          allow_idn: overview.settings.allow_idn,
          network_lookups: overview.settings.network_lookups,
          min_domain_age_days: overview.settings.min_domain_age_days,
          report_hold_mode: overview.settings.report_hold_mode,
          report_hold_threshold: overview.settings.report_hold_threshold,
          report_hold_window_hours: overview.settings.report_hold_window_hours,
          report_hold_daily_cap: overview.settings.report_hold_daily_cap,
        },
        {
          open_publishing: false,
          open_publishing_min_terms: null,
          open_publisher_app_limit: 3,
          allow_idn: false,
          network_lookups: false,
          min_domain_age_days: 0,
          report_hold_mode: "off",
          report_hold_threshold: 3,
          report_hold_window_hours: 24,
          report_hold_daily_cap: 5,
        },
      );

      // Staff who are not ADMIN change nothing, a restrictive change
      // included; nobody signed out reaches the function.
      assert.equal(
        await change({ allow_idn: false }, true, moderator),
        "42501 admin_required",
      );
      await act(tx, "anon");
      assert.equal(
        (
          await refusal(tx, SETTINGS, [JSON.stringify({ allow_idn: false })])
        )?.slice(0, 5),
        "42501",
      );

      // Without a passkey an ADMIN only turns switches off.
      const before = await settingsLines(tx, admin);
      for (const changes of [
        { open_publishing: false },
        { report_hold_mode: "off" },
        {
          open_publishing: false,
          allow_idn: false,
          network_lookups: false,
          report_hold_mode: "off",
        },
      ])
        assert.equal(
          await change(changes, false),
          null,
          JSON.stringify(changes),
        );
      assert.equal(await settingsLines(tx, admin), before + 3);
      for (const changes of [
        { allow_idn: true },
        { network_lookups: true },
        { report_hold_mode: "child_safety" },
        {},
        "off",
        { open_publishing: false, report_hold_daily_cap: 0 },
        { open_publishing: false, colour: "red" },
        { min_player_age: 18 },
      ])
        assert.equal(
          await change(changes, false),
          "42501 passkey_required",
          JSON.stringify(changes),
        );

      // Open publishing waits for the terms counsel approved: a version a
      // migration names, at or before the current one.
      assert.equal(
        await change({ open_publishing: true }),
        "55006 terms_not_ready",
      );
      await arcadeSettings(tx, { open_publishing_min_terms: "2099-01-01" });
      assert.equal(
        await change({ open_publishing: true }),
        "55006 terms_not_ready",
      );
      await arcadeSettings(tx, { open_publishing_min_terms: TERMS });
      assert.equal(
        (await settings({ open_publishing: true })).open_publishing,
        true,
      );
      assert.equal(
        (await settings({ open_publishing: false }, false)).open_publishing,
        false,
      );
      // The readiness value and the versions are not settings.
      for (const key of [
        "open_publishing_min_terms",
        "terms_version",
        "consent_version",
      ])
        assert.equal(
          await change({ [key]: TERMS }),
          `22023 fields_invalid ${key}`,
        );

      // Each value inside its range, else DETAIL names the key; nothing is
      // written for a refused change.
      const lines = await settingsLines(tx, admin);
      const outOfRange: [Record<string, unknown>, string][] = [
        [{ open_publishing: "yes" }, "open_publishing"],
        [{ allow_idn: null }, "allow_idn"],
        [{ network_lookups: 1 }, "network_lookups"],
        [{ open_publisher_app_limit: 0 }, "open_publisher_app_limit"],
        [{ open_publisher_app_limit: 11 }, "open_publisher_app_limit"],
        [{ open_publisher_app_limit: "3" }, "open_publisher_app_limit"],
        [{ min_domain_age_days: -1 }, "min_domain_age_days"],
        [{ min_domain_age_days: 91 }, "min_domain_age_days"],
        [{ min_domain_age_days: 1.5 }, "min_domain_age_days"],
        [{ report_hold_mode: "sometimes" }, "report_hold_mode"],
        [{ report_hold_mode: 1 }, "report_hold_mode"],
        [{ report_hold_mode: null }, "report_hold_mode"],
        [{ report_hold_threshold: 1.9 }, "report_hold_threshold"],
        [{ report_hold_threshold: 20.1 }, "report_hold_threshold"],
        [{ report_hold_threshold: 2.55 }, "report_hold_threshold"],
        [{ report_hold_threshold: "3" }, "report_hold_threshold"],
        [{ report_hold_threshold: null }, "report_hold_threshold"],
        [{ report_hold_window_hours: 0 }, "report_hold_window_hours"],
        [{ report_hold_window_hours: 169 }, "report_hold_window_hours"],
        [{ report_hold_daily_cap: 51 }, "report_hold_daily_cap"],
        [{ report_hold_daily_cap: -1 }, "report_hold_daily_cap"],
      ];
      for (const [changes, field] of outOfRange)
        assert.equal(
          await change(changes),
          `22023 fields_invalid ${field}`,
          JSON.stringify(changes),
        );
      assert.equal(await settingsLines(tx, admin), lines);

      // Both ends of every range.
      const high = await settings({
        open_publisher_app_limit: 10,
        min_domain_age_days: 90,
        report_hold_mode: "all",
        report_hold_threshold: 20,
        report_hold_window_hours: 168,
        report_hold_daily_cap: 50,
        allow_idn: true,
        network_lookups: true,
      });
      assert.deepEqual(
        [
          high.open_publisher_app_limit,
          high.min_domain_age_days,
          high.report_hold_mode,
          high.report_hold_threshold,
          high.report_hold_window_hours,
          high.report_hold_daily_cap,
          high.allow_idn,
          high.network_lookups,
        ],
        [10, 90, "all", 20, 168, 50, true, true],
      );
      const low = await settings({
        open_publisher_app_limit: 1,
        min_domain_age_days: 0,
        report_hold_mode: "child_safety",
        report_hold_threshold: 2.5,
        report_hold_window_hours: 1,
        report_hold_daily_cap: 0,
      });
      assert.deepEqual(
        [
          low.open_publisher_app_limit,
          low.min_domain_age_days,
          low.report_hold_mode,
          low.report_hold_threshold,
          low.report_hold_window_hours,
          low.report_hold_daily_cap,
        ],
        [1, 0, "child_safety", 2.5, 1, 0],
      );
      assert.equal(await settingsLines(tx, admin), lines + 2);
    });
  },
);

test(
  "open publishing: an account that is not invited enables up to the limit, an invited one has none",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const outsider = await developer(tx, { allowlisted: false });
      const apps: string[] = [];
      for (let i = 0; i < 4; i += 1)
        apps.push(await developerApp(tx, outsider, `Open ${i}`));

      // Off: an account that is not invited is refused first, as before.
      await act(tx, "authenticated", outsider);
      assert.equal(
        await refusal(tx, ENABLE, [apps[0], freshSlug(), TERMS, SHA]),
        "42501 not_allowlisted",
      );
      let facts = await eligibility(tx, outsider);
      assert.equal(facts.eligible, false);
      assert.equal(facts.open_publishing, false);
      assert.deepEqual(facts.arcade_apps, { used: 0, limit: 3 });
      const noTwoFactor = await developer(tx, {
        allowlisted: false,
        twoFactor: false,
      });
      const noTwoFactorApp = await developerApp(tx, noTwoFactor);
      await act(tx, "authenticated", noTwoFactor);
      assert.equal(
        await refusal(tx, ENABLE, [noTwoFactorApp, freshSlug(), TERMS, SHA]),
        "42501 not_allowlisted",
      );

      // On, with a limit of two.
      await arcadeSettings(tx, {
        open_publishing: true,
        open_publisher_app_limit: 2,
      });
      facts = await eligibility(tx, outsider);
      assert.equal(facts.eligible, true);
      assert.equal(facts.open_publishing, true);
      assert.deepEqual(facts.arcade_apps, { used: 0, limit: 2 });
      await act(tx, "authenticated", outsider);
      await tx.query(ENABLE, [apps[0], freshSlug("open"), TERMS, SHA]);
      await tx.query(ENABLE, [apps[1], freshSlug("open"), TERMS, SHA]);
      facts = await eligibility(tx, outsider);
      assert.equal(facts.eligible, false);
      assert.deepEqual(facts.arcade_apps, { used: 2, limit: 2 });
      await act(tx, "authenticated", outsider);
      assert.equal(
        await refusal(tx, ENABLE, [apps[2], freshSlug(), TERMS, SHA]),
        "55006 arcade_app_limit",
      );
      // The limit comes after the account's own facts and before the terms.
      assert.equal(
        await refusal(tx, ENABLE, [apps[2], freshSlug(), "2025-01-01", SHA]),
        "55006 arcade_app_limit",
      );
      await act(tx, "authenticated", outsider, { mfa: false });
      assert.equal(
        await refusal(tx, ENABLE, [apps[2], freshSlug(), TERMS, SHA]),
        "42501 mfa_required",
      );
      // With the switch on, the account's facts come in their order.
      await act(tx, "authenticated", noTwoFactor);
      assert.equal(
        await refusal(tx, ENABLE, [noTwoFactorApp, freshSlug(), TERMS, SHA]),
        "42501 two_factor_required",
      );

      // A game removed no longer counts.
      await act(tx, "authenticated", outsider);
      await tx.query("select * from public.remove_arcade_app($1)", [apps[0]]);
      facts = await eligibility(tx, outsider);
      assert.deepEqual(facts.arcade_apps, { used: 1, limit: 2 });
      await act(tx, "authenticated", outsider);
      await tx.query(ENABLE, [apps[2], freshSlug("open"), TERMS, SHA]);
      assert.equal(
        await refusal(tx, ENABLE, [apps[3], freshSlug(), TERMS, SHA]),
        "55006 arcade_app_limit",
      );

      // An invited account is held to no limit.
      const invited = await developer(tx);
      const invitedApps: string[] = [];
      for (let i = 0; i < 3; i += 1)
        invitedApps.push(await developerApp(tx, invited, `Invited ${i}`));
      await act(tx, "authenticated", invited);
      for (const app of invitedApps)
        await tx.query(ENABLE, [app, freshSlug("invited"), TERMS, SHA]);
      facts = await eligibility(tx, invited);
      assert.equal(facts.eligible, true);
      assert.deepEqual(facts.arcade_apps, { used: 3, limit: null });

      // Turned off again, the account that is not invited keeps its games
      // and enables no more.
      await arcadeSettings(tx, { open_publishing: false });
      await act(tx, "authenticated", outsider);
      assert.equal(
        await refusal(tx, ENABLE, [apps[3], freshSlug(), TERMS, SHA]),
        "42501 not_allowlisted",
      );
      facts = await eligibility(tx, outsider);
      assert.equal(facts.eligible, false);
      assert.deepEqual(facts.arcade_apps, { used: 2, limit: 2 });
    });
  },
);

test(
  "turning open publishing off takes submitting and making live back to the invited accounts, and leaves drafts and live games alone",
  skip,
  async () => {
    await withRollback(async (tx) => {
      // An account nobody invited publishes while the switch is on: a live
      // game, a second release approved and waiting to go live, and a third
      // with a passing check, ready to submit.
      await arcadeSettings(tx, { open_publishing: true });
      const outsider = await developer(tx, { allowlisted: false });
      const app = await developerApp(tx, outsider, "Open game");
      const slug = freshSlug("open");
      await act(tx, "authenticated", outsider);
      await tx.query(ENABLE, [app, slug, TERMS, SHA]);
      const host = `https://${freshSlug("open")}.example.com`;
      await approvedListing(tx, outsider, app);
      const first = await draftRelease(tx, outsider, app, {
        entry_url: `${host}/v1/`,
      });
      await submitted(tx, outsider, app, first);
      await approve(tx, first);
      await makeLive(tx, outsider, app, first);
      const second = await draftRelease(tx, outsider, app, {
        entry_url: `${host}/v2/`,
      });
      await submitted(tx, outsider, app, second);
      await approve(tx, second);
      const third = await draftRelease(tx, outsider, app, {
        entry_url: `${host}/v3/`,
      });
      const thirdCheck = await check(tx, outsider, app, third, "submit");
      const secondCheck = await check(tx, outsider, app, second, "make_live");

      // Off, the emergency move: nothing new reaches reviewers or players.
      await arcadeSettings(tx, { open_publishing: false });
      await act(tx, "authenticated", outsider);
      assert.equal(
        await refusal(tx, SUBMIT, [app, third, thirdCheck.id]),
        "42501 not_allowlisted",
      );
      assert.equal(
        await refusal(tx, LIVE, [app, second, secondCheck.id]),
        "42501 not_allowlisted",
      );
      assert.equal(
        await refusal(tx, SAVE_LISTING, [
          app,
          JSON.stringify(listingFields({ name: "Open game 2" })),
        ]),
        null,
      );
      assert.equal(
        await refusal(tx, SUBMIT_LISTING, [app]),
        "42501 not_allowlisted",
      );
      // A block still comes first, and the invitation before the terms:
      // accepting a new version would not let the account publish.
      await arcadeSettings(tx, { terms_version: "2099-01-01" });
      await act(tx, "authenticated", outsider);
      assert.equal(
        await refusal(tx, SUBMIT, [app, third, thirdCheck.id]),
        "42501 not_allowlisted",
      );
      await arcadeSettings(tx, { terms_version: TERMS });
      const moderator = await staffMember(tx, { reviewer: false });
      await act(tx, "authenticated", moderator);
      await tx.query(BLOCK, [outsider, true, "Spam"]);
      await act(tx, "authenticated", outsider);
      assert.equal(
        await refusal(tx, SUBMIT, [app, third, thirdCheck.id]),
        "42501 publisher_blocked",
      );
      await asSuperuser(tx);
      await tx.query(
        "delete from private.arcade_publisher_blocks where profile_id = $1",
        [outsider],
      );

      // Drafts are still the account's to save and check.
      await act(tx, "authenticated", outsider);
      assert.equal(
        await refusal(tx, SAVE, [
          app,
          third,
          JSON.stringify(
            releaseFields({ entry_url: `${host}/v3/`, notes: "Later" }),
          ),
        ]),
        null,
      );
      const again = await check(tx, outsider, app, third, "submit");
      assert.equal(again.answer.passed, true);

      // The live game stays on the air.
      const player = await person(tx, 30);
      const record = await launch(tx, player, "live", slug);
      assert.ok(record.instance_id);
      await asSuperuser(tx);
      const [state] = await tx.query<{
        status: string;
        live_release_id: string;
      }>(
        "select status, live_release_id from public.arcade_apps where id = $1",
        [app],
      );
      assert.deepEqual(state, { status: "listed", live_release_id: first });

      // Invited, the same account goes on with the switch still off.
      await tx.query(
        "insert into private.arcade_publishers (profile_id) values ($1)",
        [outsider],
      );
      await act(tx, "authenticated", outsider);
      assert.equal(
        await refusal(tx, LIVE, [app, second, secondCheck.id]),
        null,
      );
    });
  },
);

test(
  "a publisher block: any staff member adds it, an ADMIN on a passkey session lifts it, and it stops every write towards publishing",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const { owner, app } = game;
      const draft = await draftRelease(tx, owner, app, {
        entry_url: "https://pixel-quest.example.com/v2/",
      });
      const draftCheck = await check(tx, owner, app, draft, "submit");
      const spare = await draftRelease(tx, owner, app, {
        entry_url: "https://pixel-quest.example.com/v3/",
      });
      await setOverride(tx, owner, app, draft, "http://localhost:5173/");
      const secondApp = await developerApp(tx, owner, "Second");
      const moderator = await staffMember(tx, { reviewer: false });
      const admin = await staffMember(tx, { role: "ADMIN", reviewer: false });
      const player = await person(tx, 30);
      const blockLines = async () => {
        await asSuperuser(tx);
        // One transaction gives every line the same time, so they are
        // compared as a set, in the order of their reasons.
        return tx.query<{
          moderator_id: string;
          reason: string | null;
          allowed: string;
        }>(
          `select moderator_id, reason, metadata ->> 'allowed' as allowed from public.moderation_actions
            where target_profile_id = $1 and action = 'ARCADE_ACCESS_CHANGED'
              and metadata ->> 'access' = 'publisher_block'
            order by reason nulls last, allowed`,
          [owner],
        );
      };

      // Who may block, and what a block needs.
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(tx, BLOCK, [owner, true, "Phishing"]),
        "42501 not_reviewer",
      );
      await act(tx, "anon");
      assert.equal(
        (await refusal(tx, BLOCK, [owner, true, "Phishing"]))?.slice(0, 5),
        "42501",
      );
      await act(tx, "authenticated", moderator, { passkey: false });
      for (const [values, field] of [
        [[owner, true, null], "reason"],
        [[owner, true, "   "], "reason"],
        [[owner, true, "x".repeat(1001)], "reason"],
        [[owner, true, "Bidi ‮ text"], "reason"],
        [[owner, null, "Phishing"], "blocked"],
        [
          ["00000000-0000-4000-8000-00000000dead", true, "Phishing"],
          "profile_id",
        ],
      ] as [unknown[], string][])
        assert.equal(
          await refusalDetail(tx, BLOCK, values),
          `22023 fields_invalid ${field}`,
          JSON.stringify(values),
        );
      // Any staff member blocks at once, without a passkey; the same block
      // again writes nothing, a new reason replaces the old one.
      assert.equal(await refusal(tx, BLOCK, [owner, true, "Phishing"]), null);
      await act(tx, "authenticated", moderator, { passkey: false });
      assert.equal(await refusal(tx, BLOCK, [owner, true, "Phishing"]), null);
      assert.equal(
        await refusal(tx, BLOCK, [owner, true, "Phishing pages"]),
        null,
      );
      assert.deepEqual(
        (await blockLines()).map((line) => [
          line.moderator_id,
          line.reason,
          line.allowed,
        ]),
        [
          [moderator, "Phishing", "false"],
          [moderator, "Phishing pages", "false"],
        ],
      );

      // The owner meets it on everything that builds towards publishing.
      const facts = await eligibility(tx, owner);
      assert.equal(facts.blocked, true);
      assert.equal(facts.eligible, false);
      await act(tx, "authenticated", owner);
      const writes: [string, unknown[]][] = [
        [ENABLE, [secondApp, freshSlug(), TERMS, SHA]],
        [SAVE_LISTING, [app, JSON.stringify(listingFields())]],
        [
          "select public.set_arcade_listing_media($1, 'icon', 0::smallint, null)",
          [app],
        ],
        [SUBMIT_LISTING, [app]],
        [
          SAVE,
          [
            app,
            null,
            JSON.stringify(
              releaseFields({
                entry_url: "https://pixel-quest.example.com/v4/",
              }),
            ),
          ],
        ],
        [
          "select * from public.begin_arcade_url_check($1, $2, 'manual')",
          [app, draft],
        ],
        [SUBMIT, [app, draft, draftCheck.id]],
        [LIVE, [app, draft, draftCheck.id]],
        [OVERRIDE, [app, draft, "http://localhost:5174/"]],
        [LOOKUP, [app]],
      ];
      for (const [sql, values] of writes)
        assert.equal(
          await refusal(tx, sql, values),
          "42501 publisher_blocked",
          sql,
        );

      // What it leaves alone: reading, withdrawing, clearing the development
      // URL, and the live game, for its players and for its owner.
      for (const [sql, values] of [
        ["select public.arcade_owner_view($1)", [app]],
        ["select public.arcade_dev_override($1)", [app]],
        ["select * from public.withdraw_arcade_release($1, $2)", [app, spare]],
        ["select public.clear_arcade_dev_override($1)", [app]],
      ] as [string, unknown[]][])
        assert.equal(await refusal(tx, sql, values), null, sql);
      assert.ok((await launch(tx, player, "live", game.slug)).instance_id);
      assert.ok((await launch(tx, owner, "live", game.slug)).instance_id);
      // Nobody reads the blocks directly, the blocked account included.
      for (const who of [owner, admin]) {
        await act(tx, "authenticated", who, PASSKEY);
        assert.equal(
          (
            await refusal(tx, "select * from private.arcade_publisher_blocks")
          )?.slice(0, 5),
          "42501",
        );
      }
      await act(tx, "backend");
      assert.equal(
        (
          await refusal(tx, "select * from private.arcade_publisher_blocks")
        )?.slice(0, 5),
        "42501",
      );

      // ADMIN reads the blocks; the account's export says since when.
      await act(tx, "authenticated", admin, PASSKEY);
      const [{ overview }] = await tx.query<{
        overview: {
          publisher_blocks: {
            profile_id: string;
            username: string | null;
            reason: string;
            added_at: string;
          }[];
        };
      }>(OVERVIEW);
      const listed = overview.publisher_blocks.find(
        (row) => row.profile_id === owner,
      );
      assert.ok(listed);
      assert.deepEqual(Object.keys(listed).sort(), [
        "added_at",
        "profile_id",
        "reason",
        "username",
      ]);
      assert.equal(listed.reason, "Phishing pages");
      await act(tx, "authenticated", owner);
      const [{ data }] = await tx.query<{
        data: { arcade_publisher_block: { since: string } | null };
      }>("select public.export_account_data() as data");
      assert.deepEqual(Object.keys(data.arcade_publisher_block ?? {}), [
        "since",
      ]);

      // Lifting it is an ADMIN's, on a passkey session.
      await act(tx, "authenticated", moderator, PASSKEY);
      assert.equal(
        await refusal(tx, BLOCK, [owner, false, null]),
        "42501 admin_required",
      );
      await act(tx, "authenticated", admin, { passkey: false });
      assert.equal(
        await refusal(tx, BLOCK, [owner, false, null]),
        "42501 passkey_required",
      );
      await act(tx, "authenticated", admin, PASSKEY);
      assert.equal(await refusal(tx, BLOCK, [owner, false, "Cleared"]), null);
      assert.equal(await refusal(tx, BLOCK, [owner, false, null]), null);
      assert.deepEqual(
        (await blockLines()).map((line) => [
          line.moderator_id,
          line.reason,
          line.allowed,
        ]),
        [
          [admin, "Cleared", "true"],
          [moderator, "Phishing", "false"],
          [moderator, "Phishing pages", "false"],
        ],
      );
      await act(tx, "authenticated", owner);
      assert.equal(
        await refusal(tx, SAVE_LISTING, [app, JSON.stringify(listingFields())]),
        null,
      );
      const [{ data: after }] = await tx.query<{
        data: { arcade_publisher_block: unknown };
      }>("select public.export_account_data() as data");
      assert.equal(after.arcade_publisher_block, null);

      // A blocked account may still take its game down.
      await act(tx, "authenticated", moderator);
      await tx.query(BLOCK, [owner, true, "Again"]);
      await act(tx, "authenticated", owner);
      assert.equal(
        await refusal(tx, "select * from public.remove_arcade_app($1)", [app]),
        null,
      );
    });
  },
);

test(
  "a new terms version is accepted again before anything is submitted or made live, and never asked before saving",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const NEXT = "2099-11-01";
      const game = await liveGame(tx);
      const { owner, app } = game;
      // An approved release ready to go live, and a draft ready to submit.
      const approved = await draftRelease(tx, owner, app, {
        entry_url: "https://pixel-quest.example.com/v2/",
      });
      await submitted(tx, owner, app, approved);
      await approve(tx, approved);
      const liveCheck = await check(tx, owner, app, approved, "make_live");
      const draft = await draftRelease(tx, owner, app, {
        entry_url: "https://pixel-quest.example.com/v3/",
      });
      const submitCheck = await check(tx, owner, app, draft, "submit");

      // A new version (the counsel revision's migration does this).
      await arcadeSettings(tx, { terms_version: NEXT });
      let facts = await eligibility(tx, owner);
      assert.deepEqual(facts.terms, { current: NEXT, accepted: TERMS });

      // Saving, checking and the development URL go on.
      await act(tx, "authenticated", owner);
      for (const [sql, values] of [
        [SAVE_LISTING, [app, JSON.stringify(listingFields())]],
        [
          SAVE,
          [
            app,
            draft,
            JSON.stringify(
              releaseFields({
                entry_url: "https://pixel-quest.example.com/v3/",
              }),
            ),
          ],
        ],
        [
          "select * from public.begin_arcade_url_check($1, $2, 'manual')",
          [app, draft],
        ],
        [OVERRIDE, [app, draft, "http://localhost:5173/"]],
        [LOOKUP, [app]],
      ] as [string, unknown[]][])
        assert.equal(await refusal(tx, sql, values), null, sql);
      // Submitting and making live wait for the new version.
      for (const [sql, values] of [
        [SUBMIT_LISTING, [app]],
        [SUBMIT, [app, draft, submitCheck.id]],
        [LIVE, [app, approved, liveCheck.id]],
      ] as [string, unknown[]][])
        assert.equal(
          await refusal(tx, sql, values),
          "42501 terms_required",
          sql,
        );

      // Accepting: the current version and the sha256 of what was shown, on
      // a session past its second factor, by an account not banned.
      for (const values of [
        [TERMS, SHA],
        [NEXT, "not-a-hash"],
        [NEXT, null],
        [null, SHA],
      ])
        assert.equal(
          await refusal(tx, ACCEPT, values),
          "42501 terms_required",
          JSON.stringify(values),
        );
      await act(tx, "authenticated", owner, { mfa: false });
      assert.equal(
        await refusal(tx, ACCEPT, [NEXT, SHA]),
        "42501 mfa_required",
      );
      await act(tx, "authenticated", null);
      assert.equal(await refusal(tx, ACCEPT, [NEXT, SHA]), "42501 not_owner");
      await act(tx, "anon");
      assert.equal(
        (await refusal(tx, ACCEPT, [NEXT, SHA]))?.slice(0, 5),
        "42501",
      );
      const banned = await developer(tx);
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test suspension')",
        [banned],
      );
      await act(tx, "authenticated", banned);
      assert.equal(await refusal(tx, ACCEPT, [NEXT, SHA]), "42501 banned");

      await act(tx, "authenticated", owner);
      const [{ terms }] = await tx.query<{ terms: unknown }>(ACCEPT, [
        NEXT,
        OTHER_SHA,
      ]);
      assert.deepEqual(terms, { current: NEXT, accepted: NEXT });
      facts = await eligibility(tx, owner);
      assert.deepEqual(facts.terms, { current: NEXT, accepted: NEXT });
      await act(tx, "authenticated", owner);
      for (const [sql, values] of [
        [SUBMIT_LISTING, [app]],
        [SUBMIT, [app, draft, submitCheck.id]],
        [LIVE, [app, approved, liveCheck.id]],
      ] as [string, unknown[]][])
        assert.equal(await refusal(tx, sql, values), null, sql);

      // Insert-only, as enabling records it.
      await asSuperuser(tx);
      const accepted = await tx.query<{ version: string; sha256: string }>(
        "select version, sha256 from private.arcade_developer_terms where profile_id = $1 order by version",
        [owner],
      );
      assert.deepEqual(accepted, [
        { version: TERMS, sha256: SHA },
        { version: NEXT, sha256: OTHER_SHA },
      ]);
      // Ten a day: the eleventh waits, and HINT says how long.
      await act(tx, "authenticated", owner);
      for (let i = 1; i < 10; i += 1)
        assert.equal(
          await refusal(tx, ACCEPT, [NEXT, OTHER_SHA]),
          null,
          `accept ${i + 1}`,
        );
      const limited = await refusalHint(tx, ACCEPT, [NEXT, OTHER_SHA]);
      assert.match(limited ?? "", /^53400 .* [1-9][0-9]*$/);
    });
  },
);

test(
  "the development URL route's host lookups: 60 an hour for an account, refused as the save would be",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await draftGame(tx);
      const { owner, app, release } = game;
      // A second game of the same account shares the account's lookups.
      const secondApp = await developerApp(tx, owner, "Second");
      await act(tx, "authenticated", owner);
      await tx.query(ENABLE, [secondApp, freshSlug("second"), TERMS, SHA]);
      const stranger = await developer(tx);

      await act(tx, "authenticated", stranger);
      assert.equal(await refusal(tx, LOOKUP, [app]), "42501 not_owner");
      await act(tx, "anon");
      assert.equal((await refusal(tx, LOOKUP, [app]))?.slice(0, 5), "42501");
      await act(tx, "authenticated", owner, { mfa: false });
      assert.equal(await refusal(tx, LOOKUP, [app]), "42501 mfa_required");
      await act(tx, "authenticated", owner);
      assert.equal(
        await refusal(tx, LOOKUP, ["00000000-0000-4000-8000-00000000dead"]),
        "P0002 app_not_found",
      );
      // The refusals above spent nothing: 59 on one game, one on the other.
      for (let i = 0; i < 59; i += 1)
        assert.equal(await refusal(tx, LOOKUP, [app]), null, `lookup ${i + 1}`);
      assert.equal(await refusal(tx, LOOKUP, [secondApp]), null);
      for (const target of [app, secondApp])
        assert.match(
          (await refusalHint(tx, LOOKUP, [target])) ?? "",
          /^53400 rate limit: arcade_override_lookup in [0-9]+s [1-9][0-9]*$/,
        );
      // The save's own 20 a day are a count of their own.
      assert.equal(
        (await setOverride(tx, owner, app, release, "http://localhost:5173/"))
          .changes_left,
        19,
      );
      // Another account's lookups are its own.
      const other = await arcadeApp(tx);
      await act(tx, "authenticated", other.owner);
      assert.equal(await refusal(tx, LOOKUP, [other.app]), null);
    });
  },
);
