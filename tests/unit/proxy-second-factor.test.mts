import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * A session that owes its second factor reaches the code step and nothing
 * else. Every switch into a two-factor account ("Mudar de conta") leaves its
 * session owing the code, and only a few protected pages used to ask for it:
 * whoever was at the browser could give the code page up and open the
 * account's drafts, library or wallet instead. The proxy runs for real in a
 * child process, with the session and its own account reads replaced (see
 * the probe).
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/proxy-player-probe.mts",
);

type Answer = {
  status: number;
  location: string | null;
  next: string | null;
  reads: string[];
};
type Session = "signed-in" | "owes-mfa" | "owes-reenrollment";

async function probe(
  cases: {
    name: string;
    path: string;
    headers?: Record<string, string>;
    session: Session;
  }[],
) {
  const { stdout } = await run(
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
      env: {
        ...process.env,
        NODE_ENV: "test",
        ULOGGD_E2E: "",
        ARCADE_E2E_ORIGINS: "",
        ULOGGD_MAINTENANCE: "",
        PROBE_CASES: JSON.stringify(
          cases.map((item) => ({ headers: browser(0), ...item })),
        ),
      },
      timeout: 90_000,
    },
  );
  return JSON.parse(stdout.trim().split("\n").pop()!).answers as Record<
    string,
    Answer
  >;
}

/** A browser holding the active session and `others` device accounts. */
function browser(others: number) {
  const pairs = ["uloggd.session_token=active.signature"];
  for (let index = 0; index < others; index += 1)
    pairs.push(`uloggd.session_token_multi-token${index}=token${index}.sig`);
  return { cookie: pairs.join("; ") };
}

/** Where a redirect to the code step says the page was going. */
function toCode(answer: Answer) {
  assert.equal(answer.status, 307);
  const url = new URL(answer.location!);
  assert.equal(url.pathname, "/en/auth/mfa");
  return url.searchParams.get("next");
}

test("a session owing its code is sent to the code from every page, before any account read", async () => {
  const pages = [
    "/en",
    "/en/drafts",
    "/en/wallet",
    "/en/library",
    "/en/journal",
    "/en/game/hades",
    "/en/u/someone",
    "/en/settings?tab=security",
    "/en/suspended",
    "/en/onboarding/username",
    "/en/login?next=%2Fen%2Fdrafts",
  ];
  const answers = await probe([
    ...pages.map((page) => ({
      name: page,
      path: page,
      session: "owes-mfa" as const,
    })),
    {
      // A browser already holding four accounts has no form to open.
      name: "add full",
      path: "/en/login?add=1",
      headers: browser(4),
      session: "owes-mfa",
    },
  ]);
  for (const page of pages) {
    assert.equal(toCode(answers[page]), page, page);
    assert.deepEqual(answers[page].reads, [], page);
  }
  assert.equal(toCode(answers["add full"]), "/en/login?add=1");
});

test("the code step, the rest of /auth and adding an account stay reachable", async () => {
  const answers = await probe([
    {
      name: "code",
      path: "/en/auth/mfa?next=%2Fen%2Fdrafts",
      session: "owes-mfa",
    },
    {
      name: "callback",
      path: "/en/auth/callback?next=%2Fen",
      session: "owes-mfa",
    },
    { name: "reset", path: "/en/auth/reset-password", session: "owes-mfa" },
    {
      name: "add",
      path: "/en/login?add=1",
      headers: browser(1),
      session: "owes-mfa",
    },
  ]);
  for (const [name, answer] of Object.entries(answers)) {
    assert.equal(answer.location, null, name);
    assert.equal(answer.next, "1", name);
    // Nothing is read as the account on the way.
    assert.deepEqual(answer.reads, [], name);
  }
});

test("a session that gave its code, and one only marked for re-enrolment, browse as before", async () => {
  const answers = await probe([
    { name: "verified", path: "/en/drafts", session: "signed-in" },
    { name: "reenrollment", path: "/en/drafts", session: "owes-reenrollment" },
    {
      name: "reenrollment settings",
      path: "/en/settings",
      session: "owes-reenrollment",
    },
  ]);
  assert.equal(answers.verified.next, "1");
  assert.equal(answers.verified.location, null);
  // Re-enrolment has no code that /auth/mfa could take, so it keeps the
  // narrower gate: protected pages only.
  assert.equal(answers.reenrollment.next, "1");
  assert.equal(answers.reenrollment.location, null);
  assert.ok(answers.reenrollment.reads.includes("/account/state"));
  assert.equal(toCode(answers["reenrollment settings"]), "/en/settings");
});
