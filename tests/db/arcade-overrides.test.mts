import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { hasDatabase, withRollback, type Tx } from "./harness.mts";
import {
  SHA,
  TERMS,
  act,
  asSuperuser,
  consent,
  deleteAccount,
  developerApp,
  draftGame,
  draftRelease,
  freshSlug,
  launch,
  listingFields,
  liveGame,
  person,
  refusal,
  refusalDetail,
  releaseFields,
  setOverride,
  submitted,
  type DevOverride,
} from "./arcade-fixtures.mts";
import { PASSKEY, claim, staffMember } from "./arcade-staff-fixtures.mts";

/**
 * The development URL, or owner override (db/migrations/0129_arcade_phase_1_5.sql):
 * one per app for 24 hours, set, read and cleared by its owner on an MFA
 * session, played by that owner alone as a test, closed the moment it stops
 * being usable. As
 * the owner, strangers, staff, ADMIN, signed out, banned and deleted.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const SET = "select public.set_arcade_dev_override($1, $2, $3) as override";
const GET = "select public.arcade_dev_override($1) as override";
const CLEAR = "select public.clear_arcade_dev_override($1)";
const POLICY = "select * from public.arcade_frame_policy($1, $2)";
const LAUNCH =
  "select public.launch_arcade_app($1, $2, 'desktop', 'pt-BR') as record";
const TOUCH = "select public.touch_arcade_play($1, $2, 0) as state";
const CLAIMS = "select public.arcade_identity_claims($1, $2) as claims";
const NONCE = "nonce_0123456789abcdef";
const LOCAL = "http://localhost:5173/";

type PlayState = { state: string; close_code: number | null };

async function read(tx: Tx, app: string) {
  const [row] = await tx.query<{ override: DevOverride | null }>(GET, [app]);
  return row.override;
}

/** The play row a launch wrote, as the superuser reads it. */
async function playRow(tx: Tx, instance: string) {
  await asSuperuser(tx);
  const [row] = await tx.query<{
    role: string;
    mode: string;
    via_override: boolean;
    origin: string;
    release_id: string;
  }>(
    "select role, mode, via_override, origin, release_id from public.arcade_plays where id = $1",
    [instance],
  );
  return row;
}

/**
 * An Arcade app written directly for `owner`, whatever their age, with a
 * store page rated `rating`, a draft release and a development URL set by
 * them. The caller is left as the owner.
 */
async function youngGame(tx: Tx, owner: string, rating: string) {
  const app = await developerApp(tx, owner);
  await tx.query(
    "insert into public.arcade_apps (id, developer_app_id, profile_id, slug) values ($1, $1, $2, $3)",
    [app, owner, freshSlug("young")],
  );
  await act(tx, "authenticated", owner);
  await tx.query("select id from public.save_arcade_listing($1, $2::jsonb)", [
    app,
    JSON.stringify(listingFields({ age_rating: rating })),
  ]);
  const release = await draftRelease(tx, owner, app, {
    entry_url: `https://${freshSlug("young")}.example.com/play/`,
  });
  await setOverride(tx, owner, app, release, LOCAL);
  return { owner, app, release };
}

/** Moves the app's development URL into the past, its 24 hours kept. */
async function expire(tx: Tx, app: string) {
  await asSuperuser(tx);
  await tx.query(
    `update public.arcade_dev_overrides
        set set_at = now() - interval '24 hours 1 minute', expires_at = now() - interval '1 minute'
      where app_id = $1`,
    [app],
  );
}

test(
  "only the owner sets, reads and clears a development URL, each on an MFA session",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await draftGame(tx);
      const stranger = await person(tx, 30);
      const moderator = await staffMember(tx);
      const admin = await staffMember(tx, { role: "ADMIN" });

      // Nothing set yet reads as null, not a refusal.
      await act(tx, "authenticated", game.owner);
      assert.equal(await read(tx, game.app), null);

      const saved = await setOverride(
        tx,
        game.owner,
        game.app,
        game.release,
        LOCAL,
      );
      assert.deepEqual(Object.keys(saved).sort(), [
        "blocked_reason",
        "changes_left",
        "expired",
        "expires_at",
        "host",
        "loopback",
        "origin",
        "ready",
        "release_id",
        "release_number",
        "set_at",
        "url",
      ]);
      assert.equal(saved.url, LOCAL);
      assert.equal(saved.origin, "http://localhost:5173");
      assert.equal(saved.host, "localhost:5173", "the host keeps its port");
      assert.equal(saved.loopback, true);
      assert.equal(saved.release_id, game.release);
      assert.equal(saved.release_number, 1);
      assert.equal(saved.expired, false);
      assert.equal(saved.ready, true);
      assert.equal(saved.blocked_reason, null);
      assert.equal(saved.changes_left, 19);
      assert.equal(
        (Date.parse(saved.expires_at) - Date.parse(saved.set_at)) / 3_600_000,
        24,
      );

      // On a session that passed its second factor the owner reads it, from
      // the function and from their own row.
      assert.deepEqual(await read(tx, game.app), saved);
      const own = await tx.query(
        "select app_id from public.arcade_dev_overrides where app_id = $1",
        [game.app],
      );
      assert.equal(own.length, 1, "the owner reads their own row");

      // With the password alone, none of it: the URL is often a tunnel into
      // the owner's machine. Reading is refused like writing, and the row
      // is not there to select.
      await act(tx, "authenticated", game.owner, { mfa: false });
      assert.equal(await refusal(tx, GET, [game.app]), "42501 mfa_required");
      assert.equal(
        (
          await tx.query(
            "select 1 from public.arcade_dev_overrides where app_id = $1",
            [game.app],
          )
        ).length,
        0,
        "the owner's own row needs the second factor too",
      );
      assert.equal(
        await refusal(tx, SET, [game.app, game.release, LOCAL]),
        "42501 mfa_required",
      );
      assert.equal(await refusal(tx, CLEAR, [game.app]), "42501 mfa_required");
      // Ownership is checked first: a stranger without the second factor
      // still meets not_owner, and an app that is not on Arcade still
      // answers app_not_found, so the refusal says nothing about the URL.
      await act(tx, "authenticated", stranger, { mfa: false });
      assert.equal(await refusal(tx, GET, [game.app]), "42501 not_owner");
      await act(tx, "authenticated", game.owner, { mfa: false });
      assert.equal(
        await refusal(tx, GET, [randomUUID()]),
        "P0002 app_not_found",
      );

      // Anyone else, staff and ADMIN included, is not the owner, and reads
      // no row.
      for (const who of [stranger, moderator, admin]) {
        await act(tx, "authenticated", who, PASSKEY);
        assert.equal(
          await refusal(tx, SET, [game.app, game.release, LOCAL]),
          "42501 not_owner",
        );
        assert.equal(await refusal(tx, GET, [game.app]), "42501 not_owner");
        assert.equal(await refusal(tx, CLEAR, [game.app]), "42501 not_owner");
        assert.equal(
          (
            await tx.query(
              "select 1 from public.arcade_dev_overrides where app_id = $1",
              [game.app],
            )
          ).length,
          0,
        );
      }
      // Signed out, none of it.
      await act(tx, "anon");
      for (const [sql, values] of [
        [SET, [game.app, game.release, LOCAL]],
        [GET, [game.app]],
        [CLEAR, [game.app]],
        ["select * from public.arcade_dev_overrides", []],
      ] as const)
        assert.equal(
          (await refusal(tx, sql, [...values]))?.slice(0, 5),
          "42501",
          sql,
        );

      // No Arcade app at all.
      await act(tx, "authenticated", game.owner);
      assert.equal(
        await refusal(tx, GET, [randomUUID()]),
        "P0002 app_not_found",
      );
      // Nobody writes the table directly, the owner included.
      for (const sql of [
        "delete from public.arcade_dev_overrides where app_id = $1",
        "update public.arcade_dev_overrides set expires_at = now() + interval '1 hour' where app_id = $1",
      ])
        assert.equal(
          (await refusal(tx, sql, [game.app]))?.slice(0, 5),
          "42501",
          sql,
        );

      // Clearing removes it; clearing nothing is no error.
      await tx.query(CLEAR, [game.app]);
      assert.equal(await read(tx, game.app), null);
      assert.equal(await refusal(tx, CLEAR, [game.app]), null);
    });
  },
);

test(
  "a banned owner, a removed or unplayable game and a base release that is not open are refused",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await draftGame(tx);
      const other = await draftGame(tx);

      // The base release: the app's own, draft, submitted, in review or
      // approved.
      const closed: string[] = [];
      for (const status of ["rejected", "withdrawn", "revoked"]) {
        await act(tx, "authenticated", game.owner);
        const [release] = await tx.query<{ id: string }>(
          "select id from public.save_arcade_release($1, null, $2::jsonb)",
          [
            game.app,
            JSON.stringify(
              releaseFields({
                entry_url: `https://${status}.example.com/play/`,
              }),
            ),
          ],
        );
        await asSuperuser(tx);
        await tx.query(
          "update public.arcade_releases set status = $2 where id = $1",
          [release.id, status],
        );
        closed.push(release.id);
      }
      await act(tx, "authenticated", game.owner);
      for (const release of [other.release, randomUUID(), ...closed])
        assert.equal(
          await refusal(tx, SET, [game.app, release, LOCAL]),
          "P0002 release_not_found",
          release,
        );
      await submitted(tx, game.owner, game.app, game.release);
      assert.equal(
        await refusal(tx, SET, [game.app, game.release, LOCAL]),
        null,
        "a submitted release is a base",
      );

      // A game that cannot be tested.
      await asSuperuser(tx);
      await tx.query(
        "insert into private.arcade_flags (level, app_id, reason) values ('app', $1, 'test')",
        [other.app],
      );
      await act(tx, "authenticated", other.owner);
      assert.equal(
        await refusal(tx, SET, [other.app, other.release, LOCAL]),
        "42501 not_playable",
      );

      // A removed game is no game.
      await tx.query("select * from public.remove_arcade_app($1)", [other.app]);
      assert.equal(
        await refusal(tx, SET, [other.app, other.release, LOCAL]),
        "P0002 app_not_found",
      );

      // A banned owner.
      await asSuperuser(tx);
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test ban')",
        [game.owner],
      );
      await act(tx, "authenticated", game.owner);
      assert.equal(
        await refusal(tx, SET, [game.app, game.release, LOCAL]),
        "42501 banned",
      );
      assert.equal(await refusal(tx, CLEAR, [game.app]), "42501 banned");
      // What the owner reads says why it cannot be used.
      const held = await read(tx, game.app);
      assert.equal(held?.ready, false);
      assert.equal(held?.blocked_reason, "not_playable");
    });
  },
);

test(
  "a development URL is a loopback origin on any port or an https public host",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await draftGame(tx);
      const moderator = await staffMember(tx);
      const accepted: [string, string, boolean][] = [
        ["http://localhost:5173/", "localhost:5173", true],
        ["https://localhost:8443/game/", "localhost:8443", true],
        ["http://127.0.0.1:8080/index.html", "127.0.0.1:8080", true],
        ["https://127.0.0.1/", "127.0.0.1", true],
        ["http://my-game.localhost:3000/", "my-game.localhost:3000", true],
        ["http://localhost/", "localhost", true],
        [
          "https://dev.studio.example.com:8443/play/",
          "dev.studio.example.com:8443",
          false,
        ],
        ["https://studio-dev.example.com/", "studio-dev.example.com", false],
        // A seeded ephemeral tunnel: a development URL is what it is for.
        [
          "https://abc-123.trycloudflare.com/game/",
          "abc-123.trycloudflare.com",
          false,
        ],
      ];
      for (const [url, host, loopback] of accepted) {
        const saved = await setOverride(
          tx,
          game.owner,
          game.app,
          game.release,
          url,
        );
        assert.deepEqual(
          [saved.url, saved.host, saved.loopback],
          [url, host, loopback],
          url,
        );
      }

      await act(tx, "authenticated", game.owner);
      for (const url of [
        "http://[::1]:5173/",
        "https://[::1]/",
        "https://10.0.0.1/",
        "https://192.168.1.1/",
        "http://192.168.1.1:8080/",
        "http://0.0.0.0:8080/",
        "http://dev.studio.example.com/",
        "http://dev.studio.example.com:8080/",
        "https://u1oggd.example.com/",
        "http://uloggd.localhost:1/",
        "https://game.squareweb.app/",
        "HTTP://localhost:5173/",
        "http://LocalHost:5173/",
        "https://user@dev.studio.example.com/",
        "http://localhost:5173",
        "http://localhost:5173/play?level=1",
        "http://localhost:5173/a/../b/",
        "http://localhost:0/",
        "http://localhost:05173/",
        "http://localhost:65536/",
        "ftp://localhost:21/",
        "https://dev.studio.example.com./",
        `http://localhost:5173/${"a".repeat(520)}`,
        // Only the spelling a browser gives the origin: never the scheme's
        // own port (the route sends it without), which would also slip past
        // a claim on the origin written without it.
        "http://localhost:80/",
        "https://localhost:443/",
        "https://127.0.0.1:443/",
        "https://dev.studio.example.com:443/",
        // A last label a browser reads as a number makes the host an IPv4
        // address: 1.2.3.0x4 is 1.2.3.4.
        "https://1.2.3.0x4/",
        "https://dev.studio.example.0x10/",
        "https://dev.studio.0x/",
      ])
        assert.equal(
          await refusalDetail(tx, SET, [game.app, game.release, url]),
          "22023 url_invalid url",
          url,
        );

      // The denylist applies, except the six tunnels 0127 seeded: a
      // shortener it seeded, and a host staff add, are refused.
      await act(tx, "authenticated", moderator);
      await tx.query("select public.set_arcade_host_denylist($1, true, $2)", [
        "evil-tunnel.example.net",
        "phishing",
      ]);
      await act(tx, "authenticated", game.owner);
      for (const url of ["https://evil-tunnel.example.net/", "https://bit.ly/"])
        assert.equal(
          await refusalDetail(tx, SET, [game.app, game.release, url]),
          "22023 url_denied url",
          url,
        );
      // A release on a tunnel host is still refused.
      assert.equal(
        await refusalDetail(
          tx,
          "select id from public.save_arcade_release($1, null, $2::jsonb)",
          [
            game.app,
            JSON.stringify(
              releaseFields({
                entry_url: "https://abc-123.trycloudflare.com/game/",
              }),
            ),
          ],
        ),
        "22023 url_denied entry_url",
      );
    });
  },
);

test(
  "an origin another account holds is refused, the owner's other game's is not, and nothing is claimed",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const rival = await liveGame(tx);
      const game = await draftGame(tx);
      await act(tx, "authenticated", game.owner);
      assert.equal(
        await refusal(tx, SET, [
          game.app,
          game.release,
          "https://pixel-quest.example.com/dev/",
        ]),
        "55006 origin_in_use",
        `held by ${rival.app}`,
      );
      // Held for a deleted account, which keeps it from everyone.
      await asSuperuser(tx);
      await tx.query(
        "insert into private.arcade_origins (origin, app_id, profile_id) values ('http://localhost:4000', gen_random_uuid(), null)",
      );
      await act(tx, "authenticated", game.owner);
      assert.equal(
        await refusal(tx, SET, [
          game.app,
          game.release,
          "http://localhost:4000/",
        ]),
        "55006 origin_in_use",
      );
      // Held by another game of the same owner: theirs to use.
      const second = await developerApp(tx, game.owner, "Second game");
      await act(tx, "authenticated", game.owner);
      await tx.query("select * from public.enable_arcade_app($1, $2, $3, $4)", [
        second,
        `second-${Date.now().toString(36)}`,
        TERMS,
        SHA,
      ]);
      await asSuperuser(tx);
      await tx.query(
        "insert into private.arcade_origins (origin, app_id, profile_id) values ('https://second-game.example.com', $1, $2)",
        [second, game.owner],
      );
      const borrowed = await setOverride(
        tx,
        game.owner,
        game.app,
        game.release,
        "https://second-game.example.com/",
      );
      assert.equal(borrowed.ready, true);

      // Saving and launching never claim the origin.
      await setOverride(tx, game.owner, game.app, game.release, LOCAL);
      await launch(tx, game.owner, "override", game.app);
      await asSuperuser(tx);
      const [claimed] = await tx.query<{ n: number }>(
        "select count(*)::int as n from private.arcade_origins where origin = 'http://localhost:5173' or app_id = $1",
        [game.app],
      );
      assert.equal(claimed.n, 0);
    });
  },
);

test(
  "twenty saves a day, clearing never limited, each save renewing the 24 hours",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await draftGame(tx);
      // Saving again renews the 24 hours from now, the same URL included.
      await setOverride(tx, game.owner, game.app, game.release, LOCAL);
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_dev_overrides set set_at = now() - interval '20 hours', expires_at = now() + interval '4 hours' where app_id = $1",
        [game.app],
      );
      const renewed = await setOverride(
        tx,
        game.owner,
        game.app,
        game.release,
        LOCAL,
      );
      assert.equal(renewed.changes_left, 18);
      const [{ hours }] = await tx.query<{ hours: number }>(
        "select extract(epoch from expires_at - now()) / 3600 as hours from public.arcade_dev_overrides where app_id = $1",
        [game.app],
      );
      assert.equal(Number(hours), 24);
      await tx.query(CLEAR, [game.app]);
      await asSuperuser(tx);
      await tx.query("delete from private.rate_events where profile_id = $1", [
        game.owner,
      ]);
      for (let i = 0; i < 20; i += 1) {
        const saved = await setOverride(
          tx,
          game.owner,
          game.app,
          game.release,
          i % 2 ? LOCAL : `http://localhost:${5200 + i}/`,
        );
        assert.equal(saved.changes_left, 19 - i);
      }
      assert.equal(
        (await refusal(tx, SET, [game.app, game.release, LOCAL]))?.slice(0, 5),
        "53400",
        "the 21st save of the day",
      );
      for (let i = 0; i < 5; i += 1) await tx.query(CLEAR, [game.app]);
      assert.equal(await read(tx, game.app), null);
      // Another app of another owner has its own allowance.
      const other = await draftGame(tx);
      const fresh = await setOverride(
        tx,
        other.owner,
        other.app,
        other.release,
        LOCAL,
      );
      assert.equal(fresh.changes_left, 19);
    });
  },
);

test(
  "the frame policy and the launch open a development URL for its owner alone, while it lasts",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await draftGame(tx);
      const stranger = await person(tx, 30);
      const moderator = await staffMember(tx);
      const admin = await staffMember(tx, { role: "ADMIN" });
      await setOverride(tx, game.owner, game.app, game.release, LOCAL);

      await act(tx, "authenticated", game.owner);
      assert.deepEqual(await tx.query(POLICY, ["override", game.app]), [
        {
          origin: "http://localhost:5173",
          app_id: game.app,
          release_id: game.release,
        },
      ]);
      for (const who of [stranger, moderator, admin]) {
        await act(tx, "authenticated", who, PASSKEY);
        assert.equal(
          (await tx.query(POLICY, ["override", game.app])).length,
          0,
        );
        assert.equal(
          await refusal(tx, LAUNCH, ["override", game.app]),
          "P0002 app_not_found",
        );
      }
      await act(tx, "authenticated", game.owner, { mfa: false });
      assert.equal((await tx.query(POLICY, ["override", game.app])).length, 0);
      assert.equal(
        await refusal(tx, LAUNCH, ["override", game.app]),
        "42501 mfa_required",
      );
      await act(tx, "authenticated", game.owner);
      for (const target of ["not-a-uuid", randomUUID(), game.release])
        assert.equal(
          (await tx.query(POLICY, ["override", target])).length,
          0,
          target,
        );

      const record = await launch(tx, game.owner, "override", game.app);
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
      assert.deepEqual(
        [
          record.kind,
          record.mode,
          record.role,
          record.origin,
          record.entry_url,
          record.release_id,
        ],
        [
          "override",
          "test",
          "owner",
          "http://localhost:5173",
          LOCAL,
          game.release,
        ],
      );
      assert.deepEqual(
        record.scopes,
        ["identify"],
        "the base release's scopes",
      );
      assert.equal((record.game as { host: string }).host, "localhost:5173");
      assert.equal(record.notice_required, true);
      assert.deepEqual(await playRow(tx, record.instance_id), {
        role: "owner",
        mode: "test",
        via_override: true,
        origin: "http://localhost:5173",
        release_id: game.release,
      });
      // The notice is per origin, as for any launch.
      await act(tx, "authenticated", game.owner);
      await tx.query("select public.accept_arcade_notice($1)", [
        record.instance_id,
      ]);
      const again = await launch(tx, game.owner, "override", game.app);
      assert.equal(again.notice_required, false);

      // Expired: no frame, and the launch says why.
      await expire(tx, game.app);
      await act(tx, "authenticated", game.owner);
      assert.equal((await tx.query(POLICY, ["override", game.app])).length, 0);
      assert.equal(
        await refusal(tx, LAUNCH, ["override", game.app]),
        "55006 override_expired",
      );
      const lapsed = await read(tx, game.app);
      assert.deepEqual(
        [lapsed?.expired, lapsed?.ready, lapsed?.blocked_reason],
        [true, false, "override_expired"],
      );
      // Cleared: nothing to open.
      await tx.query(CLEAR, [game.app]);
      assert.equal(
        await refusal(tx, LAUNCH, ["override", game.app]),
        "P0002 override_not_found",
      );
    });
  },
);

test(
  "with a development URL set, live, test and review launches keep their release's origin",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const player = await person(tx, 25);
      const reviewer = await staffMember(tx);
      await setOverride(tx, game.owner, game.app, game.release, LOCAL);
      const RELEASE_ORIGIN = "https://pixel-quest.example.com";

      await act(tx, "authenticated", player);
      assert.deepEqual(await tx.query(POLICY, ["live", game.slug]), [
        { origin: RELEASE_ORIGIN, app_id: game.app, release_id: game.release },
      ]);
      const live = await launch(tx, player, "live", game.slug);
      assert.equal(live.origin, RELEASE_ORIGIN);
      assert.equal((await playRow(tx, live.instance_id)).via_override, false);

      await act(tx, "authenticated", game.owner);
      assert.deepEqual(await tx.query(POLICY, ["test", game.release]), [
        { origin: RELEASE_ORIGIN, app_id: game.app, release_id: game.release },
      ]);
      const own = await launch(tx, game.owner, "test", game.release);
      assert.deepEqual(
        [own.kind, own.origin, (own.game as { host: string }).host],
        ["test", RELEASE_ORIGIN, "pixel-quest.example.com"],
      );
      assert.equal((await playRow(tx, own.instance_id)).via_override, false);

      await claim(tx, reviewer, "rereview", game.app);
      assert.deepEqual(await tx.query(POLICY, ["review", game.release]), [
        { origin: RELEASE_ORIGIN, app_id: game.app, release_id: game.release },
      ]);
      const review = await launch(
        tx,
        reviewer,
        "review",
        game.release,
        PASSKEY,
      );
      assert.equal(review.origin, RELEASE_ORIGIN);
      assert.equal((await playRow(tx, review.instance_id)).via_override, false);
    });
  },
);

test(
  "an override launch counts against the launch limit and follows the age rules",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await draftGame(tx);
      await setOverride(tx, game.owner, game.app, game.release, LOCAL);
      // 59 launches of anything this hour: one more goes, then none.
      await asSuperuser(tx);
      await tx.query(
        "insert into private.rate_events (profile_id, action) select $1, 'arcade_launch' from generate_series(1, 59)",
        [game.owner],
      );
      await launch(tx, game.owner, "override", game.app);
      assert.equal(
        (await refusal(tx, LAUNCH, ["override", game.app]))?.slice(0, 5),
        "53400",
      );

      // The age rule is a test launch's: the store page the owner is shown,
      // the approved one, and the Arcade floor. Enabling Arcade needs an
      // adult, so these games are written for a 14-year-old and for an
      // account with no birth date directly, as the superuser.
      await asSuperuser(tx);
      await tx.query(
        "update private.arcade_settings set min_player_age = 12 where id",
      );
      const young = await youngGame(tx, await person(tx, 14), "16");
      await act(tx, "authenticated", young.owner);
      assert.equal(
        await refusal(tx, LAUNCH, ["override", young.app]),
        "42501 age_restricted",
        "the store page's rating",
      );
      await tx.query(
        "select id from public.save_arcade_listing($1, $2::jsonb)",
        [young.app, JSON.stringify(listingFields({ age_rating: "12" }))],
      );
      assert.equal(await refusal(tx, LAUNCH, ["override", young.app]), null);
      await asSuperuser(tx);
      await tx.query(
        "update private.arcade_settings set min_player_age = 16 where id",
      );
      await act(tx, "authenticated", young.owner);
      assert.equal(
        await refusal(tx, LAUNCH, ["override", young.app]),
        "42501 age_restricted",
        "the Arcade floor",
      );
      const unknown = await youngGame(tx, await person(tx, null), "L");
      await act(tx, "authenticated", unknown.owner);
      assert.equal(
        await refusal(tx, LAUNCH, ["override", unknown.app]),
        "42501 birth_date_required",
      );
    });
  },
);

test(
  "a play on a development URL closes, and loses its identity, once the URL stops being usable",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const someone = await person(tx, 30);
      const cases: [
        string,
        (
          game: { owner: string; app: string; release: string },
          url: string,
        ) => Promise<void>,
      ][] = [
        [
          "clearing it",
          async (game) => {
            await act(tx, "authenticated", game.owner);
            await tx.query(CLEAR, [game.app]);
          },
        ],
        [
          "moving it to another origin",
          async (game) => {
            await setOverride(
              tx,
              game.owner,
              game.app,
              game.release,
              "http://localhost:4999/",
            );
          },
        ],
        ["letting it expire", async (game) => expire(tx, game.app)],
        [
          "rejecting its base release",
          async (game) => {
            await asSuperuser(tx);
            await tx.query(
              "update public.arcade_releases set status = 'rejected' where id = $1",
              [game.release],
            );
          },
        ],
        [
          "banning its owner",
          async (game) => {
            await asSuperuser(tx);
            await tx.query(
              "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test ban')",
              [game.owner],
            );
          },
        ],
        [
          "flagging the game",
          async (game) => {
            await asSuperuser(tx);
            await tx.query(
              "insert into private.arcade_flags (level, app_id, reason) values ('app', $1, 'test')",
              [game.app],
            );
          },
        ],
        [
          "another account claiming its origin",
          async (_game, url) => {
            await asSuperuser(tx);
            await tx.query(
              "insert into private.arcade_origins (origin, app_id, profile_id) values ($1, gen_random_uuid(), $2)",
              [url.replace(/\/$/, ""), someone],
            );
          },
        ],
      ];
      let port = 5300;
      for (const [label, change] of cases) {
        const game = await draftGame(tx);
        const url = `http://localhost:${port++}/`;
        await setOverride(tx, game.owner, game.app, game.release, url);
        const record = await launch(tx, game.owner, "override", game.app);
        await consent(tx, record.instance_id);
        const [claims] = await tx.query<{ claims: { mode: string } }>(CLAIMS, [
          record.instance_id,
          NONCE,
        ]);
        assert.equal(claims.claims.mode, "test", label);
        const [before] = await tx.query<{ state: PlayState }>(TOUCH, [
          record.instance_id,
          record.frame_id,
        ]);
        assert.equal(before.state.state, "ok", label);

        await change(game, url);

        await act(tx, "authenticated", game.owner);
        const [after] = await tx.query<{ state: PlayState }>(TOUCH, [
          record.instance_id,
          record.frame_id,
        ]);
        assert.deepEqual(
          [after.state.state, after.state.close_code],
          ["closed", 4010],
          label,
        );
        assert.equal(
          await refusal(tx, CLAIMS, [record.instance_id, `${NONCE}_after`]),
          "42501 not_playable",
          label,
        );
        assert.equal(
          await refusal(tx, "select public.read_arcade_player($1)", [
            record.instance_id,
          ]),
          "42501 not_playable",
          label,
        );
      }
    });
  },
);

test(
  "a seeded tunnel host runs as a development URL until staff deny it",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await draftGame(tx);
      const moderator = await staffMember(tx);
      const url = "https://abc-123.trycloudflare.com/game/";
      await setOverride(tx, game.owner, game.app, game.release, url);
      const record = await launch(tx, game.owner, "override", game.app);
      const touch = async () => {
        await act(tx, "authenticated", game.owner);
        const [row] = await tx.query<{ state: PlayState }>(TOUCH, [
          record.instance_id,
          record.frame_id,
        ]);
        return row.state.state;
      };
      assert.equal(await touch(), "ok", "the tunnel seed does not close it");
      await act(tx, "authenticated", moderator);
      await tx.query("select public.set_arcade_host_denylist($1, true, $2)", [
        "abc-123.trycloudflare.com",
        "abuse",
      ]);
      assert.equal(await touch(), "closed", "a host staff deny does");
    });
  },
);

test(
  "the six seeded tunnels are the only entries a development URL ignores, and only as seeded",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const tunnels = [
        "trycloudflare.com",
        "ngrok.io",
        "ngrok.app",
        "ngrok-free.app",
        "loca.lt",
        "serveo.net",
      ];
      const denied = async (host: string) => {
        await asSuperuser(tx);
        const [row] = await tx.query<{ release: boolean; override: boolean }>(
          `select private.arcade_host_denied($1) as release,
                  private.arcade_override_host_denied($1) as override`,
          [host],
        );
        return [row.release, row.override];
      };
      // As 0127 seeded them: refused for a release, open to a development
      // URL. Every other seeded entry applies to both.
      for (const suffix of tunnels)
        assert.deepEqual(await denied(`abc.${suffix}`), [true, false], suffix);
      for (const host of ["bit.ly", "unpkg.com", "x.hwcdn.net"])
        assert.deepEqual(await denied(host), [true, true], host);

      // A host staff add applies to both, even under a tunnel's suffix and
      // with the seeds' reason.
      const moderator = await staffMember(tx);
      await act(tx, "authenticated", moderator);
      await tx.query("select public.set_arcade_host_denylist($1, true, $2)", [
        "bad.ngrok.io",
        "ephemeral tunnel",
      ]);
      assert.deepEqual(await denied("bad.ngrok.io"), [true, true]);
      assert.deepEqual(await denied("good.ngrok.io"), [true, false]);

      // A seed an admin lifts and staff add again is staff's entry: it
      // applies to development URLs from then on.
      const admin = await staffMember(tx, { role: "ADMIN" });
      await act(tx, "authenticated", admin, PASSKEY);
      await tx.query(
        "select public.set_arcade_host_denylist($1, false, null)",
        ["*.loca.lt"],
      );
      assert.deepEqual(await denied("abc.loca.lt"), [false, false]);
      await act(tx, "authenticated", moderator);
      await tx.query("select public.set_arcade_host_denylist($1, true, $2)", [
        "*.loca.lt",
        "ephemeral tunnel",
      ]);
      assert.deepEqual(await denied("abc.loca.lt"), [true, true]);
    });
  },
);

test(
  "the ban trigger, the export, account deletion and the prune know development URLs",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await draftGame(tx);
      await submitted(tx, game.owner, game.app, game.release);
      await setOverride(tx, game.owner, game.app, game.release, LOCAL);

      // The export carries it.
      await act(tx, "authenticated", game.owner);
      const [mine] = await tx.query<{
        data: { arcade_dev_overrides: { app_id: string; entry_url: string }[] };
      }>("select public.export_account_data() as data");
      assert.deepEqual(
        mine.data.arcade_dev_overrides.map((row) => [
          row.app_id,
          row.entry_url,
        ]),
        [[game.app, LOCAL]],
      );
      const stranger = await person(tx, 30);
      await act(tx, "authenticated", stranger);
      const [theirs] = await tx.query<{
        data: { arcade_dev_overrides: unknown[] };
      }>("select public.export_account_data() as data");
      assert.deepEqual(theirs.data.arcade_dev_overrides, []);

      // With the password alone the whole export is refused, whatever the
      // route in front of it checks: a play's origin and a notice carry the
      // development URL too, and so does every other private field.
      const EXPORT = "select public.export_account_data() as data";
      const exported = async () => {
        const [row] = await tx.query<{
          data: Record<string, unknown> & {
            arcade_dev_overrides: { app_id: string }[];
          };
        }>(EXPORT);
        return row.data;
      };
      await act(tx, "authenticated", game.owner, { mfa: false });
      assert.equal(await refusal(tx, EXPORT), "42501 mfa_required");
      // A launch on it writes its origin into the play; the export that
      // carries the play is the one a passed second factor gets.
      const opened = await launch(tx, game.owner, "override", game.app);
      await act(tx, "authenticated", game.owner, { mfa: false });
      assert.equal(await refusal(tx, EXPORT), "42501 mfa_required");
      await act(tx, "authenticated", game.owner);
      const verified = (
        await tx.query<{
          data: { arcade_plays: { id: string; origin: string }[] };
        }>(EXPORT)
      )[0].data;
      assert.deepEqual(
        verified.arcade_plays
          .filter((play) => play.id === opened.instance_id)
          .map((play) => play.origin),
        ["http://localhost:5173"],
      );
      // An account that turned its second factor off has nothing but the
      // password to ask for, so its export carries the row again, with
      // every key.
      await asSuperuser(tx);
      await tx.query(
        `update uloggd_auth."user" set two_factor_enabled = false, legacy_mfa_reenrollment = false where id = $1`,
        [game.owner],
      );
      await act(tx, "authenticated", game.owner, { mfa: false });
      const plain = await exported();
      assert.deepEqual(
        plain.arcade_dev_overrides.map((row) => row.app_id),
        [game.app],
      );
      assert.deepEqual(
        Object.keys(plain).sort(),
        Object.keys(mine.data).sort(),
      );
      await asSuperuser(tx);
      await tx.query(
        `update uloggd_auth."user" set legacy_mfa_reenrollment = true where id = $1`,
        [game.owner],
      );
      await act(tx, "authenticated", game.owner, { mfa: false });
      assert.equal(
        await refusal(tx, EXPORT),
        "42501 mfa_required",
        "a second factor still to re-enrol counts as one",
      );
      // A stranger with two-factor on, on a password-only session, is
      // refused too, before anything is read.
      await asSuperuser(tx);
      await tx.query(
        `update uloggd_auth."user" set two_factor_enabled = true where id = $1`,
        [stranger],
      );
      await act(tx, "authenticated", stranger, { mfa: false });
      assert.equal(await refusal(tx, EXPORT), "42501 mfa_required");

      // A ban with a loopback development URL present: the trigger denies
      // the https host the owner proved, and nothing of the loopback one.
      await asSuperuser(tx);
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test ban')",
        [game.owner],
      );
      const [{ host }] = await tx.query<{ host: string }>(
        "select private.arcade_origin_host(entry_origin) as host from public.arcade_releases where id = $1",
        [game.release],
      );
      const denied = await tx.query<{ pattern: string }>(
        "select pattern from private.arcade_host_denylist where pattern in ($1, 'localhost')",
        [host],
      );
      assert.deepEqual(
        denied.map((row) => row.pattern),
        [host],
      );

      // The prune drops what expired more than 30 days ago.
      const recent = await draftGame(tx);
      await setOverride(tx, recent.owner, recent.app, recent.release, LOCAL);
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_dev_overrides set set_at = now() - interval '32 days', expires_at = now() - interval '31 days' where app_id = $1",
        [game.app],
      );
      await tx.query(
        "update public.arcade_dev_overrides set set_at = now() - interval '30 days', expires_at = now() - interval '29 days' where app_id = $1",
        [recent.app],
      );
      await act(tx, "backend");
      await tx.query("select private.prune_arcade()");
      await asSuperuser(tx);
      const left = await tx.query<{ app_id: string }>(
        "select app_id from public.arcade_dev_overrides where app_id = any($1::uuid[])",
        [[game.app, recent.app]],
      );
      assert.deepEqual(
        left.map((row) => row.app_id),
        [recent.app],
      );

      // The account's deletion takes it with it.
      await deleteAccount(tx, recent.owner);
      assert.equal(
        (
          await tx.query(
            "select 1 from public.arcade_dev_overrides where app_id = $1",
            [recent.app],
          )
        ).length,
        0,
      );
    });
  },
);
