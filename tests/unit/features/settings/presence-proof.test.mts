import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ApiError } from "@/shared/api/api-client";
import {
  PresenceFields,
  SignInAgainStep,
  mustSignInFirst,
  needsRecentSignIn,
  presenceAsk,
  presenceAskFrom,
  presenceBody,
  presenceReady,
} from "@/features/settings/components/presence-proof";
import { DeleteAccount } from "@/features/settings/components/delete-account";
import { settingsSecondFactorPath } from "@/features/settings/settings-tabs";
import * as shared from "@/shared/constants/recent-sign-in";
import * as rules from "@/server/api/presence-rules";

const read = (file: string) =>
  readFile(new URL(`../../../../${file}`, import.meta.url), "utf8");

/**
 * Clearing data and deleting the account now ask the owner to show they are
 * here: a password, a fresh sign-in, or a code. The server names what it
 * needs; these are the dialogs reading that and asking for exactly it.
 */

test("each refusal becomes the question it asks", () => {
  assert.deepEqual(presenceAsk({ reason: "password_required" }), {
    need: "password",
    wrong: false,
  });
  assert.deepEqual(presenceAsk({ reason: "password_incorrect" }), {
    need: "password",
    wrong: true,
  });
  assert.deepEqual(
    presenceAsk({ reason: "reauthentication_required", second_factor: true }),
    { need: "sign_in", secondFactor: true, wrongCode: false },
  );
  assert.deepEqual(presenceAsk({ reason: "code_incorrect" }), {
    need: "sign_in",
    secondFactor: true,
    wrongCode: true,
  });
  assert.deepEqual(
    presenceAsk({ reason: "too_many_attempts", retry_after: 120 }),
    { need: "wait", seconds: 120 },
  );
  // A session that still owes its second factor: clearing data answers it
  // as the API's reason, deleting the account as /api/account's error, and
  // both used to fall through to the dialog's generic failure.
  assert.deepEqual(presenceAsk({ reason: "mfa_required" }), {
    need: "second_factor",
  });
  assert.deepEqual(
    presenceAskFrom(
      new ApiError("forbidden", "x", 403, { reason: "mfa_required" }),
    ),
    { need: "second_factor" },
  );
  // Anything else is a failure the caller words itself.
  assert.equal(presenceAsk({ reason: "delete_failed" }), null);
  assert.equal(presenceAsk(null), null);
  // The API client's error carries the reason in its extra fields.
  assert.deepEqual(
    presenceAskFrom(
      new ApiError("forbidden", "x", 403, { reason: "password_required" }),
    ),
    { need: "password", wrong: false },
  );
  assert.equal(presenceAskFrom(new Error("offline")), null);
});

test("the body carries only what was asked for, never the other proof", () => {
  const password = { need: "password", wrong: false } as const;
  const signIn = {
    need: "sign_in",
    secondFactor: true,
    wrongCode: false,
  } as const;
  assert.deepEqual(presenceBody(null, "secret", "123456"), {});
  assert.deepEqual(presenceBody(password, "secret", "123456"), {
    password: "secret",
  });
  assert.deepEqual(presenceBody(signIn, "secret", "123 456"), {
    code: "123456",
  });
  // A recovery code typed without its dash is sent the way it is stored.
  assert.deepEqual(presenceBody(signIn, "", "AbC12x9Yz0"), {
    code: "AbC12-x9Yz0",
  });
  assert.equal(presenceReady(null, "", ""), true);
  assert.equal(presenceReady(password, "", ""), false);
  assert.equal(presenceReady(password, "x", ""), true);
  assert.equal(presenceReady(signIn, "", "12345"), false);
  assert.equal(presenceReady(signIn, "", "123456"), true);
  assert.equal(
    presenceReady({ ...signIn, secondFactor: false }, "", "123456"),
    false,
  );
  assert.equal(presenceReady({ need: "wait", seconds: 60 }, "x", ""), false);
  // Owing the second factor, nothing typed here counts: nothing is sent,
  // and the action waits for the code step.
  const owed = { need: "second_factor" } as const;
  assert.deepEqual(presenceBody(owed, "secret", "123456"), {});
  assert.equal(presenceReady(owed, "secret", "123456"), false);
});

test("each question is asked in all three languages", () => {
  for (const [lang, password, again, code] of [
    ["pt-BR", "Sua senha", "Entrar de novo", "app autenticador"],
    ["en", "Your password", "Sign in again", "authenticator app"],
    ["es", "Tu contraseña", "Iniciar sesión de nuevo", "app autenticadora"],
  ] as const) {
    const field = (ask: Parameters<typeof PresenceFields>[0]["ask"]) =>
      renderToStaticMarkup(
        createElement(PresenceFields, {
          lang,
          ask,
          password: "",
          onPassword: () => {},
          code: "",
          onCode: () => {},
          disabled: false,
          id: "t",
        }),
      );
    const asked = field({ need: "password", wrong: false });
    assert.match(asked, new RegExp(password));
    assert.match(asked, /type="password"/);
    assert.match(
      asked,
      /autoComplete="current-password"|autocomplete="current-password"/,
    );
    const back = field({
      need: "sign_in",
      secondFactor: true,
      wrongCode: false,
    });
    assert.match(back, new RegExp(again));
    assert.match(back, new RegExp(code));
    // Without a second factor there is no code field to offer.
    assert.doesNotMatch(
      field({ need: "sign_in", secondFactor: false, wrongCode: false }),
      new RegExp(code),
    );
  }
});

/**
 * DELETE /api/v1/account/data and DELETE /api/account refuse a session that
 * signed in with its first step only (403, mfa_required). Nothing typed in
 * the dialog gets past that, so it sends the person to the code step the
 * proxy uses for a page load, and back to the tab after it.
 */
test("a session owing its second factor is sent to the code step", () => {
  for (const [lang, why, go] of [
    [
      "pt-BR",
      "Falta confirmar a verificação em duas etapas nesta sessão.",
      "Digitar o código",
    ],
    [
      "en",
      "This session has not confirmed two-factor authentication yet.",
      "Enter the code",
    ],
    [
      "es",
      "Falta confirmar la verificación en dos pasos en esta sesión.",
      "Escribir el código",
    ],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(PresenceFields, {
        lang,
        ask: { need: "second_factor" },
        password: "",
        onPassword: () => {},
        code: "",
        onCode: () => {},
        disabled: false,
        id: "t",
      }),
    );
    assert.match(html, new RegExp(why));
    assert.match(html, new RegExp(go));
    // A link to the code step, coming back to the Data tab by default.
    const next = encodeURIComponent(`/${lang}/settings?tab=data`);
    assert.ok(
      html.includes(`href="/${lang}/auth/mfa?next=${next}"`),
      `${lang}: no link to the code step`,
    );
    // No field: there is nothing to type here. Announced once.
    assert.doesNotMatch(html, /<input/);
    assert.equal(html.match(/role="status"/g)?.length, 1);
  }
  // The address the proxy and the MFA page agree on: /auth/mfa with a next
  // inside the locale, which safeInternalNext lets through.
  assert.equal(
    settingsSecondFactorPath("en", "general"),
    `/en/auth/mfa?next=${encodeURIComponent("/en/settings?tab=general")}`,
  );
  assert.equal(
    settingsSecondFactorPath("es", "nonsense"),
    `/es/auth/mfa?next=${encodeURIComponent("/es/settings?tab=general")}`,
  );
});

test("both destructive actions send the proof in the body, never the address", async () => {
  const data = await read("src/features/settings/components/data-settings.tsx");
  assert.match(
    data,
    /eraseRequest\(category, presenceBody\(ask, password, code\)\)/,
  );
  assert.match(data, /body: JSON\.stringify\(proof\)/);
  assert.doesNotMatch(data, /category=\$\{[^}]*\}&password/);
  const remove = await read(
    "src/features/settings/components/delete-account.tsx",
  );
  assert.match(remove, /\.\.\.presenceBody\(ask, password, code\)/);
  // The card renders with the new prop and without it. (DataSettings needs
  // the app router to render, so only its source is read above.)
  for (const hasPassword of [true, false, undefined])
    assert.match(
      renderToStaticMarkup(
        createElement(DeleteAccount, {
          username: "ana",
          lang: "en",
          hasPassword,
        }),
      ),
      /Delete account/,
    );
  // An account with a password is asked for it before the first request.
  assert.match(data, /passwordAsk && proofFor !== category/);
});

/**
 * An account with no password and a session older than RECENT_SIGN_IN_MINUTES
 * is refused by Better Auth when it tries to mint a session, a second factor
 * or a credential: HTTP 403 with the code RECENT_SIGN_IN_REQUIRED (the
 * assurance plugin in integrations/better-auth/config.ts). Settings answers it
 * with the presence check's own "Entrar de novo" step, never a generic error.
 */
test("the recent sign-in refusal is read from Better Auth's error code", () => {
  assert.equal(
    needsRecentSignIn({
      code: "RECENT_SIGN_IN_REQUIRED",
      status: 403,
      statusText: "Forbidden",
      message: "Sign in again.",
    }),
    true,
  );
  // Better Auth's own freshness refusal (a passkey on a session over a day
  // old) has the same answer.
  assert.equal(
    needsRecentSignIn({ code: "SESSION_NOT_FRESH", status: 403 }),
    true,
  );
  assert.equal(needsRecentSignIn({ code: "MFA_REQUIRED", status: 403 }), false);
  assert.equal(needsRecentSignIn({ status: 403 }), false);
  assert.equal(needsRecentSignIn(null), false);
  assert.equal(needsRecentSignIn(undefined), false);
  assert.equal(needsRecentSignIn("RECENT_SIGN_IN_REQUIRED"), false);
});

test("the sign-in-again step reads the same in every language", () => {
  for (const [lang, again, why] of [
    ["pt-BR", "Entrar de novo", "entre de novo antes de continuar"],
    ["en", "Sign in again", "sign in again before you continue"],
    [
      "es",
      "Iniciar sesión de nuevo",
      "inicia sesión de nuevo antes de continuar",
    ],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(SignInAgainStep, { lang, tab: "security" }),
    );
    assert.match(html, new RegExp(again));
    assert.match(html, new RegExp(why));
    // The reason is announced once, from its notice.
    assert.equal(html.match(/role="status"/g)?.length, 1);
  }
});

test("two-factor setup, removal, recovery codes and a new passkey answer the refusal with the step", async () => {
  const twoFactor = await read(
    "src/features/settings/components/two-factor-settings.tsx",
  );
  // Each Better Auth call that the server can refuse is read for the code.
  for (const call of [
    /needsRecentSignIn\(failed\)\) setSignInAt\("card"\)/, // enable
    /needsRecentSignIn\(removal\?\.error\)/, // disable
    /needsRecentSignIn\(generated\.error\)/, // generate-backup-codes
    /needsRecentSignIn\(failed\)\) setSignInAt\("enroll"\)/, // verify on setup
  ])
    assert.match(twoFactor, call);
  // And the step is drawn where it was met: the card and the three dialogs.
  for (const place of ["card", "enroll", "remove", "recovery"])
    assert.match(
      twoFactor,
      new RegExp(
        `signInAt === "${place}" && \\(\\s*<SignInAgainStep[^>]*tab="security"`,
      ),
    );
  const passkeys = await read(
    "src/features/settings/components/passkey-settings.tsx",
  );
  assert.match(passkeys, /needsRecentSignIn\(actionError\)/);
  assert.match(
    passkeys,
    /signInNeeded && \(\s*<SignInAgainStep[^>]*tab="security"/,
  );
});

/**
 * Turning two-factor off and making new recovery codes check the code first,
 * and Better Auth writes a recovery code off as it checks it, before the
 * removal or the new codes are refused for an old session. The card learnt
 * of the refusal afterwards, with the code (likely one of the last that
 * somebody who lost the phone has) already spent. It now decides first, by
 * the server's own rule.
 */
test("an old session with no password signs in again before a code is spent", () => {
  const now = Date.parse("2026-10-11T12:00:00Z");
  const ago = (minutes: number) => new Date(now - minutes * 60_000);
  const old = ago(shared.RECENT_SIGN_IN_MINUTES);
  // At the window's edge it is no longer recent, as on the server; a session
  // read as JSON (an ISO string) counts the same.
  assert.equal(
    mustSignInFirst({ hasPassword: false, signedInAt: old }, now),
    true,
  );
  assert.equal(
    mustSignInFirst({ hasPassword: false, signedInAt: old.toISOString() }, now),
    true,
  );
  assert.equal(
    mustSignInFirst(
      {
        hasPassword: false,
        signedInAt: ago(shared.RECENT_SIGN_IN_MINUTES - 1),
      },
      now,
    ),
    false,
  );
  // A password is the proof for an account that has one: never asked here.
  assert.equal(
    mustSignInFirst({ hasPassword: true, signedInAt: old }, now),
    false,
  );
  // Unknown is no refusal; the server still decides, and its answer is read.
  assert.equal(
    mustSignInFirst({ hasPassword: null, signedInAt: old }, now),
    false,
  );
  assert.equal(
    mustSignInFirst({ hasPassword: false, signedInAt: null }, now),
    false,
  );
  // The server's rule itself, not a copy that could drift from it.
  assert.equal(rules.signedInRecently, shared.signedInRecently);
  assert.equal(rules.RECENT_SIGN_IN_MINUTES, shared.RECENT_SIGN_IN_MINUTES);
  for (let minutes = 0; minutes <= 30; minutes += 1) {
    const signedInAt = ago(minutes);
    const step = rules.presenceStep(
      { hasPassword: false, twoFactorEnabled: false, signedInAt },
      { password: null, code: null },
      now,
    );
    assert.equal(
      mustSignInFirst({ hasPassword: false, signedInAt }, now),
      "refuse" in step,
      `${minutes} minutes after signing in`,
    );
  }
});

test("the two-factor dialogs decide before they check a code", async () => {
  const source = await read(
    "src/features/settings/components/two-factor-settings.tsx",
  );
  assert.match(source, /mustSignInFirst\(\{ hasPassword, signedInAt \}\)/);
  // The sign-in time comes with the two-factor state, and again after a
  // change, which hands back a session dated now.
  assert.match(source, /signedInAt: data\.session\.createdAt/);
  assert.equal(source.match(/setSignedInAt\(value\.signedInAt\)/g)?.length, 2);
  // Opening a code dialog decides, so it opens on the step.
  assert.match(
    source,
    /function openConfirm[\s\S]{0,400}setSignInAt\(next && signInFirst\(\) \? next : null\)/,
  );
  // Sending it decides again (it may have been opened inside the window),
  // before the code is checked.
  for (const [action, place] of [
    ["confirmRemoval", "remove"],
    ["regenerateRecovery", "recovery"],
  ]) {
    const body = source.slice(source.indexOf(`async function ${action}`));
    const decide = body.search(
      new RegExp(
        `if \\(signInFirst\\(\\)\\) \\{[\\s\\S]{0,80}setSignInAt\\("${place}"\\);\\s*return;`,
      ),
    );
    const check = body.indexOf("verifySecondFactor(parsedConfirm)");
    assert.ok(decide >= 0, `${action} does not decide first`);
    assert.ok(check > decide, `${action} checks the code before deciding`);
  }
  // While the step is the way forward, no field takes a code and there is
  // nothing to send, in either dialog: each try would spend another one.
  for (const place of ["remove", "recovery"]) {
    assert.match(
      source,
      new RegExp(
        `\\{signInAt !== "${place}" && \\(\\s*<>\\s*\\{passwordField\\}\\s*\\{codeField\\}`,
      ),
    );
    assert.match(
      source,
      new RegExp(
        `\\{signInAt !== "${place}" && \\(\\s*<button\\s+type="submit"`,
      ),
    );
  }
});

/**
 * Past the window, an account with no password opens the removal dialog on
 * "Entrar de novo", with no field for a code, while the line under its title
 * still said to confirm with one.
 */
test("the removal dialog says what its sign-in step asks for, not a code", async () => {
  const source = await read(
    "src/features/settings/components/two-factor-settings.tsx",
  );
  const removal = source.slice(
    source.indexOf('open={confirming === "remove"}'),
  );
  const description = removal.slice(
    removal.indexOf("<Dialog.Description"),
    removal.indexOf("</Dialog.Description>"),
  );
  assert.match(
    description,
    /^<Dialog\.Description[^>]*>\s*\{signInAt === "remove"\s*\? tri\(/,
  );
  const step = description.slice(0, description.indexOf(": hasPassword"));
  for (const said of [
    "Desativar pede uma entrada recente, então entre de novo primeiro.",
    "Turning it off needs a recent sign-in, so sign in again first.",
    "Desactivarla requiere un inicio de sesión reciente, así que vuelve a entrar primero.",
  ])
    assert.ok(step.includes(said), said);
  assert.doesNotMatch(
    step,
    /Confirme com|Confirm with|Confirma con|senha|password|contraseña/i,
    "the sign-in step's line asks for a code or a password",
  );
  // An account with no password is not told it goes back to depending on
  // one; the line about the password is for an account that has one.
  const rest = description.slice(step.length);
  assert.match(rest, /^: hasPassword === false\s*\? tri\(/);
  const passwordless = rest.slice(
    rest.indexOf("? tri("),
    rest.lastIndexOf(": tri("),
  );
  assert.doesNotMatch(passwordless, /senha|password|contraseña/i);
  assert.match(rest, /Sem ela, a conta volta a depender só da senha\./);
});

/**
 * Cancelling setup turns the half-made factor off, and that call is gated
 * too. Past the window it was refused, the dialog stayed open, and every way
 * out (Cancel, Escape, the backdrop) went back to the same refused call.
 */
test("a setup that outlived the window closes and asks in the card", async () => {
  const source = await read(
    "src/features/settings/components/two-factor-settings.tsx",
  );
  const cancel = source.slice(
    source.indexOf("async function cancelEnrollment"),
    source.indexOf("async function verifyEnrollment"),
  );
  assert.match(
    cancel,
    /if \(needsRecentSignIn\(failed\)\) \{\s*setEnrollment\(null\);[\s\S]{0,160}setSignInAt\("card"\);\s*return;/,
  );
  assert.doesNotMatch(cancel, /setSignInAt\("enroll"\)/);
  // And the keyboard follows: the setup dialog closes onto the card's step,
  // not onto the start button, which was disabled when it opened.
  assert.match(source, /<SignInAgainStep\s+ref=\{cardSignIn\}/);
  assert.match(
    source,
    /finalFocus=\{signInAt === "card" \? cardSignIn : true\}/,
  );
});

test("signing in again leaves without the browser's prompt, and comes back to the tab", async () => {
  const source = await read(
    "src/features/settings/components/presence-proof.tsx",
  );
  // The bypass is set before the session goes, not after. Only this
  // account leaves the browser (sign-out-scopes.test.mts).
  assert.match(
    source,
    /leaveWithoutAsking\(\);\s*await leaveDeviceAccount\(\{ then: "none" \}\)[\s\S]{0,80}settingsSignInPath\(lang, tab\)/,
  );
  const remove = await read(
    "src/features/settings/components/delete-account.tsx",
  );
  // The deletion's answer has already signed the account out of the
  // browser; the bypass is set before the page is left.
  assert.match(
    remove,
    /leaveWithoutAsking\(\);\s*window\.location\.replace\(`\/\$\{lang\}`\)/,
  );
});
