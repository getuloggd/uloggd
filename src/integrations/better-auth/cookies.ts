export const AUTH_COOKIE_PREFIX = "uloggd";
export const STATE_COOKIE_OPTIONS = {
  secure: process.env.NODE_ENV === "production",
  httpOnly: true,
  sameSite: "lax",
  path: "/",
} as const;

/** Cookie presence is only a fast anonymous check; authorization always validates the database session. */
export function hasAuthSessionCookie(cookie: string | null) {
  return /(?:^|;\s*)(?:__Secure-)?uloggd\.session_token=([^;\s]+)/.test(
    cookie ?? "",
  );
}

/** Permits displaying the challenge form, never authorizes a protected request. */
export function hasMfaChallengeCookie(cookie: string | null) {
  return /(?:^|;\s*)(?:__Secure-)?uloggd\.two_factor=([^;\s]+)/.test(
    cookie ?? "",
  );
}

/**
 * The most accounts one browser holds at once ("Mudar de conta"). Better
 * Auth's multi-session plugin enforces it when a session is created, and
 * `device-accounts.ts` refuses a sign-in past it rather than let the plugin
 * leave the new account out of the list without a word.
 */
export const MAX_DEVICE_ACCOUNTS = 4;

/**
 * The code a sign-in answers with when the browser already holds
 * MAX_DEVICE_ACCOUNTS other accounts. A sign-in that ends in a redirect (a
 * provider's callback) goes to the login page with `?error=` set to the same
 * word in lower case instead.
 */
export const DEVICE_ACCOUNTS_FULL = "DEVICE_ACCOUNTS_FULL";

/**
 * One of the browser's device account cookies: the multi-session plugin
 * names each `<session cookie>_multi-<that session's token in lower case>`
 * and recognises one by the infix alone, so this does too. Its value is the
 * signed token, which never leaves the server.
 */
export function isDeviceAccountCookie(name: string) {
  return name.includes("_multi-");
}

/**
 * How many device account cookies a request carries, live or not, counted
 * the way the plugin counts them. Cheap, for the proxy's "may this browser
 * add another account" question; reading the list
 * (`src/server/auth/device-accounts.ts`) expires the dead ones.
 */
export function deviceAccountCookieCount(cookie: string | null) {
  let count = 0;
  for (const pair of (cookie ?? "").split(";")) {
    const equals = pair.indexOf("=");
    if (equals > 0 && isDeviceAccountCookie(pair.slice(0, equals).trim()))
      count += 1;
  }
  return count;
}
