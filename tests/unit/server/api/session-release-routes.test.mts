import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * A session is not dated before its game came out, as the API holds it.
 *
 * The helper (`journal/server/api/session-release.ts`) and the four routes
 * that date a session run for real in a child process (see the probe), with
 * the transaction and the catalogue replaced: E2E Game 61 came out on
 * 2025-06-15 (its first day is the 14th, the day of grace), E2E Game 60 comes
 * out a year from today, and E2E Game 21 has no release date. What the
 * statements then do with real rows is the request-level spec's
 * (tests/e2e/api-v1.spec.ts).
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/api/fixtures/session-release-probe.mts",
);

type Helper = {
  threw: {
    name: string;
    code: string;
    detail: string;
    extra: Record<string, unknown> | null;
  } | null;
  asked: number;
};
type Answer = {
  status: number;
  body: {
    data?: Record<string, unknown>;
    error?: Record<string, unknown>;
  };
  calls: { sql: string; values: unknown[] }[];
  lookups: number[][];
};

let probed: Promise<{ nextYear: string; answers: Record<string, unknown> }>;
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
async function found<T>(name: string) {
  const answer = (await probe()).answers[name];
  assert.ok(answer, `the probe did not run ${name}`);
  return answer as T;
}

const MESSAGE = "A session cannot be dated before the game came out";

/** The contract's refusal, naming the field and the release's UTC day. */
function beforeRelease(answer: Answer, field: string, release = "2025-06-15") {
  assert.equal(answer.status, 400, JSON.stringify(answer.body));
  assert.deepEqual(answer.body.error, {
    code: "invalid_request",
    message: `${MESSAGE} (${release}).`,
    reason: "before_release",
    field,
    release_date: release,
  });
}

/** Nothing reached the database: the refusal came before any statement. */
function wroteNothing(answer: Answer) {
  assert.deepEqual(
    answer.calls.map((call) => call.sql),
    [],
  );
}

test("the helper refuses a day before the grace and names the field", async () => {
  assert.deepEqual(await found<Helper>("helperRefused"), {
    threw: {
      name: "ApiFailure",
      code: "invalid_request",
      detail: `${MESSAGE} (2025-06-15).`,
      extra: {
        reason: "before_release",
        field: "played_on",
        release_date: "2025-06-15",
      },
    },
    asked: 1,
  });
  assert.equal(
    (await found<Helper>("helperEndOnly")).threw?.extra?.field,
    "ended_on",
  );
  assert.equal((await found<Helper>("helperDays")).threw?.extra?.field, "days");
});

test("the day of grace and the release day itself are allowed", async () => {
  for (const name of ["helperGraceDay", "helperReleaseDay"]) {
    const answer = await found<Helper>(name);
    assert.deepEqual(answer, { threw: null, asked: 1 }, name);
  }
});

test("a release nobody knows refuses nothing", async () => {
  // The catalogue knows the game without a release, does not know the game
  // (which is also its answer when it cannot be read), or answers about
  // another one: each is a release nobody knows.
  for (const name of [
    "helperNoRelease",
    "helperUnknownGame",
    "helperOtherGame",
  ]) {
    const answer = await found<Helper>(name);
    assert.equal(answer.threw, null, name);
  }
});

test("with no day to check the catalogue is not asked", async () => {
  for (const name of ["helperNothing", "helperNoDays"]) {
    const answer = await found<Helper>(name);
    assert.deepEqual(answer, { threw: null, asked: 0 }, name);
  }
});

test("a new session is checked on its start, its default and its end", async () => {
  const before = await found<Answer>("postBefore");
  beforeRelease(before, "played_on");
  wroteNothing(before);

  const grace = await found<Answer>("postGrace");
  assert.equal(grace.status, 201, JSON.stringify(grace.body));
  assert.deepEqual(grace.lookups, [[900_061]]);

  const end = await found<Answer>("postEndBefore");
  beforeRelease(end, "ended_on");
  wroteNothing(end);

  // No played_on is today, and today is before a game a year away.
  const unreleased = await found<Answer>("postTodayUnreleased");
  beforeRelease(unreleased, "played_on", (await probe()).nextYear);
  wroteNothing(unreleased);

  const unknown = await found<Answer>("postNoRelease");
  assert.equal(unknown.status, 201, JSON.stringify(unknown.body));
});

test("a change is checked only on the dates it changes", async () => {
  const moved = await found<Answer>("patchToBefore");
  beforeRelease(moved, "played_on");
  // Refused after update_diary_entry, which the transaction then rolls back,
  // and before the writes that follow it (the sensitive flag here).
  assert.ok(
    !moved.calls.some((call) => call.sql.includes("mark_diary_sensitive")),
  );

  beforeRelease(await found<Answer>("patchEndToBefore"), "ended_on");

  // A session dated before the rule keeps taking edits that leave its dates
  // alone, without asking the catalogue at all.
  for (const name of [
    "patchMinutesOnly",
    "patchOldSameDates",
    "patchOldEndOnStart",
  ]) {
    const answer = await found<Answer>(name);
    assert.equal(answer.status, 200, `${name}: ${JSON.stringify(answer.body)}`);
    assert.deepEqual(answer.lookups, [], name);
  }

  const later = await found<Answer>("patchOldMovedLater");
  assert.equal(later.status, 200, JSON.stringify(later.body));
  assert.deepEqual(later.lookups, [[900_061]]);
});

test("somebody else's session answers 404, never the release", async () => {
  const stranger = await found<Answer>("patchStranger");
  assert.equal(stranger.status, 404, JSON.stringify(stranger.body));
  assert.equal(stranger.body.error?.code, "not_found");
  assert.equal(stranger.body.error?.release_date, undefined);
  assert.deepEqual(stranger.lookups, []);
});

test("a stroke of days is refused whole for one day too early", async () => {
  const before = await found<Answer>("daysBefore");
  beforeRelease(before, "days");
  wroteNothing(before);

  const grace = await found<Answer>("daysGrace");
  assert.equal(grace.status, 200, JSON.stringify(grace.body));
});

test("the timer does not open on a game that is not out yet", async () => {
  const unreleased = await found<Answer>("timerUnreleased");
  beforeRelease(unreleased, "igdb_id", (await probe()).nextYear);
  wroteNothing(unreleased);

  // One lookup serves the check and the game the answer carries.
  const released = await found<Answer>("timerReleased");
  assert.equal(released.status, 201, JSON.stringify(released.body));
  assert.deepEqual(released.lookups, [[900_061]]);
  assert.equal(
    (released.body.data?.game as { id: number } | undefined)?.id,
    900_061,
  );
});
