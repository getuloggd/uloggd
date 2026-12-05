import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * The Xbox link (0148): who may say which Xbox account is whose.
 *
 * The XUID on an account is a statement by Xbox, made to the server after a
 * Microsoft sign-in, so no browser role may write it; one Xbox account links
 * to one uloggd account; the owner reads their own link and nobody else's;
 * and the sealed refresh token is out of reach of every role except through
 * the backend's functions, for the account it is acting for.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const XUID = "2533274791381930";
const SEALED = "v1.k2.aaaa.bbbb.cccc";

/** The callback's role: uloggd_backend with the session's account. */
async function asBackend(tx: Tx, profile: string) {
  await tx.query("reset role");
  await tx.query("set local role uloggd_backend");
  await tx.query(
    "select set_config('uloggd.profile_id', $1, true), set_config('uloggd.mfa_verified', 'false', true)",
    [profile],
  );
}

const link = (tx: Tx, target: string, xuid = XUID, gamertag = "Major Nelson") =>
  tx.attempt(
    `select public.connect_xbox($1, $2, $3, 'https://images-eds.xboxlive.com/p.png', $4, 'k2')`,
    [target, xuid, gamertag, SEALED],
  );

test(
  "no browser role can link an Xbox account or touch the table",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const id = await makeProfile(tx, { username: "xboxnowrite" });
      await tx.become("authenticated", id);
      assert.equal(
        await link(tx, id),
        "42501",
        "an account linked its own XUID",
      );
      assert.equal(
        await tx.attempt(
          `insert into public.xbox_accounts (profile_id, xuid, gamertag) values ($1, $2, 'x')`,
          [id, XUID],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt(`select * from private.xbox_credentials`),
        "42501",
      );
      assert.equal(
        await tx.attempt(`select * from public.claim_xbox_sync($1)`, [id]),
        "42501",
      );
      assert.equal(
        await tx.attempt(`select public.mark_xbox_reconnect($1, null)`, [id]),
        "42501",
      );
      await tx.become("anon");
      assert.equal(
        await tx.attempt(`select * from public.xbox_accounts`),
        "42501",
      );
      assert.equal(
        await tx.attempt(`select public.disconnect_xbox()`),
        "42501",
      );
    });
  },
);

test(
  "the backend links for its own account only, with valid values",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const mine = await makeProfile(tx, { username: "xboxmine" });
      const theirs = await makeProfile(tx, { username: "xboxtheirs" });
      await asBackend(tx, mine);
      assert.equal(
        await link(tx, theirs),
        "42501",
        "linked onto another account",
      );
      for (const [xuid, gamertag] of [
        ["0123", "ok"],
        ["18446744073709551616", "ok"],
        ["abc", "ok"],
        [XUID, ""],
        [XUID, "a".repeat(33)],
        [XUID, "tab\there"],
      ])
        assert.equal(
          await link(tx, mine, xuid, gamertag),
          "22023",
          `${xuid} / ${gamertag}`,
        );
      assert.equal(
        await tx.attempt(
          `select public.connect_xbox($1, $2, 'ok', 'http://images-eds.xboxlive.com/p.png', null, null)`,
          [mine, XUID],
        ),
        "22023",
        "an http picture was stored",
      );
      assert.equal(await link(tx, mine), null);
      const [credential] = await tx.query<{
        outcome: string;
        xuid: string;
        sealed_token: string;
        token_key: string;
      }>(`select * from public.claim_xbox_sync($1)`, [mine]);
      assert.deepEqual(credential, {
        outcome: "claimed",
        xuid: XUID,
        sealed_token: SEALED,
        token_key: "k2",
      });
      assert.equal(
        await tx.attempt(
          `select public.connect_xbox($1, $2, 'ok', null, 'refresh-in-the-clear', 'k2')`,
          [mine, XUID],
        ),
        "23514",
        "a token that is not sealed was stored",
      );
    });
  },
);

test("one Xbox account links to one uloggd account", { skip }, async () => {
  await withRollback(async (tx) => {
    const first = await makeProfile(tx, { username: "xboxfirst" });
    const second = await makeProfile(tx, { username: "xboxsecond" });
    await asBackend(tx, first);
    assert.equal(await link(tx, first), null);
    await asBackend(tx, second);
    assert.equal(await link(tx, second), "23505", "the same XUID linked twice");
    // Linking another player replaces the account's own link.
    await asBackend(tx, first);
    assert.equal(await link(tx, first, "2533274791381931", "Other"), null);
    await tx.query("reset role");
    const rows = await tx.query<{ xuid: string }>(
      `select xuid from public.xbox_accounts where profile_id = $1`,
      [first],
    );
    assert.deepEqual(rows, [{ xuid: "2533274791381931" }]);
  });
});

test("the owner reads their own link and nobody else's", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "xboxowner" });
    const stranger = await makeProfile(tx, { username: "xboxstranger" });
    await asBackend(tx, owner);
    assert.equal(await link(tx, owner), null);
    await tx.become("authenticated", owner);
    const own = await tx.query<{ gamertag: string; status: string }>(
      `select gamertag, status from public.xbox_accounts`,
    );
    assert.deepEqual(own, [{ gamertag: "Major Nelson", status: "connected" }]);
    await tx.become("authenticated", stranger);
    assert.deepEqual(await tx.query(`select * from public.xbox_accounts`), []);
    assert.equal(
      await tx.attempt(
        `update public.xbox_accounts set gamertag = 'mine' where profile_id = $1`,
        [owner],
      ),
      "42501",
    );
  });
});

test(
  "a sync keeps the XUID; a refused grant asks for a reconnect and drops the token",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const id = await makeProfile(tx, { username: "xboxsync" });
      await asBackend(tx, id);
      assert.equal(await link(tx, id), null);
      assert.equal(
        await tx.attempt(
          `select public.record_xbox_sync($1, '2533274791381999', 'Other', null, null, null)`,
          [id],
        ),
        "55006",
        "a sync moved the link to another player",
      );
      assert.equal(
        await tx.attempt(
          `select public.record_xbox_sync($1, $2, 'New Tag', null, 'v1.k3.x.y.z', 'k3')`,
          [id, XUID],
        ),
        null,
      );
      const [credential] = await tx.query<{
        outcome: string;
        sealed_token: string;
        token_key: string;
      }>(
        `select outcome, sealed_token, token_key from public.claim_xbox_sync($1)`,
        [id],
      );
      assert.deepEqual(credential, {
        outcome: "claimed",
        sealed_token: "v1.k3.x.y.z",
        token_key: "k3",
      });
      // A second sync inside the minute gets nothing to redeem.
      const [again] = await tx.query<{
        outcome: string;
        sealed_token: string | null;
      }>(`select outcome, sealed_token from public.claim_xbox_sync($1)`, [id]);
      assert.deepEqual(again, { outcome: "busy", sealed_token: null });
      // A refusal of an older grant leaves the newer one and the status alone.
      assert.equal(
        await tx.attempt(
          `select public.mark_xbox_reconnect($1, 'v1.k2.old.old.old')`,
          [id],
        ),
        null,
      );
      await tx.query("reset role");
      const [kept] = await tx.query<{ status: string; tokens: number }>(
        `select a.status, (select count(*)::int from private.xbox_credentials c where c.profile_id = a.profile_id) as tokens
           from public.xbox_accounts a where a.profile_id = $1`,
        [id],
      );
      assert.deepEqual(
        kept,
        { status: "connected", tokens: 1 },
        "a stale refusal dropped the newer grant",
      );
      await asBackend(tx, id);
      assert.equal(
        await tx.attempt(
          `select public.mark_xbox_reconnect($1, 'v1.k3.x.y.z')`,
          [id],
        ),
        null,
      );
      const [gone] = await tx.query<{ outcome: string }>(
        `select outcome from public.claim_xbox_sync($1)`,
        [id],
      );
      assert.equal(gone.outcome, "missing");
      await tx.query("reset role");
      const [row] = await tx.query<{ gamertag: string; status: string }>(
        `select gamertag, status from public.xbox_accounts where profile_id = $1`,
        [id],
      );
      assert.deepEqual(row, { gamertag: "New Tag", status: "reconnect" });
    });
  },
);

test(
  "disconnecting removes the link and the sealed token, for the caller only",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "xboxleave" });
      const other = await makeProfile(tx, { username: "xboxstay" });
      await asBackend(tx, owner);
      assert.equal(await link(tx, owner), null);
      await asBackend(tx, other);
      assert.equal(await link(tx, other, "2533274791381932", "Stays"), null);
      await tx.become("authenticated", owner);
      assert.equal(await tx.attempt(`select public.disconnect_xbox()`), null);
      await tx.query("reset role");
      const left = await tx.query<{ profile_id: string }>(
        `select profile_id from public.xbox_accounts order by gamertag`,
      );
      assert.deepEqual(
        left
          .map((row) => row.profile_id)
          .filter((id) => id === owner || id === other),
        [other],
      );
      const tokens = await tx.query<{ profile_id: string }>(
        `select profile_id from private.xbox_credentials where profile_id = any($1::uuid[])`,
        [[owner, other]],
      );
      assert.deepEqual(
        tokens.map((row) => row.profile_id),
        [other],
      );
    });
  },
);

test(
  "the profile shows the linked Gamertag to everyone, and only while linked",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const id = await makeProfile(tx, { username: "xboxpublic" });
      const gamertagOf = async () => {
        await tx.become("anon");
        const [row] = await tx.query<{ xbox_gamertag: string | null }>(
          `select xbox_gamertag from public.profiles where id = $1`,
          [id],
        );
        return row.xbox_gamertag;
      };
      assert.equal(await gamertagOf(), null);
      await asBackend(tx, id);
      assert.equal(await link(tx, id), null);
      assert.equal(await gamertagOf(), "Major Nelson");
      await asBackend(tx, id);
      assert.equal(
        await tx.attempt(
          `select public.record_xbox_sync($1, $2, 'New Tag', null, null, null)`,
          [id, XUID],
        ),
        null,
      );
      assert.equal(await gamertagOf(), "New Tag", "a rename stayed stale");
      await tx.become("authenticated", id);
      assert.equal(
        await tx.attempt(
          `update public.profiles set xbox_gamertag = 'Someone Else' where id = $1`,
          [id],
        ),
        "42501",
        "an account wrote its own Gamertag",
      );
      assert.equal(await tx.attempt(`select public.disconnect_xbox()`), null);
      assert.equal(await gamertagOf(), null, "an unlinked Gamertag stayed");
    });
  },
);
