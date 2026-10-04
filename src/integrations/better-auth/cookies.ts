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
