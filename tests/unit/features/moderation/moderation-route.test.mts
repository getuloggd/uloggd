import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * What the console's route answers, and what it asks the database.
 *
 * The route and the server actions run for real in a child process (see the
 * probe), with only identity and the transaction replaced, so the outcomes
 * and statuses here are the ones the console receives. What the definer
 * functions then do with real rows is tested in tests/db.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/features/moderation/moderation-route-probe.mts",
);

type Answer = {
  status: number;
  retryAfter: string | null;
  body: { ok?: boolean; data?: unknown; error?: string; current?: unknown };
  calls: { sql: string; params: unknown[] }[];
};

let probed: Promise<{
  ids: Record<"FIRST" | "GONE" | "THIRD", string>;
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

test("a bulk decision names a report that is gone instead of failing the rest", async () => {
  const { ids } = await probe();
  const found = await answer("bulkWithGone");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  // The first had already committed when the second turned out to be gone;
  // the request used to fail as a whole, so the console said nothing was
  // decided and kept the gone report selected.
  assert.deepEqual(found.body.data, [
    { report: ids.FIRST, ok: true, current: null, gone: false, refused: false },
    { report: ids.GONE, ok: false, current: null, gone: true, refused: false },
    {
      report: ids.THIRD,
      ok: false,
      current: "DISMISSED",
      gone: false,
      refused: false,
    },
  ]);
  // Every report was still asked about, each against its own status.
  assert.equal(
    found.calls.filter((call) => call.sql.includes("moderate_report")).length,
    3,
  );
});

test("a bulk decision names the reports outside the caller's reach", async () => {
  const { ids } = await probe();
  // A report about the moderator (22023) or about staff (42501), after one
  // that already committed: those two used to fail the whole request.
  const found = await answer("bulkOutOfReach");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  assert.deepEqual(found.body.data, [
    { report: ids.FIRST, ok: true, current: null, gone: false, refused: false },
    { report: ids.GONE, ok: false, current: null, gone: false, refused: true },
    { report: ids.THIRD, ok: false, current: null, gone: false, refused: true },
  ]);
  // Refused on every report is the request refused, with nothing decided.
  const none = await answer("bulkAllRefused");
  assert.equal(none.status, 403);
  assert.equal(none.body.error, "refused");
});

test("a bulk decision that fails for any other reason fails as a whole", async () => {
  const found = await answer("bulkDown");
  assert.equal(found.status, 500);
  assert.equal(found.body.error, "internal");
});

test("a write that met another on the same rows is busy, to try again, not a 500", async () => {
  // A deadlock (40P01) or a lock timeout (55P03) rolls the transaction back:
  // nothing is wrong with the request, and the console says to try again.
  for (const name of ["deadlock", "lockTimeout", "bulkDeadlock"]) {
    const found = await answer(name);
    assert.equal(found.status, 503, `${name}: ${JSON.stringify(found.body)}`);
    assert.deepEqual(found.body, { error: "busy" }, name);
    assert.equal(found.retryAfter, "1", name);
  }
  // In a bulk decision the reports before it were still each asked about in
  // their own transaction, and the one that met the deadlock was the last.
  const bulk = await answer("bulkDeadlock");
  assert.equal(
    bulk.calls.filter((call) => call.sql.includes("moderate_report")).length,
    2,
  );
  // Anything else is still a failure, not something to retry.
  const down = await answer("bulkDown");
  assert.equal(down.status, 500);
  assert.equal(down.retryAfter, null);
});

test("a reopen that meets a unique index is a conflict, not a 500", async () => {
  const duplicate = await answer("reopenDuplicate");
  assert.equal(duplicate.status, 409, JSON.stringify(duplicate.body));
  assert.equal(duplicate.body.error, "conflict");
  assert.equal(duplicate.body.current, null);
  const stale = await answer("stale");
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body, { error: "conflict", current: "RESOLVED" });
});

test("a removal says what it did and where its report stands", async () => {
  const removed = await answer("removed");
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.body.data, { changed: true, report: "RESOLVED" });
  // The report is read back in the same transaction as the removal.
  assert.equal(removed.calls.length, 2);
  assert.match(removed.calls[1].sql, /from public\.reports where id = \$1/);

  // Marking what was already marked changes nothing; the console must not
  // call the report resolved when the database left it open.
  const marked = await answer("alreadyMarked");
  assert.deepEqual(marked.body.data, { changed: false, report: "OPEN" });

  // Straight from an account there is no report to read.
  const direct = await answer("removedFromAccount");
  assert.deepEqual(direct.body.data, { changed: true, report: null });
  assert.equal(direct.calls.length, 1);
});

test("a case is decided in one call, each report answered on its own", async () => {
  const { ids } = await probe();
  const found = await answer("decideCase");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  // One call to `moderate_reports` for the whole case, not one per report.
  assert.equal(found.calls.length, 1);
  assert.match(
    found.calls[0].sql,
    /public\.moderate_reports\(target_reports=>/,
  );
  assert.deepEqual(found.calls[0].params[0], [ids.FIRST, ids.GONE, ids.THIRD]);
  assert.deepEqual(found.calls[0].params[3], ["OPEN", "REVIEWING", null]);
  assert.deepEqual(found.body.data, [
    { report: ids.FIRST, ok: true, current: null, gone: false, refused: false },
    { report: ids.GONE, ok: false, current: null, gone: true, refused: false },
    {
      report: ids.THIRD,
      ok: false,
      current: "DISMISSED",
      gone: false,
      refused: false,
    },
  ]);
  // A release of a report somebody else took over meanwhile is a conflict
  // like the others, not a refusal: the console says somebody else got there
  // first (`caseRefusal`).
  const release = await answer("releaseTakenOver");
  assert.equal(release.status, 200, JSON.stringify(release.body));
  assert.deepEqual(release.body.data, [
    {
      report: ids.FIRST,
      ok: false,
      current: "REVIEWING",
      gone: false,
      refused: false,
    },
  ]);
  // Refused on every report is the request refused, with nothing decided.
  const refused = await answer("decideAllRefused");
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error, "refused");
  // Rolled back whole by a deadlock: busy, to try again.
  const busy = await answer("decideDeadlock");
  assert.equal(busy.status, 503);
  assert.equal(busy.retryAfter, "1");
  // More than a decision may carry never reaches the database.
  const many = await answer("decideTooMany");
  assert.equal(many.status, 400);
  assert.equal(many.calls.length, 0);
});

test("a warning or a removal from a case names its reports, and says where they stand", async () => {
  const { ids } = await probe();
  const warned = await answer("warnFromCase");
  assert.equal(warned.status, 200, JSON.stringify(warned.body));
  assert.match(
    warned.calls[0].sql,
    /public\.moderate_profile\([^)]*target_reports=>/,
  );
  assert.deepEqual(warned.calls[0].params.at(-1), [ids.FIRST, ids.GONE]);
  assert.deepEqual(warned.body.data, { report: "RESOLVED" });
  // With when it committed, by the server's clock, which the console holds
  // the case's decision by.
  assert.equal(typeof (warned.body as { at?: unknown }).at, "string");
  // Where the named reports stand is the same whatever order they are read
  // in: a sanction over a report dismissed before still closes the case, and
  // one left open keeps it open.
  assert.deepEqual((await answer("warnMixed")).body.data, {
    report: "RESOLVED",
  });
  assert.deepEqual((await answer("warnLeftOpen")).body.data, {
    report: "OPEN",
  });
  // A crowd: up to 1000 named in the one call, resolved with the action; a
  // decision stays at 100 (`decideTooMany`).
  for (const name of ["warnCrowd", "removeCrowd"]) {
    const crowd = await answer(name);
    assert.equal(crowd.status, 200, `${name} ${JSON.stringify(crowd.body)}`);
    assert.match(crowd.calls[0].sql, /target_reports=>/, name);
    assert.equal((crowd.calls[0].params.at(-1) as string[]).length, 1000, name);
  }
  const tooBig = await answer("warnTooBig");
  assert.equal(tooBig.status, 400);
  assert.equal(tooBig.calls.length, 0);
  // From the accounts view: the form every earlier build called.
  const plain = await answer("warnFromAccount");
  assert.equal(plain.status, 200);
  assert.doesNotMatch(plain.calls[0].sql, /target_reports/);
  assert.equal(plain.calls.length, 1);
  // A removal resolves every report of the case it came from.
  const removed = await answer("removedFromCase");
  assert.match(
    removed.calls[0].sql,
    /public\.moderate_post\([^)]*target_reports=>/,
  );
  assert.match(removed.calls[1].sql, /where id = any\(\$1::uuid\[\]\)/);
  assert.deepEqual(removed.body.data, { changed: true, report: "RESOLVED" });
});

test("one case in full is read by its key, and an unknown one is not found", async () => {
  const known = await answer("caseKnown");
  assert.equal(known.status, 200, JSON.stringify(known.body));
  // Read under the key the database writes, whatever case it was asked in.
  const body = known.body as unknown as {
    case?: { case: { case_key: string } };
  };
  assert.equal(
    body.case?.case.case_key,
    "REVIEW:00000000-0000-4000-8000-0000000000b1",
  );
  assert.equal((await answer("caseGone")).status, 404);
  assert.equal((await answer("caseMalformed")).status, 400);
});
