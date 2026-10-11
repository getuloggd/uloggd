import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { asksToSignInAgain } from "@/features/settings/components/password-settings";

/**
 * Setting a first password, on an account that signs in through another
 * service.
 *
 * For such an account a recent sign-in is the proof that its owner is here
 * before clearing data or deleting the account. A password is a proof that
 * outlives the session, so an old session that could set one could then do
 * either with it: the route asks for a recent sign-in first, and the
 * settings card answers that with the "Entrar de novo" step. The route runs
 * for real in a child process (see the probe), with Better Auth replaced.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/first-password-probe.mts",
);

type Answer = { status: number; body: Record<string, unknown>; set: number };

let probed: Promise<Record<"fresh" | "old" | "owed", Answer>> | undefined;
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

test("an old session signs in again before setting a first password", async () => {
  const { fresh, old, owed } = await probe();
  assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
  assert.equal(fresh.set, 1);

  assert.equal(old.status, 403, JSON.stringify(old.body));
  assert.deepEqual(old.body, {
    error: "reauthentication_required",
    second_factor: false,
  });
  assert.equal(old.set, 0, "nothing reached Better Auth");

  assert.equal(owed.status, 403);
  assert.equal(owed.body.error, "mfa_required");
  assert.equal(owed.set, 0);
});

test("the settings card reads that refusal as the sign-in step", async () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  assert.equal(
    await asksToSignInAgain(
      json(403, { error: "reauthentication_required", second_factor: false }),
    ),
    true,
  );
  assert.equal(
    await asksToSignInAgain(json(403, { error: "mfa_required" })),
    false,
  );
  assert.equal(
    await asksToSignInAgain(json(400, { error: "invalid_password" })),
    false,
  );
  assert.equal(
    await asksToSignInAgain(new Response("not json", { status: 403 })),
    false,
  );

  const card = await readFile(
    "src/features/settings/components/password-settings.tsx",
    "utf8",
  );
  assert.match(card, /if \(await asksToSignInAgain\(response\)\)/);
  assert.match(
    card,
    /signInNeeded && \(\s*<SignInAgainStep[^>]*tab="security"/,
  );
});
