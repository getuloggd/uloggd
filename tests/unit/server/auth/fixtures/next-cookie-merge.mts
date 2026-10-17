import { RequestCookies } from "next/dist/server/web/spec-extension/cookies.js";
import {
  MutableRequestCookiesAdapter,
  appendMutableCookies,
} from "next/dist/server/web/spec-extension/adapters/request-cookies.js";

/**
 * What Next does to a route handler's Set-Cookie lines when the handler
 * called Better Auth, and what a browser then keeps. For the tests of
 * `src/server/auth/route-cookies.ts` and the routes that use it.
 *
 * Better Auth's `nextCookies` plugin writes every cookie of a call into
 * Next's cookie store as well, and Next merges that store into the answer
 * with `appendMutableCookies`, which reads the answer's own lines back and
 * writes them again. Next's real functions, not a copy of them.
 */

type Attributes = Record<string, string | true>;

function parse(line: string) {
  const [pair, ...rest] = line.split(";");
  const equals = pair.indexOf("=");
  const attributes: Attributes = {};
  for (const part of rest) {
    const at = part.indexOf("=");
    const key = (at < 0 ? part : part.slice(0, at)).trim().toLowerCase();
    attributes[key] = at < 0 ? true : part.slice(at + 1).trim();
  }
  return {
    name: pair.slice(0, equals).trim(),
    value: pair.slice(equals + 1).trim(),
    attributes,
  };
}

/**
 * The lines as the browser receives them from a route handler that sent
 * them, after a Better Auth call that wrote the same cookies into Next's
 * store (as `nextCookies` does).
 */
export function throughNextMerge(lines: string[]) {
  const store = MutableRequestCookiesAdapter.wrap(
    new RequestCookies(new Headers()),
  );
  for (const line of lines) {
    const { name, value, attributes } = parse(line);
    const maxAge = attributes["max-age"];
    store.set(name, value, {
      path: typeof attributes.path === "string" ? attributes.path : "/",
      httpOnly: attributes.httponly === true,
      sameSite: "lax",
      ...(typeof maxAge === "string" ? { maxAge: Number(maxAge) } : {}),
    });
  }
  const headers = new Headers();
  for (const line of lines) headers.append("set-cookie", line);
  appendMutableCookies(headers, store);
  return headers.getSetCookie();
}

/** Whether a browser receiving this line removes the cookie it names. */
export function expires(line: string) {
  const { attributes } = parse(line);
  const maxAge = attributes["max-age"];
  if (typeof maxAge === "string") return Number(maxAge) <= 0;
  const until = attributes.expires;
  return typeof until === "string" && Date.parse(until) <= Date.now();
}

/** The cookies a browser that held `held` keeps after receiving `lines`. */
export function browserKeeps(held: string[], lines: string[]) {
  const jar = new Set(held);
  for (const line of lines) {
    const { name } = parse(line);
    // An empty value is still a cookie: only a lifetime that has run out
    // removes one.
    if (expires(line)) jar.delete(name);
    else jar.add(name);
  }
  return [...jar].sort();
}
