/**
 * The static rules every Arcade URL a developer registers must pass
 * (docs/architecture/arcade.md 3.1): the release entry URL, the data events
 * URL, and the origins declared as third parties; and, under rules of its
 * own (`parseOverrideUrl`, arcade.md 7), the owner's development URL.
 *
 * Pure: no I/O, no environment, and no dependency but the IDN rules
 * (src/shared/security/idn.ts), pure as well. It runs in the routes, again
 * at every launch (so a rule tightened later reaches apps already live), in
 * the server-side check and in the phase 2 CLI. The denylist lives in the
 * database and the definer functions check it, as does the `allow_idn`
 * switch; DNS and addresses are the fetcher's (src/server/net/public-fetch.ts).
 *
 * Two reasons only. `url_invalid` is a URL that is malformed or not in the
 * one canonical shape accepted; `url_denied` is a well-formed URL that points
 * somewhere Arcade never frames: an address, a special-use name, uloggd or a
 * look-alike, an international name that fails the IDN rules. That last one
 * says why in `detail`, so the reader learns what to change: `idn_invalid`
 * (emoji, symbols, invisible or rewritten characters), `idn_script` (a
 * script, or a mix of scripts or of digits, the rules do not take) or
 * `idn_confusable` (a name that passes for Latin or for uloggd). Each is an
 * `ArcadeUrlDeniedDetail` (contracts.ts) with words of its own.
 */

import {
  decodePunycode,
  foldConfusables,
  idnLabelVerdict,
  type IdnRefusal,
} from "@/shared/security/idn";

export type ArcadeUrlUse = "entry" | "data_events" | "third_party";

/** Why an international name was denied, for the words the reader gets. */
export type UrlDenialDetail = IdnRefusal;

type UrlRefusal = {
  ok: false;
  reason: "url_invalid" | "url_denied";
  detail?: UrlDenialDetail;
};

export type UrlVerdict =
  | { ok: true; href: string; origin: string; host: string; path: string }
  | UrlRefusal;

/**
 * `parseOverrideUrl`'s answer: `loopback` says whether it is the owner's own
 * machine.
 */
export type OverrideUrlVerdict =
  | {
      ok: true;
      href: string;
      origin: string;
      host: string;
      path: string;
      loopback: boolean;
    }
  | UrlRefusal;

const MAX_URL = 512;
const MAX_HOST = 253;
const MAX_PATH = 256;

// `scheme://authority[/path][?query][#fragment]`, read from the text the
// developer typed so it can be compared with what the parser made of it.
const RAW_SHAPE = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)(\/[^?#]*)?$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4_TEXT = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** Names that never resolve to a public site, or only on someone's LAN. */
const SPECIAL_SUFFIXES = [
  "localhost",
  "local",
  "internal",
  "lan",
  "localdomain",
  "arpa", // home.arpa, and the reverse-lookup zones under it
  "test",
  "example",
  "invalid",
  "onion",
];

/**
 * uloggd's own hosts and the hosts it shares with other tenants: the site,
 * its media store and the replicas' platform addresses. A game on any of them
 * would be same-site with uloggd, which is what the whole model forbids.
 */
const ULOGGD_SUFFIXES = ["uloggd.com", "blob.squarecloud.dev", "squareweb.app"];

function refused(reason: "url_invalid" | "url_denied"): UrlRefusal {
  return { ok: false, reason };
}

function underSuffix(host: string, suffix: string) {
  return host === suffix || host.endsWith(`.${suffix}`);
}

// The hyphen and the characters that read as one (U+2010 to U+2015, the
// minus sign, the small and fullwidth hyphen-minus).
const DASHES = [
  0x2d, 0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015, 0x2212, 0xfe58, 0xfe63,
  0xff0d,
];

// Characters that render as nothing: the soft hyphen, the zero-width space,
// joiners, the word joiner and the byte order mark. NFKD keeps them.
const INVISIBLE = [0xad, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff];

/** The dashes and the invisible characters, which the skeleton drops. */
const UNSEEN = new RegExp(
  `[${[...DASHES, ...INVISIBLE].map((code) => `\\u{${code.toString(16)}}`).join("")}]`,
  "gu",
);

const SWAPS: Readonly<Record<string, string>> = {
  "0": "o",
  "1": "l",
  i: "l",
  "|": "l",
  "9": "g",
  q: "g",
};

/**
 * The host as a reader might see it, to catch names dressed up as uloggd:
 * folded as the database folds names (`foldConfusables`: compatibility
 * forms, diacritics, the Cyrillic, Greek and Armenian look-alikes, case),
 * hyphens (and the dash look-alikes) and invisible characters removed, then
 * the usual letter swaps. `u1oggd`, `ul0ggd`, `ulo-ggd`, `uIoqqd` and
 * `ulоggd` with a Cyrillic o all become `uloggd`. Page text goes through it
 * too, so every step is a native pass. ASCII reads exactly as it did before
 * the fold.
 */
export function uloggdSkeleton(host: string): string {
  return foldConfusables(host)
    .replace(UNSEEN, "")
    .replace(/[01i|9q]/g, (character) => SWAPS[character]);
}

/** The host with each `xn--` label read as the Unicode it stands for. */
function decodedHost(host: string) {
  return host
    .split(".")
    .map((label) =>
      label.startsWith("xn--") ? (decodePunycode(label) ?? label) : label,
    )
    .join(".");
}

function isUloggdHost(host: string) {
  return (
    ULOGGD_SUFFIXES.some((suffix) => underSuffix(host, suffix)) ||
    uloggdSkeleton(host).includes("uloggd") ||
    uloggdSkeleton(decodedHost(host)).includes("uloggd")
  );
}

/**
 * The IDN rules for every `xn--` label of a host, or null when it has none
 * or they all pass. The first label that fails says why.
 */
function idnRefusal(host: string): UrlRefusal | null {
  const labels = host.split(".");
  for (const [index, label] of labels.entries()) {
    if (!label.startsWith("xn--")) continue;
    const verdict = idnLabelVerdict(label, {
      topLevel: index === labels.length - 1,
    });
    if (!verdict.ok)
      return { ok: false, reason: "url_denied", detail: verdict.reason };
  }
  return null;
}

function isIpLiteral(hostname: string) {
  return hostname.startsWith("[") || IPV4_TEXT.test(hostname);
}

function validHostGrammar(host: string) {
  if (host.length > MAX_HOST || host.endsWith(".")) return false;
  const labels = host.split(".");
  return labels.length >= 2 && labels.every((label) => LABEL.test(label));
}

function validPath(path: string) {
  const lower = path.toLowerCase();
  return (
    path.length <= MAX_PATH &&
    !path.includes("..") &&
    !path.includes("//") &&
    !lower.includes("%2e") &&
    !lower.includes("%2f") &&
    !lower.includes("%5c")
  );
}

/**
 * Checks one URL for one use and returns its canonical form.
 *
 * `options.e2eOrigins` exempts exactly those origins from the scheme, host,
 * address and port rules, so the end-to-end fixture can run on loopback over
 * http. Callers pass it only under `ULOGGD_E2E=1` (see `arcadeE2eOrigins`),
 * which production refuses.
 */
export function parseArcadeUrl(
  input: string,
  use: ArcadeUrlUse,
  options: { e2eOrigins?: readonly string[] } = {},
): UrlVerdict {
  if (typeof input !== "string" || input.length === 0)
    return refused("url_invalid");
  if (input.length > MAX_URL) return refused("url_invalid");
  // Printable ASCII only: no whitespace, no control characters, nothing the
  // parser would percent-encode or map through IDNA behind the reader's back.
  if (/[^\x21-\x7e]/.test(input) || input.includes("\\"))
    return refused("url_invalid");
  if (input.toLowerCase().includes("%00")) return refused("url_invalid");
  // uloggd owns the query (the launch parameters), and a fragment has no
  // place in a URL the host builds on.
  if (input.includes("?") || input.includes("#")) return refused("url_invalid");

  const raw = RAW_SHAPE.exec(input);
  if (!raw) return refused("url_invalid");
  const [, rawScheme, rawAuthority, rawPath = ""] = raw;
  if (rawAuthority.includes("@")) return refused("url_invalid");

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return refused("url_invalid");
  }
  if (url.username || url.password) return refused("url_invalid");

  const exempt = (options.e2eOrigins ?? []).includes(url.origin);
  // A bracketed address carries colons of its own; only one after the
  // bracket is a port.
  const portAt = rawAuthority.endsWith("]")
    ? -1
    : rawAuthority.lastIndexOf(":");
  const rawHostname =
    portAt >= 0 ? rawAuthority.slice(0, portAt) : rawAuthority;
  const rawPort = portAt >= 0 ? rawAuthority.slice(portAt + 1) : "";

  if (!exempt) {
    if (rawScheme !== "https" || url.protocol !== "https:")
      return refused("url_invalid");
    // Any spelling of an address: dotted, bracketed, and the numeric forms
    // (`0x7f.1`, `2130706433`) the parser canonicalises to dotted first.
    if (isIpLiteral(url.hostname)) return refused("url_denied");
    if (!validHostGrammar(url.hostname)) return refused("url_invalid");
    // An international name only under the IDN rules. Whether IDN is open
    // at all is the `allow_idn` switch, which the database holds.
    const idn = idnRefusal(url.hostname);
    if (idn) return idn;
    if (SPECIAL_SUFFIXES.some((suffix) => underSuffix(url.hostname, suffix)))
      return refused("url_denied");
    if (isUloggdHost(url.hostname)) return refused("url_denied");
    if (url.port !== "" || (portAt >= 0 && rawPort !== "443"))
      return refused("url_invalid");
  } else if (rawScheme !== url.protocol.slice(0, -1) || rawPort !== url.port) {
    return refused("url_invalid");
  }

  // Parse stability: what the parser made of the host and the path must be
  // what was typed. Percent-decoding (`uloggd.com%2Eevil.com`), case, IDNA
  // mapping and dot segments all change one of them, and are refused rather
  // than silently repaired into a different URL than the one reviewed.
  if (url.hostname !== rawHostname) return refused("url_invalid");
  if (url.pathname !== (rawPath || "/")) return refused("url_invalid");
  if (!validPath(url.pathname)) return refused("url_invalid");

  if (use === "third_party") {
    // A declared third party is an origin, nothing more.
    if (url.pathname !== "/") return refused("url_invalid");
    return {
      ok: true,
      href: url.origin,
      origin: url.origin,
      host: url.host,
      path: "/",
    };
  }
  return {
    ok: true,
    href: url.href,
    origin: url.origin,
    host: url.host,
    path: url.pathname,
  };
}

const PORT_TEXT = /^[1-9][0-9]{0,4}$/;
const DEFAULT_PORT: Record<string, string> = { http: "80", https: "443" };

/**
 * The site's hostnames as a caller may hold them (a Host header, a URL's
 * host, a list of both): lowercase, no port, no trailing dot, blanks dropped.
 */
function siteHostnames(siteHost: unknown) {
  const names: string[] = [];
  for (const entry of typeof siteHost === "string"
    ? [siteHost]
    : Array.isArray(siteHost)
      ? siteHost
      : []) {
    if (typeof entry !== "string") continue;
    const host = entry.trim().toLowerCase();
    const name = host.startsWith("[")
      ? host.replace(/^(\[[^\]]*\]).*$/, "$1")
      : host.replace(/:[0-9]*$/, "").replace(/\.$/, "");
    if (name) names.push(name);
  }
  return names;
}

/**
 * Checks the owner's development URL (arcade.md 7) and returns its canonical
 * form. The same shape rules as a release entry (no credentials, query,
 * fragment, backslash or `%00`, a stable parse, a clean path), with the host
 * rules the development URL needs instead:
 *
 * - loopback, on `http` or `https` and any port: `localhost`, a name under
 *   `.localhost`, or `127.0.0.1` written exactly so;
 * - or `https` on a public LDH host, on any port.
 *
 * Refused on purpose (`url_denied`): `[::1]` and any other address, `http` on
 * a public host, uloggd, its look-alikes and the Square hosts, and the
 * hostname the site itself is served on. That last one only the caller
 * knows, so it passes `siteHost`: cookies are not isolated by port, and a
 * game on `localhost:5173` under a site on `localhost:3100` would be
 * same-site with it. A route passes every hostname the request may have
 * come in on (`requestSiteHosts` in the CSP builder), because Next's own
 * `nextUrl.hostname` is not the browser's. Without a `siteHost` nothing
 * passes.
 *
 * Pure and total: any input, a string or not, gets a verdict and nothing
 * throws. `ARCADE_E2E_ORIGINS` plays no part; loopback is allowed here for
 * everyone, which is the point of the feature.
 */
export function parseOverrideUrl(
  input: unknown,
  options: { siteHost: string | readonly string[] },
): OverrideUrlVerdict {
  if (typeof input !== "string" || input.length === 0)
    return refused("url_invalid");
  if (input.length > MAX_URL) return refused("url_invalid");
  if (/[^\x21-\x7e]/.test(input) || input.includes("\\"))
    return refused("url_invalid");
  if (input.toLowerCase().includes("%00")) return refused("url_invalid");
  if (input.includes("?") || input.includes("#")) return refused("url_invalid");

  const raw = RAW_SHAPE.exec(input);
  if (!raw) return refused("url_invalid");
  const [, rawScheme, rawAuthority, rawPath = ""] = raw;
  if (rawAuthority.includes("@")) return refused("url_invalid");

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return refused("url_invalid");
  }
  if (url.username || url.password) return refused("url_invalid");
  if (
    (rawScheme !== "http" && rawScheme !== "https") ||
    url.protocol !== `${rawScheme}:`
  )
    return refused("url_invalid");
  // IPv6 in any spelling, `[::1]` included.
  if (rawAuthority.startsWith("[") || url.hostname.startsWith("["))
    return refused("url_denied");

  const portAt = rawAuthority.lastIndexOf(":");
  const rawHostname =
    portAt >= 0 ? rawAuthority.slice(0, portAt) : rawAuthority;
  const rawPort = portAt >= 0 ? rawAuthority.slice(portAt + 1) : null;
  const host = url.hostname;

  // One address, written one way. `127.1`, `0x7f.1` and `2130706433` are
  // 127.0.0.1 to the parser too, but not the text the owner will see again.
  if (isIpLiteral(host) && (host !== "127.0.0.1" || rawHostname !== host))
    return refused("url_denied");
  if (host !== rawHostname) return refused("url_invalid");

  const loopback =
    host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost");
  if (host !== "127.0.0.1") {
    // `localhost` is the one single-label name allowed.
    if (host !== "localhost" && !validHostGrammar(host))
      return refused("url_invalid");
    // No international name here, whatever `allow_idn` says: the
    // development URL is never reviewed, so it gets the narrowest grammar
    // (and `set_arcade_dev_override` refuses `xn--` too).
    if (host.split(".").some((label) => label.startsWith("xn--")))
      return refused("url_invalid");
    if (
      !loopback &&
      SPECIAL_SUFFIXES.some((suffix) => underSuffix(host, suffix))
    )
      return refused("url_invalid");
  }
  if (isUloggdHost(host)) return refused("url_denied");
  // Cleartext only to the owner's own machine.
  if (!loopback && rawScheme !== "https") return refused("url_denied");
  const sites = siteHostnames(options?.siteHost);
  if (sites.length === 0 || sites.includes(host)) return refused("url_denied");

  // Any port, written as the parser writes it; a default port written out
  // is the same origin without it.
  if (
    rawPort !== null &&
    (!PORT_TEXT.test(rawPort) ||
      (rawPort !== url.port &&
        !(url.port === "" && rawPort === DEFAULT_PORT[rawScheme])))
  )
    return refused("url_invalid");
  if (url.pathname !== (rawPath || "/")) return refused("url_invalid");
  if (!validPath(url.pathname)) return refused("url_invalid");

  return {
    ok: true,
    href: url.href,
    origin: url.origin,
    host: url.host,
    path: url.pathname,
    loopback,
  };
}

function isLoopbackHost(hostname: string) {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]"
  );
}

/**
 * The end-to-end fixture origins, read from an environment the caller hands
 * in: `ARCADE_E2E_ORIGINS` (comma or space separated), honoured only when
 * `ULOGGD_E2E=1`, and only for exact loopback origins. Anything else gives no
 * exemption at all, so a stray variable in production changes nothing.
 */
export function arcadeE2eOrigins(
  env: Readonly<Record<string, string | undefined>>,
): string[] {
  if (env.ULOGGD_E2E !== "1") return [];
  const origins: string[] = [];
  for (const entry of (env.ARCADE_E2E_ORIGINS ?? "").split(/[\s,]+/)) {
    if (!entry) continue;
    try {
      const url = new URL(entry);
      if (
        url.origin === entry &&
        (url.protocol === "http:" || url.protocol === "https:") &&
        isLoopbackHost(url.hostname)
      )
        origins.push(entry);
    } catch {
      // Not an origin: ignored, never widened into one.
    }
  }
  return origins;
}
