import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { checkPasswordFirst } from "@/features/settings/components/two-factor-settings";

const read = (file: string) =>
  readFile(new URL(`../../../../${file}`, import.meta.url), "utf8");

/**
 * Turning two-factor off and making new recovery codes, on an account with a
 * password, checked the code before the password: settings verifies the code
 * itself (verify-totp or verify-backup-code, which writes a recovery code
 * off), and only then calls Better Auth's endpoint, which reads only the
 * password. A mistyped password cost one of the codes left to somebody who
 * lost the phone, and the action failed anyway. The dialog now asks the
 * presence check about the password first, and checks a code only after a
 * yes.
 */

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("the password is asked about alone, and each answer is read as the presence dialogs read it", async () => {
  const sent: { url: string; method?: string; body: unknown }[] = [];
  const answers = [
    json(200, { confirmed: true }),
    json(403, { error: "password_incorrect" }),
    json(403, { error: "password_required" }),
    json(429, { error: "too_many_attempts", retry_after: 120 }),
    json(403, { error: "mfa_required" }),
    json(403, { error: "reauthentication_required", second_factor: true }),
    json(401, { error: "unauthorized" }),
    json(500, { error: "check_failed" }),
    new Response("<html>", { status: 503 }),
    // A 200 that is not the route's own answer is no confirmation.
    new Response("<html>", { status: 200 }),
  ];
  const original = globalThis.fetch;
  globalThis.fetch = (async (
    url: string | URL | Request,
    init?: RequestInit,
  ) => {
    sent.push({
      url: String(url),
      method: init?.method,
      body: JSON.parse(String(init?.body)),
    });
    return answers.shift()!;
  }) as typeof fetch;
  try {
    const seen = [];
    for (let index = 0; index < 10; index += 1)
      seen.push(await checkPasswordFirst("typed-password-1"));
    assert.deepEqual(seen, [
      null,
      { need: "password", wrong: true },
      { need: "password", wrong: false },
      { need: "wait", seconds: 120 },
      { need: "second_factor" },
      { need: "sign_in", secondFactor: true, wrongCode: false },
      "failed",
      "failed",
      "failed",
      "failed",
    ]);
  } finally {
    globalThis.fetch = original;
  }
  // Only the password goes, and only to the check: never a code.
  for (const request of sent) {
    assert.equal(request.url, "/api/account/presence");
    assert.equal(request.method, "POST");
    assert.deepEqual(request.body, { password: "typed-password-1" });
  }
});

test("removing two-factor and new recovery codes check the password before a code", async () => {
  const source = await read(
    "src/features/settings/components/two-factor-settings.tsx",
  );
  for (const [action, place] of [
    ["confirmRemoval", "remove"],
    ["regenerateRecovery", "recovery"],
  ]) {
    const start = source.indexOf(`async function ${action}`);
    const body = source.slice(start, source.indexOf("\n  }\n", start));
    const password = body.indexOf(
      `if (hasPassword && !(await passwordFirst("${place}"))) return;`,
    );
    const code = body.indexOf("verifySecondFactor(parsedConfirm)");
    assert.ok(password >= 0, `${action} does not check the password first`);
    assert.ok(code > password, `${action} checks a code before the password`);
    // And the action itself still sends the password: Better Auth's own
    // check on it stays.
    assert.match(body, /password: confirmPassword \|\| undefined/);
  }
  // The check is the presence route's, and any refusal stops the dialog
  // before the code.
  const first = source.slice(
    source.indexOf("async function passwordFirst"),
    source.indexOf("async function confirmRemoval"),
  );
  assert.match(
    first,
    /const ask = await checkPasswordFirst\(confirmPassword\);/,
  );
  assert.match(first, /if \(ask === null\) return true;/);
  assert.match(first, /return false;\s*\}\s*$/);
  assert.doesNotMatch(first, /verifySecondFactor|twoFactor\./);
  // A wrong password is said in three languages, with the code kept.
  for (const said of [
    "Essa não é a senha da conta. O código não foi usado.",
    "That is not the account's password. The code was not used.",
    "Esa no es la contraseña de la cuenta. El código no se usó.",
  ])
    assert.ok(first.includes(said), said);
  assert.doesNotMatch(first, /setConfirmCode\(/);
  // A wait or a second factor still owed is drawn by the presence fields,
  // in both dialogs.
  for (const place of ["remove", "recovery"])
    assert.match(source, new RegExp(`\\{refusedStep\\("${place}"\\)\\}`));
});
