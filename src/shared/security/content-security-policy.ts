/**
 * The site's security headers, built in one place.
 *
 * Its readers: `next.config.ts` (the static policy every locale page gets),
 * `src/proxy.ts` (the Arcade player documents, whose policy is built per
 * request), the Arcade bridge and launch policy (which hold a development
 * URL's frame to the same origin grammar), and the tests. Before Arcade the
 * policy was one string in the config; a second copy in the proxy could
 * drift from it, and a player document that kept the site's `frame-src`
 * would let a game frame go anywhere the site's own embeds may.
 *
 * Dependency free on purpose but for its neighbour `./idn` (the IDN rules,
 * pure as well). `next.config.ts` loads this file through Next's config
 * transpiler, which resolves relative imports only (no `@/` alias), and
 * `src/shared` must not reach into features, server code or providers.
 *
 * The design and its reasons: docs/architecture/arcade.md 4.2.
 */

import { idnLabelVerdict } from "./idn";

/** The site's locales, repeated here because the dictionaries are server-only. */
const LOCALES = ["pt-BR", "en", "es"] as const;
const LOCALE = LOCALES.join("|");

/**
 * The origins the site frames today: the Spawnd player, YouTube's
 * privacy-enhanced embeds (trailers, markdown, the media viewer) and the
 * Turnstile widget. Re-check with a grep of `src` for `<iframe` and for
 * widgets that create frames whenever this list or the embeds change; a frame
 * whose origin is missing here stays blank.
 */
export const SITE_FRAME_SOURCES: readonly string[] = Object.freeze([
  "https://www.spawnd.gg",
  "https://www.youtube-nocookie.com",
  "https://challenges.cloudflare.com",
]);

const DEFAULT_MEDIA_BASE = "https://media.uloggd.com";

/** The origin user media is served from, as both callers compute it. */
export function mediaOriginOf(base: string | undefined): string {
  return new URL(base || DEFAULT_MEDIA_BASE).origin;
}

/**
 * KLIPY's API, which the comment GIF picker calls from the reader's browser
 * with the public key: KLIPY's rules have the requests come from the
 * browser, never through our servers. Its media (`static`, `static1` and
 * `static2.klipy.com`, a webp, an mp4 and a jpg poster) is drawn with plain
 * `<img>` and `<video>`, which no directive here constrains, so only the API
 * is named. An `img-src` or `media-src` added later would need those three
 * hosts, and `data:` if the picker draws KLIPY's blur previews. The player
 * documents carry it too, though they draw no picker: they keep every
 * directive of the site's but the two frame ones (arcade.md 4.2), and their
 * `connect-src` binds only uloggd's own code, never the game's frame.
 */
const KLIPY_API = "https://api.klipy.com";

/**
 * Every directive the site sends, with the two that differ per document left
 * to the caller. No `default-src` or `script-src`: Next's inline hydration
 * scripts carry no nonce, and the policy has never constrained scripts. No
 * `img-src` or `media-src` either.
 */
function policy(mediaOrigin: string, frameAncestors: string, frames: string) {
  return [
    "base-uri 'self'",
    "object-src 'none'",
    `frame-ancestors ${frameAncestors}`,
    `connect-src 'self' blob: https://challenges.cloudflare.com https://cdn.jsdelivr.net ${mediaOrigin} https://blob.squarecloud.dev https://images.igdb.com https://cloudflareinsights.com ${KLIPY_API}`,
    `frame-src ${frames}`,
  ].join("; ");
}

/** The policy of every locale page except the player documents. */
export function siteContentSecurityPolicy(mediaOrigin: string): string {
  return policy(mediaOrigin, "'self'", SITE_FRAME_SOURCES.join(" "));
}

/**
 * Chrome's Local Network Access features, denied by name. Every document
 * sends these: the site through `next.config.ts`, the player documents in
 * their ceiling. Defence in depth, whose effect depends on Chrome's version:
 * in a Chromium 149 probe, a document under this denial still fetched
 * loopback once the site held the permission. What keeps the owner's machine
 * away from the site's other pages is CSP: in production `connect-src` names
 * no loopback origin on any page, and `frame-src` names one only on the
 * development URL's document, exactly the pinned origin and port. In Chromium
 * `local-network-access` is an alias of the other two names, and when a
 * policy lists a feature twice the first entry wins.
 */
const LOCAL_NETWORK_DENIALS = [
  "local-network-access=()",
  "local-network=()",
  "loopback-network=()",
];

/** The Permissions-Policy of every locale page except the player documents. */
export function sitePermissionsPolicy(): string {
  return LOCAL_NETWORK_DENIALS.join(", ");
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * A host that is uloggd or shares a site with it: anything naming uloggd, and
 * the Square Cloud hosts the replicas and the media store answer on. A frame
 * there with `allow-same-origin` would be same-site with the host.
 */
function sharesUloggdSite(host: string) {
  return (
    host.includes("uloggd") ||
    host === "squareweb.app" ||
    host.endsWith(".squareweb.app") ||
    host === "blob.squarecloud.dev" ||
    host.endsWith(".blob.squarecloud.dev")
  );
}

/**
 * Lowercase LDH labels, two or more, not an address, and not uloggd's. An
 * `xn--` label must pass the IDN rules the URL rules apply (it decodes, its
 * scripts are allowed, it passes neither for Latin nor for uloggd), so a
 * name read as uloggd only once decoded is refused here too.
 */
function publicHost(host: string) {
  if (host.length > 253) return false;
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label)))
    return false;
  // No top-level domain is numeric, so an all-digit last label is an IPv4
  // literal, which the URL rules refuse in every form.
  if (/^[0-9]+$/.test(labels[labels.length - 1])) return false;
  for (const [index, label] of labels.entries())
    if (
      label.startsWith("xn--") &&
      !idnLabelVerdict(label, { topLevel: index === labels.length - 1 }).ok
    )
      return false;
  return !sharesUloggdSite(host);
}
/**
 * The only non-https sources a player document may frame: an exact origin
 * from the E2E list, on a subdomain of `localhost` with a port. Never
 * `localhost` itself, which in a test run is the site, so the rule "never
 * 'self'" holds in tests too.
 */
const E2E_ORIGIN =
  /^http:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+localhost:[1-9][0-9]{0,4}$/;

/**
 * Whether an origin may be the one `frame-src` source of a player document.
 *
 * The origin comes from the database, where a CHECK and the URL rules already
 * hold it to this grammar; this is the last check before it becomes a CSP
 * source, so it repeats the grammar rather than trust it. Anything a WHATWG
 * host can carry that would change a CSP source (`*`, `;`, `,`, quotes,
 * whitespace, a path, a port, uppercase, a trailing dot) fails here, and so
 * does any host that is or imitates uloggd: `frame-src` must never admit a
 * uloggd document, where `allow-same-origin` would hand the game the site.
 * An `xn--` label is held to the IDN rules (`idnLabelVerdict`), so one that
 * does not decode, mixes scripts or reads as uloggd once decoded fails too.
 */
export function pinnableFrameOrigin(
  origin: string | null | undefined,
  e2eOrigins: readonly string[] = [],
): string | null {
  if (typeof origin !== "string") return null;
  if (e2eOrigins.includes(origin))
    return E2E_ORIGIN.test(origin) ? origin : null;
  const host = /^https:\/\/([a-z0-9.-]+)$/.exec(origin)?.[1];
  return host && publicHost(host) ? origin : null;
}

/**
 * The development URL's origin grammar (arcade.md 7): `http` or `https` on
 * `localhost`, a name under `.localhost` or `127.0.0.1`, or `https` on a
 * public host, each on any port. Uppercase, a default port written out, a
 * leading zero, a path or anything else a serialised origin never carries
 * fails, so what passes is already canonical. `[::1]` and every other address
 * are refused: the owner's tools listen on `localhost` too, and one loopback
 * spelling is enough to reason about.
 */
const OVERRIDE_ORIGIN = /^(https?):\/\/([a-z0-9.-]+)(?::([0-9]+))?$/;

function loopbackHost(host: string) {
  if (host === "localhost" || host === "127.0.0.1") return true;
  return (
    host.endsWith(".localhost") &&
    host.length <= 253 &&
    host.split(".").every((label) => LABEL.test(label))
  );
}

function overrideOriginHost(origin: string | null | undefined) {
  if (typeof origin !== "string") return null;
  const match = OVERRIDE_ORIGIN.exec(origin);
  if (!match) return null;
  const [, scheme, host, port] = match;
  if (
    port !== undefined &&
    (!/^[1-9][0-9]{0,4}$/.test(port) ||
      Number(port) > 65535 ||
      port === (scheme === "https" ? "443" : "80"))
  )
    return null;
  if (sharesUloggdSite(host)) return null;
  // The development URL takes no international name at all, on loopback or
  // not (`parseOverrideUrl`, `set_arcade_dev_override`).
  if (host.split(".").some((label) => label.startsWith("xn--"))) return null;
  if (loopbackHost(host)) return { host, loopback: true };
  return scheme === "https" && publicHost(host)
    ? { host, loopback: false }
    : null;
}

/** One hostname or several: every name the site may be addressed by. */
export type SiteHost = string | readonly string[];

/**
 * The site's hostnames as a Host header, a URL or the proxy carries them:
 * lowercase, without a port or a trailing dot, blanks dropped.
 */
function siteHostnames(siteHost: SiteHost | null | undefined) {
  const names: string[] = [];
  for (const entry of typeof siteHost === "string"
    ? [siteHost]
    : (siteHost ?? [])) {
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
 * Every hostname a request may have been addressed to, for the development
 * URL's same-site rule: the Host header the browser sent, any
 * `X-Forwarded-Host` a proxy in front added, and the hostname Next parsed.
 * That last one alone is not the browser's: Next writes `127.0.0.1` and
 * `[::1]` as `localhost`, and behind its router it is the listener's own
 * hostname. Refusing an origin on any of them is never looser than refusing
 * it on the right one.
 */
export function requestSiteHosts(
  headers: { get(name: string): string | null },
  parsedHostname: string,
): string[] {
  return [
    headers.get("host") ?? "",
    ...(headers.get("x-forwarded-host") ?? "").split(","),
    parsedHostname,
  ]
    .map((host) => host.trim())
    .filter(Boolean);
}

/**
 * Whether a development URL's origin may be the one `frame-src` source of the
 * override player document, and if so that origin.
 *
 * It repeats the grammar the database and `parseOverrideUrl` already hold the
 * origin to, for the same reason `pinnableFrameOrigin` does, and adds the one
 * rule only the request knows: the origin's hostname is never the site's.
 * Cookies are not isolated by port, so a game on `localhost:5173` framed by a
 * site on `localhost:3100` would be same-site with it and, with
 * `allow-same-origin`, read and send the site's cookies. `siteHost` may name
 * several hostnames (`requestSiteHosts`), and matching any of them refuses;
 * none at all pins nothing.
 */
export function pinnableOverrideOrigin(
  origin: string | null | undefined,
  siteHost: SiteHost | null | undefined,
): string | null {
  const parsed = overrideOriginHost(origin);
  const sites = siteHostnames(siteHost);
  if (!parsed || sites.length === 0 || sites.includes(parsed.host)) return null;
  return origin as string;
}

/**
 * Whether a development URL's origin is on loopback, the only case in which
 * its player document and frame may reach the owner's machine. It holds the
 * origin to the same grammar, so an origin it accepts is safe to quote in a
 * header.
 */
export function isLoopbackOverrideOrigin(
  origin: string | null | undefined,
): boolean {
  return overrideOriginHost(origin)?.loopback === true;
}

/**
 * A player document's policy: the site's directives, a `frame-src` of exactly
 * the pinned origin (or `'none'` when it is missing or fails the grammar), and
 * `frame-ancestors 'none'`. Never `'self'`.
 */
export function playerContentSecurityPolicy(
  mediaOrigin: string,
  frameOrigin: string | null,
  options: { e2eOrigins?: readonly string[] } = {},
): string {
  return policy(
    mediaOrigin,
    "'none'",
    pinnableFrameOrigin(frameOrigin, options.e2eOrigins) ?? "'none'",
  );
}

/**
 * The override player document's policy: the player policy with a
 * `frame-src` of exactly the development URL's origin, under its own grammar
 * (`pinnableOverrideOrigin`), or `'none'`. Never `'self'`.
 */
export function overrideContentSecurityPolicy(
  mediaOrigin: string,
  frameOrigin: string | null,
  siteHost: SiteHost,
): string {
  return policy(
    mediaOrigin,
    "'none'",
    pinnableOverrideOrigin(frameOrigin, siteHost) ?? "'none'",
  );
}

/**
 * The Permissions-Policy ceiling of a player document. Chromium enforces it
 * for the document and everything it frames; Firefox ignores the header.
 * `autoplay` and `gamepad` keep their default so the frame's `allow` can
 * delegate them, and fullscreen stays with the host, which owns the command.
 */
const PLAYER_PERMISSIONS = [
  "camera=()",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
  "serial=()",
  "hid=()",
  "bluetooth=()",
  "display-capture=()",
  "storage-access=()",
  "browsing-topics=()",
  "attribution-reporting=()",
  "join-ad-interest-group=()",
  "run-ad-auction=()",
  "shared-storage=()",
  "shared-storage-select-url=()",
  "private-aggregation=()",
  "private-state-token-issuance=()",
  "private-state-token-redemption=()",
  "publickey-credentials-get=()",
  "publickey-credentials-create=()",
  "identity-credentials-get=()",
  "otp-credentials=()",
  "window-management=()",
  "local-fonts=()",
  "idle-detection=()",
  "picture-in-picture=()",
  ...LOCAL_NETWORK_DENIALS,
  "deferred-fetch-minimal=()",
  "fullscreen=(self)",
];

export function playerPermissionsPolicy(): string {
  return PLAYER_PERMISSIONS.join(", ");
}

/**
 * What a development URL on loopback may be delegated; `local-network` (the
 * LAN) never.
 */
const LOOPBACK_FEATURES = new Set(["local-network-access", "loopback-network"]);

/**
 * The override player document's Permissions-Policy: the ceiling, except
 * that for a loopback origin `local-network-access` and `loopback-network`
 * name exactly that origin, as the frame's `allow` does. Not `self`: with
 * `self` and the alias listed first, Chromium applies the alias's allowlist
 * to `local-network` as well and grants the owner's LAN. Without it this
 * delegates nothing in Chromium, where a document cannot hand its frame a
 * feature its own origin does not hold (a Chromium 149 probe reports all
 * three off in the document and in the frame), so whether the frame reaches
 * the dev server rests on the permission Chrome's prompt gives the site. The
 * manual Chrome check in docs/operations/arcade.md decides whether the
 * development URL works. CSP's `frame-src`, exactly the pinned origin, is
 * what holds the frame to it. Any other origin, or none, gets the ceiling
 * unchanged.
 */
export function overridePermissionsPolicy(
  frameOrigin: string | null | undefined,
): string {
  if (!isLoopbackOverrideOrigin(frameOrigin)) return playerPermissionsPolicy();
  return PLAYER_PERMISSIONS.map((entry) => {
    const feature = entry.slice(0, entry.indexOf("="));
    return LOOPBACK_FEATURES.has(feature)
      ? `${feature}=("${frameOrigin}")`
      : entry;
  }).join(", ");
}

/**
 * The opener policy of the player, store, directory and sign-in documents: a
 * page that opened one of them keeps no handle to send it elsewhere later.
 */
export const OPENER_POLICY = "same-origin" as const;

/** The request header that carries the pinned origin from the proxy to the page. */
export const PINNED_ORIGIN_HEADER = "x-uloggd-frame-origin" as const;

const SLUG = "[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * The four player documents (arcade.md 4.1 and 7), exactly: a valid slug or
 * lowercase uuids, under one of the three locales. The proxy answers 404 to
 * anything shaped like a player path that fails these. `override` is the
 * owner's development URL, named by its app alone.
 */
export const PLAYER_PATH_PATTERNS = {
  live: new RegExp(`^/(?<lang>${LOCALE})/arcade/(?<slug>${SLUG})/play$`),
  review: new RegExp(
    `^/(?<lang>${LOCALE})/moderation/arcade/play/(?<release>${UUID})$`,
  ),
  test: new RegExp(
    `^/(?<lang>${LOCALE})/developers/applications/(?<app>${UUID})/arcade/test/(?<release>${UUID})$`,
  ),
  override: new RegExp(
    `^/(?<lang>${LOCALE})/developers/applications/(?<app>${UUID})/arcade/override/play$`,
  ),
} as const;

/**
 * What a player path looks like before it is validated: the four shapes with
 * any dot-free segment, a trailing slash allowed, letters in any case. It is
 * the set the site rule in `next.config.ts` leaves out and the proxy's player
 * branch takes in, so every document is given one policy, never two or none:
 *
 * - case-insensitive, because Next matches config sources case-insensitively,
 *   so the site rule skips `/en/ARCADE/x/play` too and the proxy must cover it;
 * - dot-free, because a path with a dot never reaches the proxy (its matcher),
 *   so such a path has to keep the site policy instead.
 *
 * The override's portal page, `/arcade/override` without `/play`, is an
 * ordinary page and keeps the site policy.
 */
const PLAYER_SHAPE =
  "(?:arcade/[^/.]+/play|moderation/arcade/play/[^/.]+|developers/applications/[^/.]+/arcade/test/[^/.]+|developers/applications/[^/.]+/arcade/override/play)/?$";

export const PLAYER_PATH_SHAPE = new RegExp(
  `^/(?:${LOCALE})/${PLAYER_SHAPE}`,
  "i",
);

/**
 * The `source` of the site rule in `next.config.ts`: every locale page except
 * the player shapes. Written for Next's path-to-regexp: the look-ahead sits
 * inside the `lang` parameter's pattern (custom patterns may hold `(?!` and
 * `(?:` groups, never capturing ones), so `lang` still captures only the
 * locale and `/:lang` alone keeps matching.
 */
export const SITE_DOCUMENT_SOURCE = `/:lang((?:${LOCALE})(?!/${PLAYER_SHAPE}))/:path*`;
