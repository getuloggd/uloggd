import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  presenceStep,
  readPresenceProof,
  RECENT_SIGN_IN_MINUTES,
} from "@/server/api/presence-rules";

/**
 * Clearing data and deleting the account asked for nothing but the session,
 * so a laptop left signed in was enough to empty an account or delete it.
 * These are the rules for what proves the owner is the one asking.
 */

const NOW = Date.parse("2026-10-10T12:00:00Z");
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000);
const none = { password: null, code: null };

test("an account with a password is asked for it, however fresh the session", () => {
  const account = {
    hasPassword: true,
    twoFactorEnabled: false,
    signedInAt: minutesAgo(1),
  };
  assert.deepEqual(presenceStep(account, none, NOW), {
    refuse: { reason: "password_required" },
  });
  assert.deepEqual(
    presenceStep(account, { password: "hunter22", code: null }, NOW),
    { check: "password", password: "hunter22" },
  );
  // A code is not a password: with two-factor on, it still asks for the
  // password, since that is what the account has.
  assert.deepEqual(
    presenceStep(
      { ...account, twoFactorEnabled: true },
      { password: null, code: "123456" },
      NOW,
    ),
    { refuse: { reason: "password_required" } },
  );
});

test("without a password, a recent sign-in is the proof", () => {
  const fresh = {
    hasPassword: false,
    twoFactorEnabled: false,
    signedInAt: minutesAgo(RECENT_SIGN_IN_MINUTES - 1),
  };
  assert.deepEqual(presenceStep(fresh, none, NOW), { check: "nothing" });

  const stale = { ...fresh, signedInAt: minutesAgo(RECENT_SIGN_IN_MINUTES) };
  assert.deepEqual(presenceStep(stale, none, NOW), {
    refuse: { reason: "reauthentication_required", second_factor: false },
  });
  // A code means nothing to an account with no second factor to check it.
  assert.deepEqual(
    presenceStep(stale, { password: null, code: "123456" }, NOW),
    { refuse: { reason: "reauthentication_required", second_factor: false } },
  );
  // A date that cannot be read is not a recent one.
  assert.deepEqual(
    presenceStep({ ...fresh, signedInAt: "not a date" }, none, NOW),
    { refuse: { reason: "reauthentication_required", second_factor: false } },
  );
});

test("without a password but with two-factor, a code stands in for signing in again", () => {
  const stale = {
    hasPassword: false,
    twoFactorEnabled: true,
    signedInAt: minutesAgo(60),
  };
  assert.deepEqual(presenceStep(stale, none, NOW), {
    refuse: { reason: "reauthentication_required", second_factor: true },
  });
  assert.deepEqual(
    presenceStep(stale, { password: null, code: "123456" }, NOW),
    { check: "totp", code: "123456" },
  );
  assert.deepEqual(
    presenceStep(stale, { password: null, code: "AbC12-x9Yz0" }, NOW),
    { check: "backup", code: "AbC12-x9Yz0" },
  );
});

test("only text counts as a proof, and a code loses its spaces", () => {
  assert.deepEqual(readPresenceProof(undefined), none);
  assert.deepEqual(readPresenceProof({ password: 12, code: ["1"] }), none);
  assert.deepEqual(readPresenceProof({ password: "", code: "  " }), none);
  assert.deepEqual(readPresenceProof({ password: " pass ", code: "123 456" }), {
    password: " pass ",
    code: "123456",
  });
});

test("both destructive routes check presence before they remove anything", async () => {
  const data = await readFile("src/app/api/v1/account/data/route.ts", "utf8");
  assert.ok(
    data.indexOf("provePresence(") > 0 &&
      data.indexOf("provePresence(") < data.indexOf("erase_account_data"),
    "clearing data checks presence first",
  );
  const account = await readFile("src/app/api/account/route.ts", "utf8");
  assert.ok(
    account.indexOf("provePresence(") > 0 &&
      account.indexOf("provePresence(") <
        account.indexOf("deleteOwnAccount(user)"),
    "deleting the account checks presence first",
  );
  // Every proof that is checked spends a try: the check runs on a live
  // session, which is what somebody who found it open already has.
  const check = await readFile("src/server/api/presence.ts", "utf8");
  assert.ok(
    check.indexOf("await claimAttempt(") < check.indexOf("verifyPassword("),
    "a try is spent before the password is checked",
  );
});
