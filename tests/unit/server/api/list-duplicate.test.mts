import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * What duplicating a list answers and asks the database (migration 0143):
 * the source found by either id as the caller, `duplicate_game_list` called
 * with the copy's name cut as the database cuts it, the new list in
 * `POST /lists`'s shape, each refusal as the generic mapping reads it, and
 * the credit `GET /lists/{id}` reads as the viewer.
 *
 * The handlers run for real in a child process (see the probe), with only
 * identity, the rate counter, the transaction and the media queue replaced.
 * What the database does with the statements is
 * tests/db/duplicate-list.test.mts; the request over the wire is
 * tests/e2e/api-v1.spec.ts.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/api/fixtures/list-duplicate-probe.mts",
);

type Call = { sql: string; values: unknown[] };
type Answer = {
  status: number;
  body: {
    data?: Record<string, unknown>;
    error?: { code: string; message: string; retry_after?: number };
  } | null;
  calls: Call[];
};
type Probed = {
  ids: { SOURCE: string; COPY: string; OWNER: string };
  origin: unknown;
  answers: Record<string, Answer>;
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
    {
      env: { ...process.env, NODE_ENV: "test" },
      timeout: 120_000,
      maxBuffer: 16 * 1024 * 1024,
    },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}
async function answer(name: string) {
  const found = (await probe()).answers[name];
  assert.ok(found, `the probe did not run ${name}`);
  return found;
}
const call = (found: Answer, marker: string) =>
  found.calls.find((one) => one.sql.includes(marker));
const copied = (found: Answer) => call(found, "public.duplicate_game_list(");

function refused(found: Answer, status: number, code: string) {
  assert.equal(found.status, status, JSON.stringify(found.body));
  assert.equal(found.body?.error?.code, code);
}

test("a list is copied through duplicate_game_list, as the caller, and answered as POST /lists answers a new one", async () => {
  const { SOURCE, COPY } = (await probe()).ids;
  const named = await answer("named");
  assert.equal(named.status, 201, JSON.stringify(named.body));
  // Found as the caller first, by either id, so a list they cannot read is
  // a 404 before anything is written.
  const found = call(named, "from public.game_lists")!;
  assert.match(found.sql, /where id::text = \$1 or public_id = \$1/);
  assert.deepEqual(found.values, [SOURCE]);
  const made = copied(named)!;
  assert.match(made.sql, /source_list => \$1, copy_name => \$2/);
  assert.deepEqual(made.values, [SOURCE, "Top 15 (copy)"]);
  // Exactly POST /lists's keys, in its order.
  assert.deepEqual(Object.keys(named.body?.data ?? {}), [
    "id",
    "public_id",
    "name",
    "description",
    "visibility",
    "ranked",
    "kind",
    "tier_shape",
    "comments_scope",
    "created_at",
    "draft",
  ]);
  assert.equal(named.body?.data?.id, COPY);
  assert.equal(named.body?.data?.draft, true);
  assert.equal(named.body?.data?.visibility, "PRIVATE");

  // The short id a link carries finds the list, and the function gets the
  // uuid it found.
  const byPublicId = await answer("byPublicId");
  assert.equal(byPublicId.status, 201);
  assert.deepEqual(call(byPublicId, "from public.game_lists")!.values, [
    "Top15abcd",
  ]);
  assert.equal(copied(byPublicId)!.values[0], SOURCE);

  // A key holding lists.read and lists.write duplicates as the session does.
  const keyed = await answer("writeKey");
  assert.equal(keyed.status, 201, JSON.stringify(keyed.body));
  assert.equal(copied(keyed)!.values[1], "Mine now");
});

test("the copy's name is optional, and cut to 100 code points rather than refused", async () => {
  // No name, or an empty one, is the original's, which the function decides.
  for (const name of ["noBody", "blankName"]) {
    const found = await answer(name);
    assert.equal(found.status, 201, JSON.stringify(found.body));
    assert.equal(copied(found)!.values[1], null);
  }
  // Counted in code points, as the database counts: the emoji is one.
  const long = await answer("longName");
  assert.equal(long.status, 201, JSON.stringify(long.body));
  const sent = copied(long)!.values[1] as string;
  assert.equal([...sent].length, 100);
  assert.equal(sent, `${"a".repeat(97)}\u{1F3AE} (`);
});

test("what is not a request is refused before anything runs", async () => {
  for (const name of ["nameNotText", "nameTooLong", "notJson", "badId"]) {
    const found = await answer(name);
    refused(found, 400, "invalid_request");
    assert.deepEqual(found.calls, [], name);
  }
  refused(await answer("visitor"), 401, "unauthorized");
  assert.deepEqual((await answer("visitor")).calls, []);
  refused(await answer("readKey"), 403, "insufficient_scope");
  assert.deepEqual((await answer("readKey")).calls, []);
  // The copy answers what the original says, so writing alone is not enough.
  const writeOnly = await answer("writeOnlyKey");
  refused(writeOnly, 403, "insufficient_scope");
  assert.deepEqual(writeOnly.calls, []);
});

test("the database's refusals are answered as every list route answers them", async () => {
  // Not found by the caller: nothing is copied.
  const missing = await answer("missing");
  refused(missing, 404, "not_found");
  assert.equal(copied(missing), undefined);
  // Somebody else's draft, found by a collaborator, is refused by the
  // function with the same 404.
  refused(await answer("unreadable"), 404, "not_found");
  const limited = await answer("rateLimited");
  refused(limited, 429, "rate_limited");
  assert.equal(limited.body?.error?.retry_after, 1800);
  refused(await answer("suspended"), 403, "forbidden");
});

test("a copy credits its original as the viewer reads it, and nothing when it may not", async () => {
  const { origin } = await probe();
  const credited = await answer("detailCredited");
  assert.equal(credited.status, 200, JSON.stringify(credited.body));
  assert.deepEqual(credited.body?.data?.duplicated_from, origin);
  // Read in the list's own statement, under the viewer's policies, and
  // never for a copy of the owner's own list nor from an original that is a
  // draft again (duplicate_game_list refuses somebody else's draft too).
  const read = call(credited, "select l.id,l.public_id,l.profile_id")!;
  assert.match(
    read.sql,
    /from public\.game_lists o join public\.profiles op on op\.id = o\.profile_id where o\.id = l\.duplicated_from and o\.profile_id <> l\.profile_id and not o\.draft\) as duplicated_from/,
  );
  assert.match(
    read.sql,
    /'owner',json_build_object\('username',op\.username,'display_name',op\.display_name\)/,
  );

  const uncredited = await answer("detailUncredited");
  assert.equal(uncredited.status, 200);
  assert.equal(uncredited.body?.data?.duplicated_from, null);
});
