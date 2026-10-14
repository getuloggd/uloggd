/**
 * The site's security headers, built in one place.
 *
 * Three readers: `next.config.ts` (the static policy every locale page gets),
 * `src/proxy.ts` (the Arcade player documents, whose policy is built per
 * request), and the tests. Before Arcade the policy was one string in the
 * config; a second copy in the proxy could drift from it, and a player
 * document that kept the site's `frame-src` would let a game frame go
 * anywhere the site's own embeds may.
 *
 * Dependency free on purpose. `next.config.ts` loads this file through Next's
 * config transpiler, which resolves relative imports only (no `@/` alias),
 * and `src/shared` must not reach into features, server code or providers.
 *
 * The design and its reasons: docs/architecture/arcade.md 4.2.
 */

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
 * Every directive the site sends, with the two that differ per document left
 * to the caller. No `default-src` or `script-src`: Next's inline hydration
 * scripts carry no nonce, and the policy has never constrained scripts.
 */
function policy(mediaOrigin: string, frameAncestors: string, frames: string) {
  return [
    "base-uri 'self'",
    "object-src 'none'",
    `frame-ancestors ${frameAncestors}`,
    `connect-src 'self' blob: https://challenges.cloudflare.com https://cdn.jsdelivr.net ${mediaOrigin} https://blob.squarecloud.dev https://images.igdb.com https://cloudflareinsights.com`,
    `frame-src ${frames}`,
  ].join("; ");
}

/** The policy of every locale page except the three player documents. */
export function siteContentSecurityPolicy(mediaOrigin: string): string {
  return policy(mediaOrigin, "'self'", SITE_FRAME_SOURCES.join(" "));
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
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
 */
export function pinnableFrameOrigin(
  origin: string | null | undefined,
  e2eOrigins: readonly string[] = [],
): string | null {
  if (typeof origin !== "string") return null;
  if (e2eOrigins.includes(origin))
    return E2E_ORIGIN.test(origin) ? origin : null;
  const host = /^https:\/\/([a-z0-9.-]+)$/.exec(origin)?.[1];
  if (!host || host.length > 253) return null;
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label)))
    return null;
  // No top-level domain is numeric, so an all-digit last label is an IPv4
  // literal, which the URL rules refuse in every form.
  if (/^[0-9]+$/.test(labels[labels.length - 1])) return null;
  if (
    host.includes("uloggd") ||
    host === "squareweb.app" ||
    host.endsWith(".squareweb.app") ||
    host === "blob.squarecloud.dev"
  )
    return null;
  return origin;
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
  "local-network-access=()",
  "local-network=()",
  "loopback-network=()",
  "deferred-fetch-minimal=()",
  "fullscreen=(self)",
];

export function playerPermissionsPolicy(): string {
  return PLAYER_PERMISSIONS.join(", ");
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
 * The three player documents (arcade.md 4.1), exactly: a valid slug or
 * lowercase uuids, under one of the three locales. The proxy answers 404 to
 * anything shaped like a player path that fails these.
 */
export const PLAYER_PATH_PATTERNS = {
  live: new RegExp(`^/(?<lang>${LOCALE})/arcade/(?<slug>${SLUG})/play$`),
  review: new RegExp(
    `^/(?<lang>${LOCALE})/moderation/arcade/play/(?<release>${UUID})$`,
  ),
  test: new RegExp(
    `^/(?<lang>${LOCALE})/developers/applications/(?<app>${UUID})/arcade/test/(?<release>${UUID})$`,
  ),
} as const;

/**
 * What a player path looks like before it is validated: the three shapes with
 * any dot-free segment, a trailing slash allowed, letters in any case. It is
 * the set the site rule in `next.config.ts` leaves out and the proxy's player
 * branch takes in, so every document is given one policy, never two or none:
 *
 * - case-insensitive, because Next matches config sources case-insensitively,
 *   so the site rule skips `/en/ARCADE/x/play` too and the proxy must cover it;
 * - dot-free, because a path with a dot never reaches the proxy (its matcher),
 *   so such a path has to keep the site policy instead.
 */
const PLAYER_SHAPE =
  "(?:arcade/[^/.]+/play|moderation/arcade/play/[^/.]+|developers/applications/[^/.]+/arcade/test/[^/.]+)/?$";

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
