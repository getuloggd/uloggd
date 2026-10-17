/**
 * Set-Cookie lines a route handler sends on from a Better Auth call, or
 * writes itself beside them, made to reach the browser as written.
 *
 * Better Auth expires a cookie with `Max-Age=0` and nothing else. During a
 * call from a route handler its `nextCookies` plugin also writes every
 * cookie of that call into Next's cookie store, and Next then merges the
 * store into the route's answer (`appendMutableCookies`). The merge reads
 * each Set-Cookie line of the answer back through Next's own parser, which
 * drops every attribute whose value is falsy, and writes it again: an expiry
 * left as `name=; Path=/; HttpOnly`, with no lifetime at all, which a browser
 * keeps as an empty cookie until it closes. "Sair" left a signed-out browser
 * holding an empty session cookie, an empty device cookie and the proxy's
 * two, and a dead device cookie could never be expired, so it went on
 * counting towards the browser's four accounts.
 *
 * A date in the past is a Date to that parser, never falsy, so it comes
 * through the merge, and a browser expires the cookie on it as it would on
 * `Max-Age=0`.
 */
const PAST = "Thu, 01 Jan 1970 00:00:00 GMT";

/** The line as given, with a past `Expires` added when it expires a cookie. */
export function lastingSetCookie(line: string) {
  const attributes = line.split(";").slice(1);
  const expires = attributes.some((part) => /^\s*expires\s*=/i.test(part));
  const expiry = attributes.some((part) =>
    /^\s*max-age\s*=\s*(?:0|-\d+)\s*$/i.test(part),
  );
  return expiry && !expires ? `${line}; Expires=${PAST}` : line;
}

/** Every line a Better Auth call answered with, ready to send on. */
export function lastingSetCookies(lines: string[]) {
  return lines.map(lastingSetCookie);
}

/**
 * Expires one of the site's own cookies set for the whole site (the proxy's
 * `uloggd-active` and `uloggd-onboarded`).
 */
export function expiredCookie(name: string) {
  return `${name}=; Path=/; Expires=${PAST}; Max-Age=0; HttpOnly; SameSite=Lax`;
}
