/**
 * What the player's iframe may be: its sandbox, its `allow` list and the
 * address it loads. Decided here, from constants, and never taken on trust
 * from the launch answer (`arcade.md` 4.3).
 */
import {
  FRAME_ID_PATTERN,
  PROTOCOL_VERSION,
  UUID_PATTERN,
  type Locale,
  type Platform,
} from "@arcade-sdk/protocol";
import type { LaunchResponse } from "@/features/arcade/contracts";
import {
  isLoopbackOverrideOrigin,
  pinnableOverrideOrigin,
} from "@/shared/security/content-security-policy";

/** The only sandbox tokens a game ever gets. Never popups, top navigation, modals or downloads. */
export const SANDBOX_TOKENS = [
  "allow-scripts",
  "allow-same-origin",
  "allow-forms",
] as const;
/** Added only for a release declaring the `pointer-lock` capability. */
export const POINTER_LOCK_TOKEN = "allow-pointer-lock";

/** Features the frame may be delegated. Fullscreen is not one: it is a host command. */
export const ALLOW_GRANTS = ["autoplay", "gamepad"] as const;
/** Denied explicitly, whatever the launch answer lists. */
export const ALLOW_DENIALS = [
  "picture-in-picture 'none'",
  "browsing-topics 'none'",
  "attribution-reporting 'none'",
  "join-ad-interest-group 'none'",
  "run-ad-auction 'none'",
  "shared-storage 'none'",
  "shared-storage-select-url 'none'",
  "private-aggregation 'none'",
  "private-state-token-issuance 'none'",
  "private-state-token-redemption 'none'",
  "storage-access 'none'",
  "local-network-access 'none'",
  "deferred-fetch-minimal 'none'",
] as const;

/**
 * The E2E fixture origins, the only non-https origins a frame may hold. They
 * are loopback names, and the server pins them only under `ULOGGD_E2E=1`.
 */
export const E2E_FRAME_ORIGINS = [
  "http://arcade-fixture.localhost:3201",
  "http://arcade-evil.localhost:3202",
] as const;

export const FRAME_REFERRER_POLICY = "strict-origin";

/**
 * How the frame is mounted. `developmentUrl` is the owner's development URL
 * on its own player document (arcade.md 7): its origin follows that
 * document's grammar instead of a release's, and on loopback the frame's
 * `allow` names Local Network Access for it. False unless the page says
 * otherwise.
 */
export type FrameOptions = { developmentUrl?: boolean };

/**
 * Delegated only to a development URL on loopback, and only to its origin.
 * `local-network` (the owner's LAN) is never delegated.
 */
export const LOOPBACK_GRANTS = [
  "local-network-access",
  "loopback-network",
] as const;

/** The launch fields the frame is built from. `platform` and `locale` echo the launch request. */
export type FrameLaunch = Pick<
  LaunchResponse,
  | "instance_id"
  | "frame_id"
  | "app_id"
  | "mode"
  | "entry_url"
  | "origin"
  | "sandbox"
  | "allow"
  | "capabilities"
  | "scopes"
  | "grant"
  | "game"
> & { platform?: Platform; locale?: Locale };

export type ArcadeMountRefusal =
  "launch_invalid" | "url_invalid" | "origin_mismatch" | "origin_refused";

/** Thrown by `mountArcadeFrame` before any element exists. */
export class ArcadeMountError extends Error {
  readonly reason: ArcadeMountRefusal;

  constructor(reason: ArcadeMountRefusal) {
    super(`arcade frame refused: ${reason}`);
    this.name = "ArcadeMountError";
    this.reason = reason;
  }
}

/** The launch's sandbox tokens that are also ours; pointer lock only with its capability. */
export function frameSandbox(
  launch: Pick<FrameLaunch, "sandbox" | "capabilities">,
): string {
  const asked = new Set(launch.sandbox);
  const tokens: string[] = SANDBOX_TOKENS.filter((token) => asked.has(token));
  if (
    asked.has(POINTER_LOCK_TOKEN) &&
    launch.capabilities.includes("pointer-lock")
  )
    tokens.push(POINTER_LOCK_TOKEN);
  return tokens.join(" ");
}

/**
 * The launch's grants that are also ours, then every denial. A development
 * URL on loopback is also delegated `LOOPBACK_GRANTS`, to its pinned origin
 * by name, in place of the `local-network-access` denial. That is decided
 * here from the mode and the pinned origin, whatever the launch lists. In
 * Chromium a document cannot delegate a feature its own origin does not
 * hold, and the override document's Permissions-Policy leaves the document
 * out (`overridePermissionsPolicy` says why), so this may delegate nothing:
 * whether the frame reaches the owner's machine is the manual Chrome check's
 * to say (docs/operations/arcade.md). The document's CSP `frame-src`,
 * exactly the pinned origin, is what holds the frame to it.
 */
export function frameAllow(
  launch: Pick<FrameLaunch, "allow">,
  options: FrameOptions & { pinnedOrigin?: string } = {},
): string {
  const asked = new Set(launch.allow.map((entry) => entry.trim()));
  const loopback =
    options.developmentUrl === true &&
    isLoopbackOverrideOrigin(options.pinnedOrigin)
      ? options.pinnedOrigin
      : null;
  if (!loopback)
    return [
      ...ALLOW_GRANTS.filter((feature) => asked.has(feature)),
      ...ALLOW_DENIALS,
    ].join("; ");
  return [
    ...ALLOW_GRANTS.filter((feature) => asked.has(feature)),
    ...LOOPBACK_GRANTS.map((feature) => `${feature} ${loopback}`),
    ...ALLOW_DENIALS.filter(
      (entry) =>
        !LOOPBACK_GRANTS.some((feature) => entry === `${feature} 'none'`),
    ),
  ].join("; ");
}

const HTTPS_ORIGIN = /^https:\/\/[a-z0-9.-]+$/;

function hostnameOf(origin: string | null) {
  try {
    return origin ? new URL(origin).hostname : null;
  } catch {
    return null;
  }
}

/**
 * Whether a frame may hold this origin: https with a plain host (no port, no
 * uloggd host, never the page's own origin), or an exact E2E origin. The same
 * shape the CSP builder accepts for `frame-src`.
 *
 * A development URL takes the shape its own document's CSP accepts instead
 * (`pinnableOverrideOrigin`): loopback on `http` or `https`, or `https` on a
 * public host, either with a port, and never on the page's hostname, whatever
 * the port.
 */
export function frameOriginAllowed(
  origin: string,
  siteOrigin: string | null,
  options: FrameOptions = {},
): boolean {
  if (origin === siteOrigin) return false;
  if (options.developmentUrl === true)
    return pinnableOverrideOrigin(origin, hostnameOf(siteOrigin)) !== null;
  if ((E2E_FRAME_ORIGINS as readonly string[]).includes(origin)) return true;
  if (!HTTPS_ORIGIN.test(origin)) return false;
  const host = origin.slice("https://".length);
  return (
    host.includes(".") &&
    !host.startsWith(".") &&
    !host.endsWith(".") &&
    !host.includes("..") &&
    host !== "uloggd.com" &&
    !host.endsWith(".uloggd.com")
  );
}

/**
 * The iframe's `src`: the entry URL with the launch parameters (3.5), built
 * with the URL API. Throws unless its origin equals both the pinned origin
 * and the launch's, and is one a frame may hold in this mode.
 */
export function frameSource(
  launch: FrameLaunch,
  pinnedOrigin: string,
  query: { platform: Platform; locale: Locale },
  siteOrigin: string | null,
  options: FrameOptions = {},
): string {
  if (
    !UUID_PATTERN.test(launch.instance_id) ||
    !UUID_PATTERN.test(launch.app_id) ||
    !FRAME_ID_PATTERN.test(launch.frame_id) ||
    (launch.mode !== "live" && launch.mode !== "test")
  )
    throw new ArcadeMountError("launch_invalid");
  let url: URL;
  try {
    url = new URL(launch.entry_url);
  } catch {
    throw new ArcadeMountError("url_invalid");
  }
  if (url.username || url.password) throw new ArcadeMountError("url_invalid");
  // `blob:https://host/x` has the origin of the host inside it, so the origin
  // checks below alone would let it through with its own scheme.
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new ArcadeMountError("url_invalid");
  url.hash = "";
  url.search = new URLSearchParams({
    frame_id: launch.frame_id,
    instance_id: launch.instance_id,
    platform: query.platform,
    locale: query.locale,
    mode: launch.mode,
    protocol: String(PROTOCOL_VERSION),
  }).toString();
  const src = url.href;
  const origin = new URL(src).origin;
  if (origin !== pinnedOrigin || origin !== launch.origin)
    throw new ArcadeMountError("origin_mismatch");
  if (!frameOriginAllowed(origin, siteOrigin, options))
    throw new ArcadeMountError("origin_refused");
  return src;
}
