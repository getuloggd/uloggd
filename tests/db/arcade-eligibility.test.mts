import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, withRollback } from "./harness.mts";
import {
  OTHER_SHA,
  SHA,
  TERMS,
  act,
  asSuperuser,
  developer,
  developerApp,
  freshSlug,
  refusal,
  refusalDetail,
} from "./arcade-fixtures.mts";

/**
 * Who may make a developer app an Arcade app, and which slugs it may take
 * (db/migrations/0127_arcade.sql, arcade.md 2.2 and 9.2), as the accounts
 * that would try.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const ENABLE = "select * from public.enable_arcade_app($1, $2, $3, $4)";

test(
  "an eligible developer enables Arcade, and the terms are recorded",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const owner = await developer(tx);
      const app = await developerApp(tx, owner);
      await act(tx, "authenticated", owner);
      const [facts] = await tx.query<{ facts: Record<string, unknown> }>(
        "select public.arcade_eligibility() as facts",
      );
      assert.deepEqual(facts.facts, {
        eligible: true,
        allowlisted: true,
        two_factor: true,
        mfa_session: true,
        email_verified: true,
        account_age_days: 60,
        adult: true,
        terms: { current: TERMS, accepted: null },
        banned: false,
        // 0130: invited, so no limit binds the games it may hold.
        open_publishing: false,
        blocked: false,
        arcade_apps: { used: 0, limit: null },
      });
      const slug = freshSlug("pixel");
      const [enabled] = await tx.query<{
        id: string;
        developer_app_id: string;
        profile_id: string;
        slug: string;
        status: string;
      }>(ENABLE, [app, slug, TERMS, SHA]);
      assert.equal(enabled.id, app);
      assert.equal(enabled.developer_app_id, app);
      assert.equal(enabled.profile_id, owner);
      assert.equal(enabled.slug, slug);
      assert.equal(enabled.status, "draft");
      const [after] = await tx.query<{
        facts: { terms: { accepted: string } };
      }>("select public.arcade_eligibility() as facts");
      assert.equal(after.facts.terms.accepted, TERMS);
      assert.equal(
        await refusal(tx, ENABLE, [app, freshSlug(), TERMS, SHA]),
        "55006 already_enabled",
      );

      // The owner's view of it: the contract's shape, empty but whole.
      const [view] = await tx.query<{ view: Record<string, unknown> }>(
        "select public.arcade_owner_view($1) as view",
        [app],
      );
      assert.equal(view.view.slug, slug);
      assert.deepEqual(view.view.listing, {
        approved: null,
        pending: null,
        draft: null,
        rejected: null,
      });
      assert.deepEqual(view.view.releases, []);
      // `held` (0129): events waiting for the game's first events URL.
      assert.deepEqual(view.view.data_events, {
        pending: 0,
        failed: 0,
        oldest_pending_at: null,
        held: 0,
      });
      assert.deepEqual(
        (view.view.events as { kind: string }[]).map((event) => event.kind),
        ["enabled"],
      );
      assert.equal(view.view.notice, null, "nothing holds a new game");
      // A developer app without an Arcade app reads as null, not a refusal.
      const other = await developerApp(tx, owner, "Second");
      await act(tx, "authenticated", owner);
      const [none] = await tx.query<{ view: unknown }>(
        "select public.arcade_owner_view($1) as view",
        [other],
      );
      assert.equal(none.view, null);

      // Acceptances are insert-only: a text changed under the same version
      // is a record of its own, and the first one is never overwritten.
      await asSuperuser(tx);
      await tx.query(
        "update private.arcade_developer_terms set accepted_at = now() - interval '1 day' where profile_id = $1",
        [owner],
      );
      const third = await developerApp(tx, owner, "Third");
      await act(tx, "authenticated", owner);
      await tx.query(ENABLE, [other, freshSlug("second"), TERMS, OTHER_SHA]);
      await tx.query(ENABLE, [third, freshSlug("third"), TERMS, SHA]);
      await asSuperuser(tx);
      const accepted = await tx.query<{ sha256: string; earlier: boolean }>(
        `select sha256, accepted_at < now() as earlier from private.arcade_developer_terms
          where profile_id = $1 order by accepted_at`,
        [owner],
      );
      assert.deepEqual(accepted, [
        { sha256: SHA, earlier: true },
        { sha256: OTHER_SHA, earlier: false },
      ]);
    });
  },
);

test("each eligibility criterion refuses on its own", skip, async () => {
  await withRollback(async (tx) => {
    const cases: [string, Parameters<typeof developer>[1], string][] = [
      ["not allowlisted", { allowlisted: false }, "42501 not_allowlisted"],
      ["two-factor off", { twoFactor: false }, "42501 two_factor_required"],
      ["email unverified", { emailVerified: false }, "42501 email_unverified"],
      ["29 days old", { ageDays: 29 }, "42501 account_too_new"],
      ["17 years of age", { years: 17 }, "42501 adult_required"],
      ["no birth date", { years: null }, "42501 adult_required"],
    ];
    for (const [label, facts, expected] of cases) {
      const owner = await developer(tx, facts);
      const app = await developerApp(tx, owner);
      await act(tx, "authenticated", owner);
      assert.equal(
        await refusal(tx, ENABLE, [app, freshSlug(), TERMS, SHA]),
        expected,
        label,
      );
      const [row] = await tx.query<{ facts: { eligible: boolean } }>(
        "select public.arcade_eligibility() as facts",
      );
      assert.equal(row.facts.eligible, false, label);
    }

    // A session that did not complete its second factor.
    const unverified = await developer(tx);
    const app = await developerApp(tx, unverified);
    await act(tx, "authenticated", unverified, { mfa: false });
    assert.equal(
      await refusal(tx, ENABLE, [app, freshSlug(), TERMS, SHA]),
      "42501 mfa_required",
    );

    // A site ban comes first.
    const banned = await developer(tx);
    const bannedApp = await developerApp(tx, banned);
    await tx.query(
      "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test suspension')",
      [banned],
    );
    await act(tx, "authenticated", banned);
    assert.equal(
      await refusal(tx, ENABLE, [bannedApp, freshSlug(), TERMS, SHA]),
      "42501 banned",
    );

    // The terms: the current version and a sha256 of what was shown.
    const owner = await developer(tx);
    const termsApp = await developerApp(tx, owner);
    await act(tx, "authenticated", owner);
    assert.equal(
      await refusal(tx, ENABLE, [termsApp, freshSlug(), "2025-01-01", SHA]),
      "42501 terms_required",
    );
    assert.equal(
      await refusal(tx, ENABLE, [termsApp, freshSlug(), TERMS, "not-a-hash"]),
      "42501 terms_required",
    );
  });
});

test("only the developer app's owner enables it", skip, async () => {
  await withRollback(async (tx) => {
    const owner = await developer(tx);
    const stranger = await developer(tx);
    const app = await developerApp(tx, owner);
    await act(tx, "authenticated", stranger);
    assert.equal(
      await refusal(tx, ENABLE, [app, freshSlug(), TERMS, SHA]),
      "42501 not_owner",
    );
    assert.equal(
      await refusal(tx, ENABLE, [
        "00000000-0000-4000-8000-00000000dead",
        freshSlug(),
        TERMS,
        SHA,
      ]),
      "P0002 app_not_found",
    );
    await act(tx, "anon");
    assert.equal(
      await refusal(tx, ENABLE, [app, freshSlug(), TERMS, SHA]),
      "42501 permission denied for function enable_arcade_app",
    );
    // Nobody reads another account's eligibility or app.
    await act(tx, "authenticated", owner);
    await tx.query(ENABLE, [app, freshSlug(), TERMS, SHA]);
    await act(tx, "authenticated", stranger);
    assert.equal(
      await refusal(tx, "select public.arcade_owner_view($1)", [app]),
      "42501 not_owner",
    );
    const seen = await tx.query(
      "select id from public.arcade_apps where id = $1",
      [app],
    );
    assert.equal(seen.length, 0);
  });
});

test(
  "slugs: the pattern, reserved words, taken and retired",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const owner = await developer(tx);
      const apps: string[] = [];
      for (let i = 0; i < 4; i += 1)
        apps.push(await developerApp(tx, owner, `App ${i}`));
      await act(tx, "authenticated", owner);
      for (const slug of [
        "a",
        "ab-",
        "-ab",
        "jogo!",
        "under_score",
        "a".repeat(41),
        "dot.ted",
        "",
      ])
        assert.equal(
          await refusal(tx, ENABLE, [apps[0], slug, TERMS, SHA]),
          "22023 slug_invalid",
          slug,
        );
      for (const slug of [
        "arcade",
        "admin-tools",
        "official-game",
        "uloggd-fan",
        "u1oggd",
        "play",
        "suporte",
      ])
        assert.equal(
          await refusal(tx, ENABLE, [apps[0], slug, TERMS, SHA]),
          "22023 slug_reserved",
          slug,
        );
      // Words inside other words are fine; whitespace and case are normalised.
      const [badminton] = await tx.query<{ slug: string }>(ENABLE, [
        apps[0],
        `  Badminton-${Date.now().toString(36)} `,
        TERMS,
        SHA,
      ]);
      assert.match(badminton.slug, /^badminton-/);
      assert.equal(
        await refusal(tx, ENABLE, [apps[1], badminton.slug, TERMS, SHA]),
        "55006 slug_taken",
      );

      // A removed app's slug is never given again.
      await tx.query("select * from public.remove_arcade_app($1)", [apps[0]]);
      await asSuperuser(tx);
      const [retired] = await tx.query<{ slug: string }>(
        "select slug from private.arcade_retired_slugs where app_id = $1",
        [apps[0]],
      );
      assert.equal(retired.slug, badminton.slug);
      // Even once the removed app's own row has gone (pruned 180 days on).
      await tx.query(
        "update public.arcade_apps set removed_at = now() - interval '181 days' where id = $1",
        [apps[0]],
      );
      await act(tx, "backend");
      await tx.query("select private.prune_arcade()");
      await asSuperuser(tx);
      assert.equal(
        (
          await tx.query("select 1 from public.arcade_apps where id = $1", [
            apps[0],
          ])
        ).length,
        0,
      );
      await act(tx, "authenticated", owner);
      assert.equal(
        await refusal(tx, ENABLE, [apps[1], badminton.slug, TERMS, SHA]),
        "55006 slug_taken",
      );
      // Nor is its id: the developer app that held it cannot become an
      // Arcade app again, which would inherit the old app's origins and the
      // `aud` its players' tokens carried.
      assert.equal(
        await refusal(tx, ENABLE, [apps[0], freshSlug("again"), TERMS, SHA]),
        "55006 already_enabled",
      );

      // DETAIL names the slug input.
      assert.equal(
        await refusalDetail(tx, ENABLE, [apps[2], "jogo!", TERMS, SHA]),
        "22023 slug_invalid slug",
      );
      assert.equal(
        await refusalDetail(tx, ENABLE, [apps[2], "admin-tools", TERMS, SHA]),
        "22023 slug_reserved slug",
      );
    });
  },
);

test(
  "enabling Arcade is limited to five times a day per account",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const owner = await developer(tx);
      const apps: string[] = [];
      for (let i = 0; i < 6; i += 1)
        apps.push(await developerApp(tx, owner, `App ${i}`));
      await act(tx, "authenticated", owner);
      for (let i = 0; i < 5; i += 1)
        await tx.query(ENABLE, [apps[i], freshSlug(`limit${i}`), TERMS, SHA]);
      assert.equal(
        (await refusal(tx, ENABLE, [apps[5], freshSlug(), TERMS, SHA]))?.slice(
          0,
          5,
        ),
        "53400",
      );
    });
  },
);
