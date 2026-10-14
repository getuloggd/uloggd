import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, withRollback, type Tx } from "./harness.mts";
import {
  CONSENT,
  SHA,
  act,
  approve,
  approvedListing,
  asSuperuser,
  check,
  consent,
  draftRelease,
  launch,
  listingFields,
  liveGame,
  person,
  refusal,
  refusalDetail,
  submitted,
} from "./arcade-fixtures.mts";

/**
 * Playing (db/migrations/0127_arcade.sql, arcade.md 4.2, 4.5, 4.6, 5.2 and
 * 7): who may open which frame, the launch's refusals, the notice, consent
 * and the identity claims, as players, the owner, a reviewer and strangers.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const LAUNCH = "select public.launch_arcade_app($1, $2, 'desktop', 'pt-BR')";
const POLICY = "select * from public.arcade_frame_policy($1, $2)";
const CLAIMS = "select public.arcade_identity_claims($1, $2) as claims";
const NONCE = "nonce_0123456789abcdef";

/** A named reviewer with an open claim and persona on a release (0128's rows). */
async function reviewer(tx: Tx, release: string, app: string, years = 35) {
  await asSuperuser(tx);
  const id = await person(tx, years);
  await tx.query(
    "update public.profiles set role = 'MODERATOR' where id = $1",
    [id],
  );
  await tx.query(
    "insert into private.arcade_reviewers (profile_id) values ($1)",
    [id],
  );
  const [review] = await tx.query<{ id: string; persona_subject: string }>(
    `insert into public.arcade_reviews (kind, app_id, release_id, reviewer_id, persona_subject,
                                        persona_nickname, claimed_until)
     values ('release', $1, $2, $3, gen_random_uuid(), 'RevisoraAudaz07', now() + interval '2 hours')
     returning id, persona_subject::text`,
    [app, release, id],
  );
  return { id, review: review.id, persona: review.persona_subject };
}

test(
  "a listed game launches for a player, with the contract's record",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const player = await person(tx, 20);
      const record = await launch(tx, player, "live", game.slug);
      assert.match(record.instance_id, /^[0-9a-f-]{36}$/);
      assert.match(record.frame_id, /^[A-Za-z0-9_-]{22}$/);
      assert.deepEqual(Object.keys(record).sort(), [
        "app_id",
        "capabilities",
        "controller",
        "entry_url",
        "frame_id",
        "game",
        "grant",
        "instance_id",
        "kind",
        "mode",
        "notice_required",
        "orientation",
        "origin",
        "platforms",
        "release_id",
        "role",
        "scopes",
        "suggested_nickname",
      ]);
      assert.equal(record.app_id, game.app);
      assert.equal(record.release_id, game.release);
      assert.equal(record.kind, "live");
      assert.equal(record.mode, "live");
      assert.equal(record.role, "player");
      assert.equal(record.origin, "https://pixel-quest.example.com");
      assert.equal(record.entry_url, "https://pixel-quest.example.com/play/");
      assert.deepEqual(record.scopes, ["identify"]);
      assert.deepEqual(record.game, {
        slug: game.slug,
        name: "Pixel Quest",
        icon_url: null,
        host: "pixel-quest.example.com",
      });
      assert.deepEqual(record.controller, {
        name: "Studio Exemplo Ltda",
        country: "BR",
        privacy_url: "https://studio.example.com/privacy",
        privacy_contact: "privacy@studio.example.com",
      });
      assert.equal(record.notice_required, true);
      assert.equal(record.grant, null);
      assert.match(
        String(record.suggested_nickname),
        /^\p{Lu}\p{L}+\p{Lu}\p{L}+\d{2}$/u,
      );

      // The frame policy pins the same origin, whoever asks, by slug.
      const [policy] = await tx.query<{
        origin: string;
        app_id: string;
        release_id: string;
      }>(POLICY, ["live", game.slug]);
      assert.deepEqual(policy, {
        origin: "https://pixel-quest.example.com",
        app_id: game.app,
        release_id: game.release,
      });
      for (const [kind, target] of [
        ["live", "no-such-game"],
        ["live", "Bad.Slug"],
        ["test", game.release],
        ["review", game.release],
        ["review", "not-a-uuid"],
        ["other", game.slug],
      ])
        assert.equal(
          (await tx.query(POLICY, [kind, target])).length,
          0,
          `${kind} ${target}`,
        );
      // Signed out, nothing at all.
      await act(tx, "anon");
      assert.equal(
        (await refusal(tx, POLICY, ["live", game.slug]))?.slice(0, 5),
        "42501",
      );
    });
  },
);

test(
  "launch refusals: age in every mode, birth date, suspension, the game's state",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx, { rating: "12" });
      // The Arcade floor (16) is larger than the rating's 12.
      const fifteen = await person(tx, 15);
      await act(tx, "authenticated", fifteen);
      assert.equal(
        await refusal(tx, LAUNCH, ["live", game.slug]),
        "42501 age_restricted",
      );
      // With the floor lowered to 12, a 15-year-old plays games rated 12
      // and 14, and a 13-year-old is refused the game rated 14.
      await asSuperuser(tx);
      await tx.query("update private.arcade_settings set min_player_age = 12");
      await act(tx, "authenticated", fifteen);
      await tx.query(LAUNCH, ["live", game.slug]);
      const rated14 = await liveGame(tx, {
        rating: "14",
        url: "https://second-game.example.com/",
      });
      await act(tx, "authenticated", fifteen);
      await tx.query(LAUNCH, ["live", rated14.slug]);
      const thirteen = await person(tx, 13);
      await act(tx, "authenticated", thirteen);
      assert.equal(
        await refusal(tx, LAUNCH, ["live", rated14.slug]),
        "42501 age_restricted",
      );
      await asSuperuser(tx);
      await tx.query("update private.arcade_settings set min_player_age = 16");

      const unknownAge = await person(tx, null);
      await act(tx, "authenticated", unknownAge);
      assert.equal(
        await refusal(tx, LAUNCH, ["live", game.slug]),
        "42501 birth_date_required",
      );

      const suspended = await person(tx, 30);
      await asSuperuser(tx);
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test suspension')",
        [suspended],
      );
      await act(tx, "authenticated", suspended);
      assert.equal(
        await refusal(tx, LAUNCH, ["live", game.slug]),
        "42501 account_suspended",
      );

      const player = await person(tx, 30);
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(tx, LAUNCH, ["live", "no-such-game"]),
        "P0002 app_not_found",
      );
      assert.equal(
        await refusal(tx, LAUNCH, ["arcade", game.slug]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(
          tx,
          "select public.launch_arcade_app('live', $1, 'console', 'pt-BR')",
          [game.slug],
        ),
        "22023 fields_invalid",
      );

      // An app flag, a global flag, a hidden app, a banned developer.
      await asSuperuser(tx);
      const [flag] = await tx.query<{ id: string }>(
        "insert into private.arcade_flags (level, app_id, reason) values ('app', $1, 'test') returning id",
        [game.app],
      );
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(tx, LAUNCH, ["live", game.slug]),
        "42501 not_playable",
      );
      assert.equal((await tx.query(POLICY, ["live", game.slug])).length, 0);
      await asSuperuser(tx);
      await tx.query(
        "update private.arcade_flags set cleared_at = now() where id = $1",
        [flag.id],
      );
      await tx.query(
        "insert into private.arcade_flags (level, reason) values ('global', 'kill')",
      );
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(tx, LAUNCH, ["live", rated14.slug]),
        "42501 not_playable",
      );
      await asSuperuser(tx);
      await tx.query(
        "update private.arcade_flags set cleared_at = now() where level = 'global'",
      );
      await tx.query(
        "update public.arcade_apps set status = 'hidden', hidden_reason = 'invariant' where id = $1",
        [game.app],
      );
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(tx, LAUNCH, ["live", game.slug]),
        "42501 not_playable",
      );
      await asSuperuser(tx);
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'developer banned')",
        [rated14.owner],
      );
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(tx, LAUNCH, ["live", rated14.slug]),
        "42501 not_playable",
      );
      assert.equal((await tx.query(POLICY, ["live", rated14.slug])).length, 0);
      // A host the denylist gains later stops the game at the next launch.
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_apps set status = 'listed', hidden_reason = null where id = $1",
        [game.app],
      );
      await tx.query(
        "insert into private.arcade_host_denylist (pattern, reason) values ('pixel-quest.example.com', 'abuse')",
      );
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(tx, LAUNCH, ["live", game.slug]),
        "42501 not_playable",
      );
    });
  },
);

test("launches are limited to sixty an hour per account", skip, async () => {
  await withRollback(async (tx) => {
    const game = await liveGame(tx);
    const player = await person(tx, 30);
    await act(tx, "authenticated", player);
    for (let i = 0; i < 60; i += 1) await tx.query(LAUNCH, ["live", game.slug]);
    assert.equal(
      (await refusal(tx, LAUNCH, ["live", game.slug]))?.slice(0, 5),
      "53400",
    );
  });
});

test(
  "the owner tests any release whose last check passed within a day, and nobody else",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const draft = await draftRelease(tx, game.owner, game.app, {
        notes: "next",
      });
      await act(tx, "authenticated", game.owner);
      assert.equal(
        await refusal(tx, LAUNCH, ["test", draft]),
        "55006 check_required",
      );
      assert.equal((await tx.query(POLICY, ["test", draft])).length, 0);
      await check(tx, game.owner, game.app, draft, "manual");
      const record = await launch(tx, game.owner, "test", draft);
      assert.equal(record.mode, "test");
      assert.equal(record.role, "owner");
      const [policy] = await tx.query<{ origin: string }>(POLICY, [
        "test",
        draft,
      ]);
      assert.equal(policy.origin, "https://pixel-quest.example.com");
      // The check is more than a day old: no frame, no launch.
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_url_checks set completed_at = now() - interval '25 hours' where release_id = $1",
        [draft],
      );
      await act(tx, "authenticated", game.owner);
      assert.equal(
        await refusal(tx, LAUNCH, ["test", draft]),
        "55006 check_required",
      );
      // An MFA-verified session is required.
      await check(tx, game.owner, game.app, draft, "manual");
      await act(tx, "authenticated", game.owner, { mfa: false });
      assert.equal(
        await refusal(tx, LAUNCH, ["test", draft]),
        "42501 mfa_required",
      );
      assert.equal((await tx.query(POLICY, ["test", draft])).length, 0);
      // Anyone else meets a release that does not exist.
      const stranger = await person(tx, 30);
      await act(tx, "authenticated", stranger);
      assert.equal(
        await refusal(tx, LAUNCH, ["test", draft]),
        "P0002 release_not_found",
      );
      assert.equal((await tx.query(POLICY, ["test", draft])).length, 0);
      // The age rule is applied in test mode too, though an owner is always
      // an adult (enabling needs 18) and so always meets it.
      await asSuperuser(tx);
      await tx.query("update private.arcade_settings set min_player_age = 18");
      await act(tx, "authenticated", game.owner);
      await tx.query(LAUNCH, ["test", draft]);
    });
  },
);

test(
  "a named reviewer holding the claim launches as the persona",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const next = await draftRelease(tx, game.owner, game.app, {
        notes: "for review",
      });
      await submitted(tx, game.owner, game.app, next);
      const staff = await reviewer(tx, next, game.app);
      const record = await launch(tx, staff.id, "review", next);
      assert.equal(record.role, "reviewer");
      assert.equal(record.mode, "live");
      assert.equal(record.suggested_nickname, "RevisoraAudaz07");
      const [policy] = await tx.query<{ release_id: string }>(POLICY, [
        "review",
        next,
      ]);
      assert.equal(policy.release_id, next);

      // Consent stores the persona's grant on the play, never in arcade_grants.
      await consent(tx, record.instance_id, "RevisoraAudaz07");
      assert.equal(
        (
          await tx.query(
            "select 1 from public.arcade_grants where profile_id = $1",
            [staff.id],
          )
        ).length,
        0,
      );
      const [claims] = await tx.query<{ claims: Record<string, unknown> }>(
        CLAIMS,
        [record.instance_id, NONCE],
      );
      assert.deepEqual(claims.claims, {
        aud: game.app,
        sub: staff.persona,
        nickname: "RevisoraAudaz07",
        scope: "identify",
        iid: record.instance_id,
        mode: "live",
      });

      // Refused: an expired claim, another moderator, the app's own owner, a
      // plain player, a session without its second factor.
      await act(tx, "authenticated", staff.id, { mfa: false });
      assert.equal(
        await refusal(tx, LAUNCH, ["review", next]),
        "42501 mfa_required",
      );
      const other = await person(tx, 30);
      await asSuperuser(tx);
      await tx.query(
        "update public.profiles set role = 'MODERATOR' where id = $1",
        [other],
      );
      await act(tx, "authenticated", other);
      assert.equal(
        await refusal(tx, LAUNCH, ["review", next]),
        "42501 not_reviewer",
      );
      await asSuperuser(tx);
      await tx.query(
        "insert into private.arcade_reviewers (profile_id) values ($1)",
        [other],
      );
      await act(tx, "authenticated", other);
      assert.equal(
        await refusal(tx, LAUNCH, ["review", next]),
        "42501 claim_required",
      );
      await asSuperuser(tx);
      await tx.query(
        "update public.profiles set role = 'MODERATOR' where id = $1",
        [game.owner],
      );
      await tx.query(
        "insert into private.arcade_reviewers (profile_id) values ($1)",
        [game.owner],
      );
      await act(tx, "authenticated", game.owner);
      assert.equal(
        await refusal(tx, LAUNCH, ["review", next]),
        "42501 own_app",
      );
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_reviews set claimed_until = now() - interval '1 second' where id = $1",
        [staff.review],
      );
      await act(tx, "authenticated", staff.id);
      assert.equal(
        await refusal(tx, LAUNCH, ["review", next]),
        "42501 claim_required",
      );
      assert.equal((await tx.query(POLICY, ["review", next])).length, 0);
      // The age rule holds for reviewers as well: a 17-year-old moderator
      // with the floor at 18 is refused.
      const young = await reviewer(tx, next, game.app, 17);
      await asSuperuser(tx);
      await tx.query("update private.arcade_settings set min_player_age = 18");
      await act(tx, "authenticated", young.id);
      assert.equal(
        await refusal(tx, LAUNCH, ["review", next]),
        "42501 age_restricted",
      );
      await asSuperuser(tx);
      await tx.query("update private.arcade_settings set min_player_age = 16");
      await act(tx, "authenticated", staff.id);
      // The running play closes when the claim is gone.
      const [state] = await tx.query<{
        state: { state: string; close_code: number };
      }>("select public.arcade_play_state($1, $2) as state", [
        record.instance_id,
        record.frame_id,
      ]);
      assert.deepEqual(
        [state.state.state, state.state.close_code],
        ["closed", 4010],
      );
    });
  },
);

test(
  "notice, consent and identity: only one's own recent play with identify",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const player = await person(tx, 30);
      const record = await launch(tx, player, "live", game.slug);
      const [context] = await tx.query<{ context: Record<string, unknown> }>(
        "select public.arcade_consent_context(instance => $1) as context",
        [record.instance_id],
      );
      assert.deepEqual(context.context, {
        game_name: "Pixel Quest",
        controller_name: "Studio Exemplo Ltda",
        controller_country: "BR",
        mode: "live",
      });
      assert.equal(
        await refusal(tx, "select public.read_arcade_player($1)", [
          record.instance_id,
        ]),
        "42501 grant_required",
      );
      assert.equal(
        await refusal(tx, CLAIMS, [record.instance_id, NONCE]),
        "42501 grant_required",
      );
      await tx.query("select public.accept_arcade_notice($1)", [
        record.instance_id,
      ]);

      // Consent: declared scopes, a valid nickname, the current text version.
      const grant = (
        scopes: string[],
        nickname: string,
        version = CONSENT,
        sha = SHA,
      ) =>
        refusal(
          tx,
          "select public.grant_arcade_scopes($1, $2::text[], $3, $4, $5)",
          [record.instance_id, scopes, nickname, version, sha],
        );
      assert.equal(await grant(["profile"], "Lontra"), "22023 fields_invalid");
      assert.equal(await grant([], "Lontra"), "22023 fields_invalid");
      assert.equal(await grant(["identify"], "L"), "22023 nickname_invalid");
      assert.equal(
        await grant(["identify"], " Lontra"),
        "22023 nickname_invalid",
      );
      assert.equal(
        await grant(["identify"], "Lon" + String.fromCharCode(0x200b) + "tra"),
        "22023 nickname_invalid",
      );
      assert.equal(
        await grant(["identify"], "Lontra", "2020-01-01"),
        "22023 fields_invalid",
      );
      assert.equal(
        await grant(["identify"], "Lontra", CONSENT, "nope"),
        "22023 fields_invalid",
      );
      const answer = await consent(tx, record.instance_id, "Lontra Veloz");
      assert.deepEqual(answer, {
        scopes: ["identify"],
        nickname: "Lontra Veloz",
      });
      const [stored] = await tx.query<{
        consent_version: string;
        consent_sha256: string;
        subject: string;
      }>(
        "select consent_version, consent_sha256, subject::text from public.arcade_grants where profile_id = $1",
        [player],
      );
      assert.equal(stored.consent_version, CONSENT);
      assert.equal(stored.consent_sha256, SHA);

      const [who] = await tx.query<{ who: { id: string; nickname: string } }>(
        "select public.read_arcade_player($1) as who",
        [record.instance_id],
      );
      assert.deepEqual(who.who, {
        id: stored.subject,
        nickname: "Lontra Veloz",
      });
      assert.equal(
        await refusal(tx, CLAIMS, [record.instance_id, "short"]),
        "22023 nonce_invalid",
      );
      assert.equal(
        await refusal(tx, CLAIMS, [
          record.instance_id,
          "bad nonce with spaces!!",
        ]),
        "22023 nonce_invalid",
      );
      const [claims] = await tx.query<{ claims: Record<string, unknown> }>(
        CLAIMS,
        [record.instance_id, NONCE],
      );
      assert.deepEqual(claims.claims, {
        aud: game.app,
        sub: stored.subject,
        nickname: "Lontra Veloz",
        scope: "identify",
        iid: record.instance_id,
        mode: "live",
      });
      // One every three seconds.
      assert.equal(
        (await refusal(tx, CLAIMS, [record.instance_id, NONCE]))?.slice(0, 5),
        "53400",
      );

      // The next launch knows the grant and the notice.
      const again = await launch(tx, player, "live", game.slug);
      assert.deepEqual(again.grant, {
        scopes: ["identify"],
        nickname: "Lontra Veloz",
      });
      assert.equal(again.notice_required, false);

      // Nobody else's play: not another player, not the anonymous role.
      const stranger = await person(tx, 30);
      await act(tx, "authenticated", stranger);
      assert.equal(
        await refusal(tx, CLAIMS, [record.instance_id, NONCE]),
        "P0002 play_not_found",
      );
      assert.equal(
        await refusal(tx, "select public.read_arcade_player($1)", [
          record.instance_id,
        ]),
        "P0002 play_not_found",
      );
      assert.equal(
        await refusal(
          tx,
          "select public.arcade_consent_context(instance => $1)",
          [record.instance_id],
        ),
        "P0002 play_not_found",
      );
      // Grants, notices and plays are private, even to the game's developer.
      for (const viewer of [stranger, game.owner]) {
        await act(tx, "authenticated", viewer);
        for (const table of ["arcade_grants", "arcade_notices", "arcade_plays"])
          assert.equal(
            (
              await tx.query(
                `select 1 from public.${table} where profile_id = $1`,
                [player],
              )
            ).length,
            0,
            `${table} as ${viewer}`,
          );
      }
      await act(tx, "anon");
      assert.equal(
        (await refusal(tx, "select * from public.arcade_grants"))?.slice(0, 5),
        "42501",
      );

      // An inactive play gives no tokens: ended, or silent for three minutes.
      await act(tx, "authenticated", player);
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_plays set last_seen_at = now() - interval '4 minutes' where id = $1",
        [again.instance_id],
      );
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(tx, CLAIMS, [again.instance_id, NONCE]),
        "42501 play_inactive",
      );
      await tx.query("select public.end_arcade_play($1, $2, 30)", [
        record.instance_id,
        record.frame_id,
      ]);
      assert.equal(
        await refusal(tx, CLAIMS, [record.instance_id, NONCE]),
        "42501 play_inactive",
      );

      // A revoked grant gives no tokens either.
      const third = await launch(tx, player, "live", game.slug);
      await tx.query("select public.revoke_arcade_grant($1)", [game.app]);
      assert.equal(
        await refusal(tx, CLAIMS, [third.instance_id, NONCE]),
        "42501 grant_required",
      );
    });
  },
);

test(
  "the consent names the store page the launch showed, not one approved or saved since",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const player = await person(tx, 30);
      const context = async (who: string, instance: string) => {
        await act(tx, "authenticated", who);
        const [row] = await tx.query<{ context: Record<string, unknown> }>(
          "select public.arcade_consent_context(instance => $1) as context",
          [instance],
        );
        return row.context;
      };
      const record = await launch(tx, player, "live", game.slug);

      // While the game runs, staff approve a new store page under another
      // name and controller. The consent still names what the launch showed.
      await approvedListing(tx, game.owner, game.app, {
        name: "Outra Aventura",
        controller_name: "Outro Estudio Ltda",
        controller_country: "PT",
      });
      assert.deepEqual(await context(player, record.instance_id), {
        game_name: "Pixel Quest",
        controller_name: "Studio Exemplo Ltda",
        controller_country: "BR",
        mode: "live",
      });
      // A launch from now on shows, and names, the new page.
      const later = await launch(tx, player, "live", game.slug);
      assert.equal((later.game as { name: string }).name, "Outra Aventura");
      assert.deepEqual(await context(player, later.instance_id), {
        game_name: "Outra Aventura",
        controller_name: "Outro Estudio Ltda",
        controller_country: "PT",
        mode: "live",
      });

      // The owner is shown the newest revision; a draft saved during the
      // test play does not change what its consent names.
      const next = await draftRelease(tx, game.owner, game.app, {
        notes: "next",
      });
      await check(tx, game.owner, game.app, next, "manual");
      const trial = await launch(tx, game.owner, "test", next);
      await act(tx, "authenticated", game.owner);
      await tx.query(
        "select id from public.save_arcade_listing($1, $2::jsonb)",
        [
          game.app,
          JSON.stringify(
            listingFields({
              name: "Terceira Ideia",
              controller_name: "Terceiro Estudio Ltda",
            }),
          ),
        ],
      );
      assert.deepEqual(await context(game.owner, trial.instance_id), {
        game_name: "Outra Aventura",
        controller_name: "Outro Estudio Ltda",
        controller_country: "PT",
        mode: "test",
      });

      // A play that kept no store page has nothing to consent to.
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_plays set listing_id = null where id = $1",
        [record.instance_id],
      );
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(
          tx,
          "select public.arcade_consent_context(instance => $1)",
          [record.instance_id],
        ),
        "P0002 listing_not_found",
      );
    });
  },
);

test(
  "a game without identify gives no identity, whatever was granted",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const next = await draftRelease(tx, game.owner, game.app, {
        scopes: [],
        data_events_url: null,
        notes: "no identity",
      });
      await check(tx, game.owner, game.app, next, "manual");
      const record = await launch(tx, game.owner, "test", next);
      assert.equal(
        await refusal(
          tx,
          "select public.grant_arcade_scopes($1, array['identify'], 'Dona', $2, $3)",
          [record.instance_id, CONSENT, SHA],
        ),
        "42501 scope_not_declared",
      );
      assert.equal(
        await refusal(tx, CLAIMS, [record.instance_id, NONCE]),
        "42501 scope_not_declared",
      );
    });
  },
);

test(
  "heartbeats: state of the play, scopes, and seconds credited no faster than time",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const player = await person(tx, 30);
      const record = await launch(tx, player, "live", game.slug);
      await consent(tx, record.instance_id);
      const STATE = "select public.arcade_play_state($1, $2) as state";
      const [ok] = await tx.query<{ state: Record<string, unknown> }>(STATE, [
        record.instance_id,
        record.frame_id,
      ]);
      assert.deepEqual(ok.state, {
        state: "ok",
        close_code: null,
        scopes: ["identify"],
        app_id: game.app,
        slug: game.slug,
      });
      assert.equal(
        await refusal(tx, STATE, [
          record.instance_id,
          "AAAAAAAAAAAAAAAAAAAAAA",
        ]),
        "P0002 play_not_found",
      );
      // Two minutes on the server's clock, a host claiming ten: two are credited.
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_plays set last_seen_at = now() - interval '120 seconds' where id = $1",
        [record.instance_id],
      );
      await act(tx, "authenticated", player);
      await tx.query("select public.touch_arcade_play($1, $2, 600)", [
        record.instance_id,
        record.frame_id,
      ]);
      const [seconds] = await tx.query<{ active_seconds: number }>(
        "select active_seconds from public.arcade_plays where id = $1",
        [record.instance_id],
      );
      assert.equal(seconds.active_seconds, 120);
      // Revoked: still running, without scopes (GRANT_UPDATE, not a close).
      await tx.query("select public.revoke_arcade_grant($1)", [game.app]);
      const [revoked] = await tx.query<{
        state: { state: string; scopes: string[] };
      }>(STATE, [record.instance_id, record.frame_id]);
      assert.deepEqual([revoked.state.state, revoked.state.scopes], ["ok", []]);
      // Killed: closed with 4010.
      await asSuperuser(tx);
      await tx.query(
        "insert into private.arcade_flags (level, app_id, reason) values ('app', $1, 'kill')",
        [game.app],
      );
      await act(tx, "authenticated", player);
      const [killed] = await tx.query<{
        state: { state: string; close_code: number };
      }>("select public.touch_arcade_play($1, $2, 30) as state", [
        record.instance_id,
        record.frame_id,
      ]);
      assert.deepEqual(
        [killed.state.state, killed.state.close_code],
        ["closed", 4010],
      );
      // Ending twice is fine; an ended play is closed.
      await tx.query("select public.end_arcade_play($1, $2, 0)", [
        record.instance_id,
        record.frame_id,
      ]);
      await tx.query("select public.end_arcade_play($1, $2, 0)", [
        record.instance_id,
        record.frame_id,
      ]);
    });
  },
);

test(
  "nicknames: valid, rate-limited, and only on a live grant",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const player = await person(tx, 30);
      const record = await launch(tx, player, "live", game.slug);
      const RENAME = "select public.set_arcade_nickname($1, $2) as grant";
      assert.equal(
        await refusal(tx, RENAME, [game.app, "Novo Nome"]),
        "42501 grant_required",
      );
      await consent(tx, record.instance_id);
      assert.equal(
        await refusal(tx, RENAME, [game.app, "x"]),
        "22023 nickname_invalid",
      );
      const [renamed] = await tx.query<{ grant: Record<string, unknown> }>(
        RENAME,
        [game.app, "Novo Nome"],
      );
      assert.equal(renamed.grant.nickname, "Novo Nome");
      assert.equal(renamed.grant.slug, game.slug);
      assert.equal(renamed.grant.name, "Pixel Quest");
      for (let i = 0; i < 9; i += 1)
        await tx.query(RENAME, [game.app, `Nome ${i}`]);
      assert.equal(
        (await refusal(tx, RENAME, [game.app, "Nome final"]))?.slice(0, 5),
        "53400",
      );
      const [list] = await tx.query<{
        grants: { data: { app_id: string; nickname: string }[] };
      }>("select public.arcade_grants() as grants");
      assert.deepEqual(
        list.grants.data.map((g) => [g.app_id, g.nickname]),
        [[game.app, "Nome 8"]],
      );
    });
  },
);

test(
  "an approved release waiting to go live does not open for players",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const next = await draftRelease(tx, game.owner, game.app, {
        notes: "later",
      });
      await submitted(tx, game.owner, game.app, next);
      await approve(tx, next);
      const player = await person(tx, 30);
      const record = await launch(tx, player, "live", game.slug);
      assert.equal(
        record.release_id,
        game.release,
        "a player got the release that is not live",
      );
    });
  },
);

test(
  "a reviewer's play ends with the review right: demoted, unnamed or decided",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const next = await draftRelease(tx, game.owner, game.app, {
        notes: "for review",
      });
      await submitted(tx, game.owner, game.app, next);
      const staff = await reviewer(tx, next, game.app);
      const record = await launch(tx, staff.id, "review", next);
      await consent(tx, record.instance_id, "RevisoraAudaz07");
      const TOUCH = "select public.touch_arcade_play($1, $2, 0) as state";
      const closedAfter = async (change: string, undo: string) => {
        await asSuperuser(tx);
        await tx.query(change, [staff.id, staff.review]);
        await act(tx, "authenticated", staff.id);
        const [touched] = await tx.query<{ state: { state: string } }>(TOUCH, [
          record.instance_id,
          record.frame_id,
        ]);
        const identity = await refusal(tx, CLAIMS, [record.instance_id, NONCE]);
        await asSuperuser(tx);
        await tx.query(undo, [staff.id, staff.review]);
        return [touched.state.state, identity];
      };
      await act(tx, "authenticated", staff.id);
      assert.equal(
        (
          await tx.query<{ state: { state: string } }>(TOUCH, [
            record.instance_id,
            record.frame_id,
          ])
        )[0].state.state,
        "ok",
      );

      // No longer staff.
      assert.deepEqual(
        await closedAfter(
          "update public.profiles set role = 'USER' where id = $1 and $2::uuid is not null",
          "update public.profiles set role = 'MODERATOR' where id = $1 and $2::uuid is not null",
        ),
        ["closed", "42501 not_playable"],
      );
      // No longer a named reviewer.
      assert.deepEqual(
        await closedAfter(
          "delete from private.arcade_reviewers where profile_id = $1 and $2::uuid is not null",
          "insert into private.arcade_reviewers (profile_id) select $1 where $2::uuid is not null",
        ),
        ["closed", "42501 not_playable"],
      );
      // The review decided: identity stops at once, not three minutes on.
      assert.deepEqual(
        await closedAfter(
          "update public.arcade_reviews set decided_at = now() where id = $2 and $1::uuid is not null",
          "update public.arcade_reviews set decided_at = null where id = $2 and $1::uuid is not null",
        ),
        ["closed", "42501 not_playable"],
      );
      // With everything back, the play goes on.
      await act(tx, "authenticated", staff.id);
      assert.equal(
        await refusal(tx, CLAIMS, [record.instance_id, NONCE]),
        null,
      );
    });
  },
);

test(
  "heartbeats in quick succession earn nothing they did not spend",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const player = await person(tx, 30);
      const record = await launch(tx, player, "live", game.slug);
      for (let i = 0; i < 5; i += 1) {
        await asSuperuser(tx);
        await tx.query(
          "update public.arcade_plays set last_seen_at = now() - interval '10 milliseconds' where id = $1",
          [record.instance_id],
        );
        await act(tx, "authenticated", player);
        await tx.query("select public.touch_arcade_play($1, $2, 120)", [
          record.instance_id,
          record.frame_id,
        ]);
      }
      await asSuperuser(tx);
      const [{ active_seconds }] = await tx.query<{ active_seconds: number }>(
        "select active_seconds from public.arcade_plays where id = $1",
        [record.instance_id],
      );
      assert.equal(active_seconds, 0, "five beats 10 ms apart are not 5 s");
    });
  },
);

test(
  "the approved store page's rating binds a reviewer shown a draft rated lower",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx, { rating: "16" });
      // The developer drafts the page again, rated L; a lower rating waits
      // for its approval.
      await act(tx, "authenticated", game.owner);
      await tx.query(
        `select id from public.save_arcade_listing($1, (
           select to_jsonb(l) - 'id' - 'app_id' - 'number' - 'status' - 'created_at'
                  - 'updated_at' - 'submitted_at' - 'decided_at'
             from public.arcade_listings l where l.id = $2
         ) || '{"age_rating": "L"}'::jsonb)`,
        [game.app, game.listing],
      );
      const next = await draftRelease(tx, game.owner, game.app, {
        notes: "for review",
      });
      await submitted(tx, game.owner, game.app, next);
      await asSuperuser(tx);
      await tx.query("update private.arcade_settings set min_player_age = 12");
      const young = await reviewer(tx, next, game.app, 13);
      await act(tx, "authenticated", young.id);
      assert.equal(
        await refusal(tx, LAUNCH, ["review", next]),
        "42501 age_restricted",
      );
      const player = await person(tx, 13);
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(tx, LAUNCH, ["live", game.slug]),
        "42501 age_restricted",
      );
    });
  },
);

test("a denied host closes running plays of every kind", skip, async () => {
  await withRollback(async (tx) => {
    const game = await liveGame(tx);
    const player = await person(tx, 30);
    const record = await launch(tx, player, "live", game.slug);
    await consent(tx, record.instance_id);
    await asSuperuser(tx);
    await tx.query(
      "insert into private.arcade_host_denylist (pattern, reason) values ('pixel-quest.example.com', 'phishing')",
    );
    await act(tx, "authenticated", player);
    const [state] = await tx.query<{ state: { state: string } }>(
      "select public.touch_arcade_play($1, $2, 0) as state",
      [record.instance_id, record.frame_id],
    );
    assert.equal(state.state.state, "closed");
    assert.equal(
      await refusal(tx, CLAIMS, [record.instance_id, NONCE]),
      "42501 not_playable",
    );
    assert.equal(
      await refusal(tx, LAUNCH, ["live", game.slug]),
      "42501 not_playable",
    );
  });
});

test("a nickname cannot be drawn in invisible characters", skip, async () => {
  await withRollback(async (tx) => {
    const game = await liveGame(tx);
    const player = await person(tx, 30);
    const record = await launch(tx, player, "live", game.slug);
    const CONSENT_AS = `select public.grant_arcade_scopes($1, array['identify'], $2, '${CONSENT}', '${SHA}')`;
    for (const nickname of [
      "\u3164\u3164",
      "a\u00ad\u00ad",
      "Nome\u180e",
      "Ab\u034f",
      "\u115f\u1160x",
      "x\uffa0y",
      "Tag\u{e0041}",
    ])
      assert.equal(
        await refusalDetail(tx, CONSENT_AS, [record.instance_id, nickname]),
        "22023 nickname_invalid nickname",
        JSON.stringify(nickname),
      );
    assert.equal(
      await refusal(tx, CONSENT_AS, [record.instance_id, "Lontra Veloz"]),
      null,
    );
  });
});
