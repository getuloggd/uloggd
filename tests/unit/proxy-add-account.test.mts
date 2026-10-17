import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { MAX_DEVICE_ACCOUNTS } from "@/integrations/better-auth/cookies";
import {
  addAccountPath,
  isAddAccountRequest,
  mayAddDeviceAccount,
} from "@/features/auth/add-account";

/**
 * "Adicionar conta" is `/login?add=1`: the one way a signed-in visitor
 * reaches the sign-in form, while the browser holds fewer than
 * MAX_DEVICE_ACCOUNTS accounts. Every other visit to /login while signed in
 * is still sent on. The proxy runs for real in a child process, with the
 * session and its own account reads replaced (see the probe).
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
};

async function probe(
  cases: {
    name: string;
    path: string;
    headers?: Record<string, string>;
    session?: "none" | "signed-in";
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
        PROBE_CASES: JSON.stringify(cases),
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
  pairs.push("uloggd.last_used_login_method=email");
  return { cookie: pairs.join("; ") };
}

const site = (location: string | null) =>
  location ? new URL(location).pathname + new URL(location).search : null;

test("the add mode is its own query, and counts device cookies like the plugin", () => {
  assert.equal(addAccountPath("en"), "/en/login?add=1");
  assert.equal(
    addAccountPath("pt-BR", "/pt-BR/settings?tab=security"),
    "/pt-BR/login?add=1&next=%2Fpt-BR%2Fsettings%3Ftab%3Dsecurity",
  );
  assert.equal(isAddAccountRequest(new URLSearchParams("add=1")), true);
  assert.equal(isAddAccountRequest({ add: "1" }), true);
  for (const other of ["add=0", "add=true", "add", ""])
    assert.equal(isAddAccountRequest(new URLSearchParams(other)), false, other);
  assert.equal(isAddAccountRequest({ add: ["1", "1"] }), false);
  assert.equal(MAX_DEVICE_ACCOUNTS, 4);
  assert.equal(mayAddDeviceAccount(null), true);
  assert.equal(mayAddDeviceAccount(browser(3).cookie), true);
  assert.equal(mayAddDeviceAccount(browser(4).cookie), false);
  // The secure prefix production uses counts the same.
  assert.equal(
    mayAddDeviceAccount(
      Array.from(
        { length: 4 },
        (_, index) => `__Secure-uloggd.session_token_multi-t${index}=v`,
      ).join("; "),
    ),
    false,
  );
});

test("a signed-in visitor reaches the sign-in form only to add an account, while there is room", async () => {
  const answers = await probe([
    {
      name: "plain",
      path: "/en/login",
      headers: browser(0),
      session: "signed-in",
    },
    {
      name: "addAlone",
      path: "/en/login?add=1",
      headers: browser(0),
      session: "signed-in",
    },
    {
      name: "addThree",
      path: "/en/login?add=1&next=/en/settings",
      headers: browser(3),
      session: "signed-in",
    },
    {
      name: "addFull",
      path: "/en/login?add=1",
      headers: browser(4),
      session: "signed-in",
    },
    {
      name: "addFullNext",
      path: "/en/login?add=1&next=/en/settings",
      headers: browser(4),
      session: "signed-in",
    },
    {
      name: "notAdd",
      path: "/en/login?add=0",
      headers: browser(1),
      session: "signed-in",
    },
    { name: "signedOut", path: "/en/login?add=1" },
  ]);

  // The form, for an account to join this browser.
  for (const name of ["addAlone", "addThree", "signedOut"]) {
    assert.equal(answers[name].location, null, name);
    assert.equal(answers[name].next, "1", name);
  }
  // Every other signed-in visit is sent on, as before.
  assert.equal(site(answers.plain.location), "/en");
  assert.equal(site(answers.notAdd.location), "/en");
  assert.equal(site(answers.addFull.location), "/en");
  assert.equal(site(answers.addFullNext.location), "/en/settings");
});
