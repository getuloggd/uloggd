import "server-only";
import type { Capability } from "@/features/arcade/contracts";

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
