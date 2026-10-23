import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * A journal note is held to 1000 on every route that writes one.
 *
 * The three routes (logging a session, changing one, closing a play session)
 * all write `diary_entries.note`, a varchar(1000) whose check counts 1000
 * code points after the spaces around it are trimmed. The routes count 1000
 * UTF-16 units as sent, as the forms' maxLength does: never more than the
 * column takes, so a long note is a field error and not a failed statement.
 * Closing a session once accepted 5000, and the column then refused anything
 * past 1000 with an internal error. The handlers run for real in a child
 * process (see the probe); what the column does with a note at the limit is
 * the request-level spec's (tests/e2e/api-v1.spec.ts).
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/api/fixtures/journal-note-probe.mts",
);

type Answer = {
  status: number;
  body: { data?: unknown; error?: Record<string, unknown> };
  calls: { sql: string; values: unknown[] }[];
};
type Probed = {
  notes: Record<string, string>;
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
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}
async function found(name: string) {
  const answer = (await probe()).answers[name];
  assert.ok(answer, `the probe did not run ${name}`);
  return answer;
}

/** The statement that writes the note, for each route. */
const WRITES = {
  post: "save_diary_entry(",
  patch: "update_diary_entry(",
  close: "close_play_session(",
} as const;
const SUCCESS = { post: 201, patch: 200, close: 200 } as const;

test("a note of 1000 reaches the database whole, on every route", async () => {
  const { notes } = await probe();
  for (const route of ["post", "patch", "close"] as const) {
    const answer = await found(`${route}.atLimit`);
    assert.equal(answer.status, SUCCESS[route], JSON.stringify(answer.body));
    const write = answer.calls.find((call) => call.sql.includes(WRITES[route]));
    assert.ok(write, `${route} did not write`);
    assert.ok(write.values.includes(notes.atLimit), route);
  }
});

test("a note past 1000 is a field error, and nothing is written", async () => {
  for (const route of ["post", "patch", "close"] as const)
    for (const note of ["pastLimit", "pastInUnits"]) {
      const answer = await found(`${route}.${note}`);
      assert.equal(answer.status, 400, `${route}.${note}`);
      assert.deepEqual(answer.body.error, {
        code: "invalid_request",
        message: "note must be text of at most 1000 characters.",
      });
      assert.ok(
        !answer.calls.some((call) => call.sql.includes(WRITES[route])),
        `${route}.${note} wrote`,
      );
    }
});
