/**
 * The site's security headers, built in one place.
 *
 * Its readers: `next.config.ts` (the policy every locale page gets) and the
 * tests. Dependency free on purpose: `next.config.ts` loads this file through
 * Next's config transpiler, which resolves relative imports only (no `@/`
 * alias), and `src/shared` must not reach into features, server code or
 * providers.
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

/** The origin user media is served from. */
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
 * hosts, and `data:` if the picker draws KLIPY's blur previews.
 */
const KLIPY_API = "https://api.klipy.com";

/**
 * The policy of every locale page. No `default-src` or `script-src`: Next's
 * inline hydration scripts carry no nonce, and the policy has never
 * constrained scripts. No `img-src` or `media-src` either.
 */
export function siteContentSecurityPolicy(mediaOrigin: string): string {
  return [
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    `connect-src 'self' blob: https://challenges.cloudflare.com https://cdn.jsdelivr.net ${mediaOrigin} https://blob.squarecloud.dev https://images.igdb.com https://cloudflareinsights.com ${KLIPY_API}`,
    `frame-src ${SITE_FRAME_SOURCES.join(" ")}`,
  ].join("; ");
}

/**
 * Chrome's Local Network Access features, denied by name on every page.
 * Defence in depth, whose effect depends on Chrome's version: in a Chromium
 * 149 probe, a document under this denial still fetched loopback once the
 * site held the permission. What keeps the visitor's machine away from the
 * site's pages is CSP: in production `connect-src` and `frame-src` name no
 * loopback origin. In Chromium `local-network-access` is an alias of the
 * other two names, and when a policy lists a feature twice the first entry
 * wins.
 */
const LOCAL_NETWORK_DENIALS = [
  "local-network-access=()",
  "local-network=()",
  "loopback-network=()",
];

/** The Permissions-Policy of every locale page. */
export function sitePermissionsPolicy(): string {
  return LOCAL_NETWORK_DENIALS.join(", ");
}

/**
 * The opener policy of the sign-in documents: a page that opened one of them
 * keeps no handle to send it elsewhere later.
 */
export const OPENER_POLICY = "same-origin" as const;

/** The `source` of the site rule in `next.config.ts`: every locale page. */
export const SITE_DOCUMENT_SOURCE = `/:lang(${LOCALE})/:path*`;
