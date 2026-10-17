import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  expiredCookie,
  lastingSetCookie,
  lastingSetCookies,
} from "@/server/auth/route-cookies.ts";
import {
  browserKeeps,
  expires,
  throughNextMerge,
} from "./fixtures/next-cookie-merge.mts";

/**
 * A route that signs an account out sends Better Auth's expiries on, and
 * Next rewrites them on the way: "Sair" left a signed-out browser holding an
 * empty session cookie, an empty device cookie and the proxy's two
 * (`tests/e2e/sign-out.spec.ts` expects none at all). Checked against Next's
 * own merge, with a browser's reading of what comes out of it.
 */

const SIGNED_IN = [
  "uloggd.session_token",
  "uloggd.session_token_multi-abc",
  "uloggd-active",
  "uloggd-onboarded",
];

/** Better Auth's expiries, as `expireCookie` writes them. */
const BETTER_AUTH_EXPIRIES = [
  "uloggd.session_token_multi-abc=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax",
  "uloggd.session_token=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax",
  "uloggd.session_data=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax",
  "uloggd.dont_remember=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax",
];

test("Next's merge strips Max-Age=0, so a bare expiry arrives as an empty cookie", () => {
  // Why the helper exists. If this starts failing, Next keeps Max-Age=0
  // through its merge now, and the past Expires is only belt and braces.
  const sent = throughNextMerge([
    ...BETTER_AUTH_EXPIRIES,
    "uloggd-active=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
  ]);
  for (const line of sent) assert.equal(expires(line), false, line);
  assert.deepEqual(
    browserKeeps(SIGNED_IN, sent),
    [...SIGNED_IN, "uloggd.dont_remember", "uloggd.session_data"].sort(),
  );
});

test("an expiry made lasting comes through the merge and leaves nothing behind", () => {
  const sent = throughNextMerge([
    ...lastingSetCookies(BETTER_AUTH_EXPIRIES),
    expiredCookie("uloggd-active"),
    expiredCookie("uloggd-onboarded"),
  ]);
  for (const line of sent) assert.equal(expires(line), true, line);
  assert.deepEqual(browserKeeps(SIGNED_IN, sent), []);
});

test("only an expiry changes, and one that already has a date is left alone", () => {
  const set =
    "uloggd.session_token_multi-abc=signed.value; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax";
  assert.equal(lastingSetCookie(set), set);
  const dated =
    "uloggd-active=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0";
  assert.equal(lastingSetCookie(dated), dated);
  assert.match(
    lastingSetCookie("a=; max-age=0; Path=/"),
    /; Expires=Thu, 01 Jan 1970 00:00:00 GMT$/,
  );
  // A cookie that is being set keeps its lifetime through the merge too.
  const [kept] = throughNextMerge([set]);
  assert.match(kept, /Max-Age=2592000/);
  assert.equal(expires(kept), false);
  assert.equal(
    expiredCookie("uloggd-onboarded"),
    "uloggd-onboarded=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; HttpOnly; SameSite=Lax",
  );
});

test("no route writes an expiry by hand without the past date", async () => {
  async function files(directory: string): Promise<string[]> {
    const entries = await readdir(directory, { withFileTypes: true });
    const nested = await Promise.all(
      entries.map((entry) => {
        const file = path.join(directory, entry.name);
        return entry.isDirectory()
          ? files(file)
          : /\.tsx?$/.test(entry.name)
            ? [file]
            : [];
      }),
    );
    return nested.flat();
  }
  const offenders: string[] = [];
  for (const file of [
    ...(await files("src/app")),
    ...(await files("src/server")),
  ]) {
    if (file.endsWith(path.join("auth", "route-cookies.ts"))) continue;
    const source = await readFile(file, "utf8");
    if (/Max-Age=0/.test(source)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
  // Every place that sends Better Auth's own lines on.
  const service = await readFile("src/server/auth/device-accounts.ts", "utf8");
  assert.match(
    service,
    /const cookiesOf = [^;]*lastingSetCookies\(headers\?\.getSetCookie\(\) \?\? \[\]\)/,
  );
  const signout = await readFile(
    "src/app/[lang]/(platform)/auth/signout/route.ts",
    "utf8",
  );
  assert.match(
    signout,
    /cookies = lastingSetCookies\(signedOut\.headers\.getSetCookie\(\)\)/,
  );
});
