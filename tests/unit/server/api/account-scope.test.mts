import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * With several accounts in one browser ("Mudar de conta"), what `apiRoute`
 * answers has to stay with the account it was for: a write from a tab left
 * open on another account is refused, and a copy the browser keeps is never
 * read back for another identity. Run for real in a child process (see the
 * probe).
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/api/fixtures/account-scope-probe.mts",
);

type Answer = {
  given: string | null;
  actedAs: string | null;
  status: number;
  body: { data?: unknown; error?: { code: string; reason?: string } } | null;
  ran: boolean;
  cacheControl: string | null;
  vary: string | null;
};

let probed: Promise<Record<string, Answer>>;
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
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!).answers);
  return probed;
}

test("a session write naming another account is refused before it runs", async () => {
  const answers = await probe();
  for (const name of ["writeStale", "patchStale", "deleteStale"]) {
    const answer = answers[name];
    assert.equal(answer.status, 409, name);
    assert.equal(answer.body?.error?.code, "conflict", name);
    assert.equal(answer.body?.error?.reason, "account_changed", name);
    assert.equal(answer.ran, false, `${name} reached the handler`);
  }
});

test("the account the page was rendered for writes as before", async () => {
  const answers = await probe();
  assert.equal(answers.writeAsShown.status, 200);
  assert.equal(answers.writeAsShown.ran, true);
});

test("no header, a read, a key or nobody signed in is never checked", async () => {
  const answers = await probe();
  // Raw fetches and the previous build send no header.
  assert.equal(answers.writeUnnamed.status, 200);
  assert.equal(answers.writeUnnamed.ran, true);
  // Reads change nothing, so a stale tab may still read.
  assert.equal(answers.readStale.status, 200);
  // A key has no browser to be stale in.
  assert.equal(answers.keyStale.status, 200);
  assert.equal(answers.keyStale.ran, true);
  // Signed out in another tab: there is no account to write as.
  assert.equal(answers.anonymousStale.status, 200);
});

test("a copy the browser may keep is kept per credential", async () => {
  const answers = await probe();
  assert.equal(
    answers.anonymousRead.cacheControl,
    "private, max-age=30, stale-while-revalidate=120",
  );
  assert.equal(
    answers.signedInShared.cacheControl,
    "private, max-age=60, stale-while-revalidate=240",
  );
  for (const name of ["anonymousRead", "signedInShared"]) {
    const vary = (answers[name].vary ?? "")
      .split(",")
      .map((part) => part.trim().toLowerCase());
    assert.ok(vary.includes("cookie"), `${name}: Vary ${answers[name].vary}`);
    assert.ok(
      vary.includes("authorization"),
      `${name}: Vary ${answers[name].vary}`,
    );
  }
  // An answer the browser does not keep says nothing about it.
  for (const name of ["signedInRead", "anonymousWrite"]) {
    assert.equal(answers[name].cacheControl, null, name);
    assert.equal(answers[name].vary, null, name);
  }
});

test("a session owing its second factor is nobody: refused, or answered as anybody", async () => {
  const answers = await probe();
  // A switch into a two-factor account owes the code every time. Until it is
  // given, nothing that belongs to the account is read or written, whether
  // or not the database has a rule for that table.
  for (const name of ["owesRead", "owesWrite", "owesUnnamed"]) {
    const answer = answers[name];
    assert.equal(answer.status, 403, name);
    assert.equal(answer.body?.error?.code, "forbidden", name);
    assert.equal(answer.body?.error?.reason, "mfa_required", name);
    assert.equal(answer.ran, false, `${name} reached the handler`);
    assert.equal(answer.actedAs, null, name);
  }
  // A tab still showing another account is told to reload, as before.
  assert.equal(answers.owesStale.status, 409);
  assert.equal(answers.owesStale.body?.error?.reason, "account_changed");
  assert.equal(answers.owesStale.ran, false);
  // A public route answers as it would anybody, and the browser keeps no
  // copy of it: after the code the cookies are the same, and the account
  // would read the anonymous answer back.
  for (const name of ["owesPublicRead", "owesPublicWrite", "owesShared"]) {
    const answer = answers[name];
    assert.equal(answer.status, 200, name);
    assert.equal(answer.ran, true, name);
    assert.equal(answer.given, null, `${name} was handed the account`);
    assert.equal(answer.actedAs, null, `${name} ran as the account`);
    assert.equal(answer.cacheControl, null, name);
    assert.equal(answer.vary, null, name);
  }
  // A session that gave its code acts as itself.
  assert.equal(answers.signedInOwned.status, 200);
  assert.equal(
    answers.signedInOwned.given,
    "00000000-0000-4000-8000-00000000000a",
  );
  assert.equal(
    answers.signedInOwned.actedAs,
    "00000000-0000-4000-8000-00000000000a",
  );
});
