/**
 * The static rules every Arcade URL a developer registers must pass
 * (docs/architecture/arcade.md 3.1): the release entry URL, the data events
 * URL, and the origins declared as third parties.
 *
 * Pure: no dependencies, no I/O, no environment. It runs in the routes, again
 * at every launch (so a rule tightened later reaches apps already live), in
 * the server-side check and in the phase 2 CLI. The denylist lives in the
 * database and the definer functions check it; DNS and addresses are the
 * fetcher's (src/server/net/public-fetch.ts).
 *
 * Two reasons only. `url_invalid` is a URL that is malformed or not in the
 * one canonical shape accepted; `url_denied` is a well-formed URL that points
 * somewhere Arcade never frames: an address, a special-use name, uloggd or a
 * look-alike, an IDN.
 */

export type ArcadeUrlUse = "entry" | "data_events" | "third_party";

export type UrlVerdict =
  | { ok: true; href: string; origin: string; host: string; path: string }
  | { ok: false; reason: "url_invalid" | "url_denied" };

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

function refused(reason: "url_invalid" | "url_denied"): UrlVerdict {
  return { ok: false, reason };
}

function underSuffix(host: string, suffix: string) {
  return host === suffix || host.endsWith(`.${suffix}`);
}

// The hyphen and the characters that read as one (U+2010 to U+2015, the
// minus sign, the small and fullwidth hyphen-minus).
const DASHES = new Set(
  [
    0x2d, 0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015, 0x2212, 0xfe58,
    0xfe63, 0xff0d,
  ].map((code) => String.fromCharCode(code)),
);

// Characters that render as nothing: the soft hyphen, the zero-width space,
// joiners, the word joiner and the byte order mark. NFKC keeps them.
const INVISIBLE = new Set(
  [0xad, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff].map((code) =>
    String.fromCharCode(code),
  ),
);

/**
 * The host as a reader might see it, to catch names dressed up as uloggd:
 * NFKC and case folding, hyphens (and the dash look-alikes) and invisible
 * characters removed, then the usual letter swaps. `u1oggd`, `ul0ggd`,
 * `ulo-ggd` and `uIoqqd` all become `uloggd`. Page text goes through it too.
 */
export function uloggdSkeleton(host: string): string {
  const folded = host.normalize("NFKC").toLowerCase();
  let skeleton = "";
  for (const character of folded) {
    if (DASHES.has(character) || INVISIBLE.has(character)) continue;
    if (character === "0") skeleton += "o";
    else if (character === "1" || character === "i" || character === "|")
      skeleton += "l";
    else if (character === "9" || character === "q") skeleton += "g";
    else skeleton += character;
  }
  return skeleton;
}

function isUloggdHost(host: string) {
  return (
    ULOGGD_SUFFIXES.some((suffix) => underSuffix(host, suffix)) ||
    uloggdSkeleton(host).includes("uloggd")
  );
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
    if (url.hostname.split(".").some((label) => label.startsWith("xn--")))
      return refused("url_denied");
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
