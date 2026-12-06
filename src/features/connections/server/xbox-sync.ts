import "server-only";
import { redeemMicrosoftGrant } from "@/integrations/xbox/microsoft-oauth";
import { openToken, sealToken } from "@/integrations/xbox/token-seal";
import { xboxConfig } from "@/integrations/xbox/xbox-config";
import {
  identifyXboxSession,
  type XboxToken,
} from "@/integrations/xbox/xbox-services";
import { logIntegrationFailure } from "@/server/logging/server-log";
import type { XboxSyncOutcome } from "../xbox-connection";
import {
  claimXboxSync,
  markXboxReconnect,
  recordXboxSync,
} from "./xbox-connection";

type Owner = { id: string; mfaVerified: boolean; passkeyVerified?: boolean };
type XboxSession = XboxToken & { xuid: string };

/**
 * Reads the player again with the stored grant: the refresh token is
 * redeemed (Microsoft hands back a new one, sealed again with the current
 * key), the Xbox steps run, and the Gamertag and picture are brought up to
 * date. The XUID must not change (record_xbox_sync refuses it).
 *
 * A grant Microsoft refuses (`invalid_grant`: revoked, expired, a changed
 * password) marks the link `reconnect` and drops the token; the link itself
 * stays until its owner removes it or connects again.
 */
export async function syncXbox(owner: Owner): Promise<XboxSyncOutcome> {
  return (await refreshXbox(owner)).outcome;
}

/**
 * The sync, also handing back the XSTS token it got on the way, which the
 * profile's presence keeps (sealed, in Redis) until it lapses.
 */
export async function refreshXbox(
  owner: Owner,
): Promise<{ outcome: XboxSyncOutcome; xsts?: XboxSession }> {
  const outcome = (value: XboxSyncOutcome) => ({ outcome: value });
  const config = xboxConfig();
  if (!config) return outcome("unavailable");

  // Taken atomically: of two replicas syncing at once, one redeems the
  // refresh token and the other answers as if it had just been done.
  const claim = await claimXboxSync(owner);
  if (claim.outcome === "busy") return outcome("recent");
  if (claim.outcome === "missing" || !claim.sealed_token) {
    await markXboxReconnect(owner, null);
    return outcome("reconnect");
  }
  const failedToken = claim.sealed_token;
  const refreshToken = openToken(config.tokenKeys, failedToken, owner.id);
  if (!refreshToken) {
    // No configured key opens it (a key removed too early).
    await markXboxReconnect(owner, failedToken);
    return outcome("reconnect");
  }

  const tokens = await redeemMicrosoftGrant(config, {
    kind: "refresh",
    refreshToken,
  });
  if (!tokens.ok) {
    if (tokens.failure === "expired") {
      await markXboxReconnect(owner, failedToken);
      return outcome("reconnect");
    }
    return outcome(tokens.failure === "unavailable" ? "unavailable" : "failed");
  }

  const session = await identifyXboxSession(tokens.value.accessToken);
  if (!session.ok)
    return outcome(
      session.failure === "unavailable"
        ? "unavailable"
        : session.failure === "refused"
          ? "refused"
          : "failed",
    );

  // Microsoft may or may not rotate the refresh token; whichever is current
  // is sealed again, so a retired sealing key stops being needed.
  const next = tokens.value.refreshToken ?? refreshToken;
  try {
    await recordXboxSync(
      owner,
      session.value.player,
      sealToken(config.tokenKeys, next, owner.id),
    );
  } catch (error) {
    logIntegrationFailure("xbox/sync-record", error);
    return outcome("failed");
  }
  return { outcome: "synced", xsts: session.value.xsts };
}
