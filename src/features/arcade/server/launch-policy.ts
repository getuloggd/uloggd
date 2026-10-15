import "server-only";
import type { Capability } from "@/features/arcade/contracts";
import { isLoopbackOverrideOrigin } from "@/shared/security/content-security-policy";

/**
 * What the launch answer tells the host to put on the iframe (`arcade.md`
 * 4.3). The host never trusts this: it intersects both lists with its own
 * constants. They are sent so the two ends can be compared, and so a
 * tightened list here is visible in every answer.
 */

/** The sandbox tokens; `allow-pointer-lock` only with that capability. */
export function frameSandbox(capabilities: readonly Capability[]) {
  return [
    "allow-scripts",
    "allow-same-origin",
    "allow-forms",
    ...(capabilities.includes("pointer-lock") ? ["allow-pointer-lock"] : []),
  ];
}

/** The `allow` attribute's entries: two delegated, the rest denied by name. */
export const FRAME_ALLOW = [
  "autoplay",
  "gamepad",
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
 * The `allow` entries for one launch: `FRAME_ALLOW`, except that a
 * development URL on loopback (arcade.md 7) is granted `local-network-access`
 * and `loopback-network` for its own origin instead of the denial, in the
 * order the host builds them. The host decides this again from its own mode
 * and pinned origin; the answer only lets the two ends be compared.
 *
 * It takes the mode rather than the launch kind, so it does not depend on
 * the kinds the contract lists: the launch route passes
 * `developmentUrl: kind === "override"`.
 */
export function frameAllowFor(
  origin: string,
  options: { developmentUrl: boolean },
): string[] {
  if (!options.developmentUrl || !isLoopbackOverrideOrigin(origin))
    return [...FRAME_ALLOW];
  const [autoplay, gamepad, ...denials] = FRAME_ALLOW;
  return [
    autoplay,
    gamepad,
    `local-network-access ${origin}`,
    `loopback-network ${origin}`,
    ...denials.filter((entry) => entry !== "local-network-access 'none'"),
  ];
}

/** Production's heartbeat interval. */
const HEARTBEAT_SECONDS = 30;

/**
 * Seconds between heartbeats: 30, or `ARCADE_E2E_HEARTBEAT_SECONDS` (1 to
 * 30) only under `ULOGGD_E2E=1`, so the kill spec does not wait a minute.
 * Production refuses `ULOGGD_E2E`, so the shorter value cannot reach it.
 */
export function heartbeatSeconds(env = process.env) {
  if (env.ULOGGD_E2E !== "1") return HEARTBEAT_SECONDS;
  const asked = Number(env.ARCADE_E2E_HEARTBEAT_SECONDS);
  return Number.isInteger(asked) && asked >= 1 && asked <= HEARTBEAT_SECONDS
    ? asked
    : HEARTBEAT_SECONDS;
}
