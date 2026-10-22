import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * What `GET /api/people/suggest` answers, and what it asks the database.
 *
 * The route and its reader run for real in a child process (see the probe),
 * with only identity, the rate counter and the transaction replaced, so the
 * refusals, the envelope and the statement here are the ones the editor
 * meets. What the statement then does with real rows (suspensions, blocks
 * both ways, the order) is tested in `tests/db/people-suggest.test.mts`.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/people-suggest-probe.mts",
);

type Answer = {
  status: number;
  cacheControl: string | null;
  body: {
    data?: unknown;
    error?: { code: string; message: string; reason?: string };
  };
  calls: { sql: string; values: unknown[]; as: string | null }[];
};

let probed: Promise<{
  viewer: string;
  person: string;
  picture: string;
  answers: Record<string, Answer>;
}>;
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
const answer = async (name: string) => {
  const found = (await probe()).answers[name];
  assert.ok(found, `the probe did not run ${name}`);
  return found;
};

test("the suggestions come back in the database's order, in the site's names, kept by nobody", async () => {
  const { viewer, person, picture } = await probe();
  const found = await answer("found");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  assert.equal(found.cacheControl, "private, no-store");
  assert.deepEqual(found.body, {
    data: [
      {
        id: person,
        username: "ana",
        displayName: "Ana",
        // A stored key goes out as the picture's address, as every answer
        // built by apiRoute does.
        avatarUrl: `https://media.uloggd.com/avatars/${person}/${picture}.webp`,
        verified: true,
      },
      {
        id: viewer,
        username: "anabel",
        displayName: null,
        avatarUrl: null,
        verified: false,
      },
    ],
  });
  assert.equal(found.calls.length, 1);
  assert.equal(found.calls[0].as, viewer, "the read runs as the viewer");
});

test("one statement ranks, hides the suspended and the blocked, and stops at eight", async () => {
  const { viewer } = await probe();
  const [call] = (await answer("found")).calls;
  assert.deepEqual(call.values, [viewer, "ana", "ana%", "% ana%", 32, 8]);
  // The rules are the database's own: the suspended list the v1 people
  // search reads, and the block check the content policies use, both read as
  // the viewer rather than restated here.
  assert.match(call.sql, /public\.hidden_suspended_profiles\(\)/);
  assert.match(call.sql, /not public\.viewer_blocked_with\(id\)/);
  assert.match(
    call.sql,
    /select following_id from public\.follows where follower_id = \$1/,
  );
  assert.match(call.sql, /username is not null/);
  assert.match(
    call.sql,
    /username ilike \$3 or display_name ilike \$3 or display_name ilike \$4/,
  );
  assert.match(
    call.sql,
    /order by exact desc, followed desc, by_username desc, verified desc, char_length\(username\), username, id limit \$6$/,
  );
});

test("what was typed is matched literally, case aside", async () => {
  const upper = await answer("upper");
  assert.deepEqual(upper.calls[0].values.slice(1, 4), [
    "ana",
    "AnA%",
    "% AnA%",
  ]);
  // An underscore is part of many usernames and must not stand for any
  // character; a percent sign must not widen the match; a backslash is a
  // backslash.
  const wildcards = await answer("wildcards");
  assert.deepEqual(wildcards.calls[0].values.slice(1, 4), [
    "a_b%c\\",
    "a\\_b\\%c\\\\%",
    "% a\\_b\\%c\\\\%",
  ]);
  const fullWidth = await answer("fullWidth");
  assert.equal(fullWidth.calls[0].values[1], "ana");
});

test("nothing typed, or more than any name holds, asks the database nothing", async () => {
  for (const name of ["missing", "empty", "blank", "tooLong"]) {
    const found = await answer(name);
    assert.equal(found.status, 200, name);
    assert.deepEqual(found.body, { data: [] }, name);
    assert.equal(found.calls.length, 0, name);
    assert.equal(found.cacheControl, "private, no-store", name);
  }
  assert.equal((await answer("longest")).calls.length, 1);
});

test("only a signed-in session that has given its code is answered", async () => {
  const anonymous = await answer("anonymous");
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.body.error?.code, "unauthorized");

  // Not part of the public API: a key is refused whatever it holds.
  const key = await answer("key");
  assert.equal(key.status, 403);
  assert.equal(key.body.error?.code, "forbidden");

  const owed = await answer("owed");
  assert.equal(owed.status, 403);
  assert.equal(owed.body.error?.reason, "mfa_required");

  for (const found of [anonymous, key, owed])
    assert.equal(found.calls.length, 0);
});
