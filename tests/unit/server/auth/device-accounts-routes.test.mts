import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { expires, throughNextMerge } from "./fixtures/next-cookie-merge.mts";

/**
 * The site's routes for the accounts in a browser (/api/account/accounts),
 * end to end on the server: the real routes, service, `asOwner` and
 * transaction SQL, with Better Auth in memory and the pool recording what it
 * is asked (see the probe). What matters is the boundary: same-origin
 * cookies only, no token in any answer, each account read in a transaction
 * of its own, a handle from another browser naming nothing, and a stale tab
 * unable to sign the wrong account out.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/auth/fixtures/device-accounts-probe.mts",
);

type Answer = {
  status: number;
  cacheControl: string | null;
  retryAfter: string | null;
  setCookies: string[];
  text: string;
  body: Record<string, unknown> | null;
};
type Probed = {
  results: Record<string, Answer>;
  listStatements: string[];
  ids: Record<"a" | "b" | "banned" | "stranger", string>;
  handles: Record<string, string>;
  tokens: string[];
  profileSql: string;
  push: {
    endpoint: string;
    deletes: { role: string; profileId: string; values: unknown[] }[];
    afterStale: number;
    afterBad: number;
    keptOnLeave: number;
  };
};

let probed: Promise<Probed>;
function probe() {
  probed ??= run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
    ],
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

type Listed = {
  accounts: Record<string, unknown>[];
  active: string | null;
  pending: boolean;
  limit: number;
};

test("the list shows each account as itself, with no email, read in its own transaction", async () => {
  const { results, listStatements, ids, profileSql } = await probe();
  const { list } = results;
  assert.equal(list.status, 200);
  const body = list.body as unknown as Listed;
  assert.equal(body.limit, 4);
  assert.equal(body.pending, false);
  assert.deepEqual(
    body.accounts.map((entry) => entry.id),
    [ids.a, ids.banned, ids.b],
  );
  const bravo = body.accounts.find((entry) => entry.id === ids.b)!;
  assert.equal(bravo.active, true);
  assert.equal(body.active, bravo.handle);
  assert.equal(bravo.username, "bravo");
  assert.equal(bravo.display_name, "BRAVO");
  assert.equal(bravo.second_factor, true);
  assert.equal(
    body.accounts.find((entry) => entry.id === ids.banned)!.suspended,
    true,
  );
  assert.equal(
    body.accounts.find((entry) => entry.id === ids.a)!.suspended,
    false,
  );
  for (const entry of body.accounts)
    assert.deepEqual(Object.keys(entry).sort(), [
      "active",
      "avatar_url",
      "display_name",
      "handle",
      "id",
      "second_factor",
      "suspended",
      "username",
      "verified",
    ]);
  assert.doesNotMatch(list.text, /email|@/i);

  // One transaction per account, as that account, each reading the query
  // that names no one.
  const opened = listStatements.filter((sql) => sql.startsWith("begin;"));
  assert.equal(opened.length, 3);
  for (const [index, id] of [ids.a, ids.banned, ids.b].entries()) {
    assert.match(opened[index], /set local role uloggd_authenticated/);
    assert.match(
      opened[index],
      new RegExp(`set_config\\('uloggd.profile_id', '${id}', true\\)`),
    );
    const begin = listStatements.indexOf(opened[index]);
    assert.equal(listStatements[begin + 1], profileSql);
    assert.equal(listStatements[begin + 2], "commit");
  }
});

test("every answer is no-store and none carries a session token", async () => {
  const { results, tokens } = await probe();
  assert.ok(tokens.length >= 4);
  for (const [name, answer] of Object.entries(results)) {
    assert.equal(answer.cacheControl, "no-store", name);
    assert.doesNotMatch(answer.text, /"token"/, name);
    for (const token of tokens)
      assert.ok(!answer.text.includes(token), `${name} answered a token`);
  }
});

test("only same-origin browser requests are answered, and never a key", async () => {
  const { results } = await probe();
  assert.equal(results.crossSite.status, 403);
  assert.equal(results.crossSite.body?.error, "invalid_origin");
  assert.equal(results.crossOrigin.status, 403);
  assert.equal(results.crossOrigin.body?.error, "invalid_origin");
  assert.equal(results.keyed.status, 403);
  assert.equal(results.keyed.body?.error, "session_only");
  assert.equal(results.invalid.status, 400);
  assert.equal(results.invalid.body?.error, "invalid_request");
  for (const name of ["crossSite", "crossOrigin", "keyed", "invalid"])
    assert.deepEqual(results[name].setCookies, [], name);
});

test("every cookie the routes expire is still expired when Next has sent it", async () => {
  // Next rewrites a route's own lines when Better Auth wrote into its cookie
  // store too, and a bare Max-Age=0 came out as an empty cookie the browser
  // kept (`src/server/auth/route-cookies.ts`).
  const { results } = await probe();
  let expiries = 0;
  for (const [name, answer] of Object.entries(results))
    for (const line of throughNextMerge(answer.setCookies)) {
      if (!/^[^=]+=(?:;|$)/.test(line)) continue;
      expiries += 1;
      assert.equal(expires(line), true, `${name}: ${line}`);
    }
  // Leaving one account, switching and the dead cookies among them.
  assert.ok(expiries >= 4, String(expiries));
});

test("a handle from another browser is refused, and switching never forgets the code", async () => {
  const { results, ids, handles } = await probe();
  assert.equal(results.foreign.status, 404);
  assert.equal(results.foreign.body?.error, "unknown_account");

  assert.equal(results.toA.status, 200);
  assert.deepEqual(results.toA.body, {
    account: { handle: handles[ids.a], id: ids.a, second_factor_owed: false },
  });
  // The proxy's "active, not suspended" and "onboarded" marks go with the
  // account that was active.
  for (const name of ["uloggd-active", "uloggd-onboarded"])
    assert.ok(
      results.toA.setCookies.some(
        (line) => line.startsWith(`${name}=;`) && /Max-Age=0/.test(line),
      ),
      name,
    );
  assert.deepEqual(results.toB.body, {
    account: { handle: handles[ids.b], id: ids.b, second_factor_owed: true },
  });

  assert.equal(results.limited.status, 429);
  assert.equal(results.limited.body?.error, "rate_limited");
  assert.ok(Number(results.limited.retryAfter) > 0);
  assert.equal(
    results.limited.body?.retry_after,
    Number(results.limited.retryAfter),
  );
});

test("a stale tab cannot sign the active account out, and leaving moves to the next", async () => {
  const { results, ids, handles } = await probe();
  assert.equal(results.stale.status, 409);
  assert.equal(results.stale.body?.error, "account_changed");
  assert.deepEqual(results.stale.setCookies, []);

  assert.equal(results.leaveNext.status, 200);
  assert.deepEqual(results.leaveNext.body, {
    left: { handle: handles[ids.b], id: ids.b },
    // The account used last: A, switched into after the others signed in.
    active: { handle: handles[ids.a], id: ids.a, second_factor_owed: false },
  });
  const after = results.after.body as unknown as Listed;
  assert.deepEqual(
    after.accounts.map((entry) => entry.id).sort(),
    [ids.a, ids.banned].sort(),
  );
  assert.equal(after.active, handles[ids.a]);
});

test("leaving for good stops this browser's pushes for that account, as that account", async () => {
  const { results, ids, push } = await probe();
  // The stale tab left nobody, so nothing was forgotten.
  assert.equal(push.afterStale, 0);
  // An endpoint no push service hands out is refused, and nothing happens.
  assert.equal(results.badPush.status, 400);
  assert.equal(results.badPush.body?.error, "invalid_request");
  assert.deepEqual(results.badPush.setCookies, []);
  assert.equal(push.afterBad, 0);
  // B left with the endpoint: one delete, in a transaction as B, of B's row
  // for this endpoint and nothing else.
  assert.equal(results.leaveNext.status, 200);
  assert.deepEqual(push.deletes, [
    {
      role: "uloggd_authenticated",
      profileId: ids.b,
      values: [push.endpoint, ids.b],
    },
  ]);
  // Without it, the account's notifications here are kept.
  assert.equal(results.leaveKeep.status, 200);
  assert.equal(push.keptOnLeave, 0);
});
