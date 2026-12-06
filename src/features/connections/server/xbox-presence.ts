import "server-only";
import { sharedRedis } from "@/integrations/redis/redis-client";
import { openToken, sealToken } from "@/integrations/xbox/token-seal";
import { xboxConfig } from "@/integrations/xbox/xbox-config";
import { readXboxPresence } from "@/integrations/xbox/xbox-presence";
import type { XboxPlayingTitle } from "@/integrations/xbox/xbox-presence-title";
import type { XboxToken } from "@/integrations/xbox/xbox-services";
import { logIntegrationFailure } from "@/server/logging/server-log";
import { refreshXbox } from "./xbox-sync";

/**
 * What a profile's linked Xbox player is playing, for the chip beside the
 * handle. The caller asks only when the profile has a Gamertag and its owner
 * left `xbox_playing_visible` on.
 *
 * Presence needs an XSTS token, which only the owner's stored grant can mint.
 * Minting one is a sync: the refresh token is redeemed and rotated
 * (`refreshXbox`, under the same once-a-minute claim as Sincronizar). So the
 * token is kept, sealed with the Xbox token keys for this account, in Redis
 * until shortly before it lapses (Xbox gives about sixteen hours), and the
 * answer is kept two minutes, so a busy profile costs Xbox one presence call
 * every two minutes and Microsoft one redemption a day.
 *
 * Shared state lives in Redis because there are several replicas: a lease
 * lets one of them ask while the others show nothing for that render, and a
 * process holds one request per account at a time. Without Redis nothing is
 * shown at all, rather than redeeming the grant on every page view. Any
 * failure is no chip; the profile never waits on Xbox for more than the
 * request's own deadline and never breaks over it.
 */

const PRESENCE_TTL_SECONDS = 120;
/** A link that needs its owner (reconnect, refused) is not asked again for an hour. */
const BROKEN_LINK_TTL_SECONDS = 3600;
const LEASE_MS = 15_000;
/** A token this close to lapsing is replaced rather than used. */
const TOKEN_MARGIN_MS = 5 * 60_000;

type XboxSession = XboxToken & { xuid: string };
type Cached = { playing: XboxPlayingTitle | null };

const presenceKey = (profileId: string) => `xbox:presence:${profileId}`;
const tokenKey = (profileId: string) => `xbox:xsts:${profileId}`;
const leaseKey = (profileId: string) => `xbox:presence-lease:${profileId}`;

const inFlight = new Map<string, Promise<XboxPlayingTitle | null>>();

export async function getXboxPlaying(
  profileId: string,
): Promise<XboxPlayingTitle | null> {
  const running = inFlight.get(profileId);
  if (running) return running;
  const next = readPlaying(profileId)
    .catch((error: unknown) => {
      logIntegrationFailure("xbox/presence", error);
      return null;
    })
    .finally(() => inFlight.delete(profileId));
  inFlight.set(profileId, next);
  return next;
}

/**
 * Forgets the kept token and answer, when the account links (again, perhaps
 * to another player) or unlinks: what was kept belongs to the previous link.
 * Never throws, since the link has already changed by the time it runs.
 */
export async function forgetXboxPresence(profileId: string) {
  try {
    const redis = sharedRedis();
    if (!redis) return;
    await redis.del([presenceKey(profileId), tokenKey(profileId)]);
  } catch (error) {
    logIntegrationFailure("xbox/presence-forget", error);
  }
}

async function readPlaying(
  profileId: string,
): Promise<XboxPlayingTitle | null> {
  const config = xboxConfig();
  const redis = sharedRedis();
  if (!config || !redis) return null;

  const cached = await redis.get(presenceKey(profileId));
  if (cached !== null) return parseCached(cached);

  if (!(await redis.setIfAbsent(leaseKey(profileId), "1", LEASE_MS)))
    return null;

  const remember = (
    playing: XboxPlayingTitle | null,
    ttl = PRESENCE_TTL_SECONDS,
  ) =>
    redis
      .set(
        presenceKey(profileId),
        JSON.stringify({ playing } satisfies Cached),
        ttl,
      )
      .then(() => playing);

  let session = openSession(
    await redis.get(tokenKey(profileId)),
    config.tokenKeys,
    profileId,
  );
  if (!session) {
    const refreshed = await refreshXbox({ id: profileId, mfaVerified: false });
    // `recent`: a sync took the grant within the minute, and its token is
    // not ours to see. The next answer after the lease comes from it or from
    // a later sync.
    if (!refreshed.xsts) {
      if (refreshed.outcome === "recent") return null;
      return remember(
        null,
        refreshed.outcome === "reconnect" || refreshed.outcome === "refused"
          ? BROKEN_LINK_TTL_SECONDS
          : PRESENCE_TTL_SECONDS,
      );
    }
    session = refreshed.xsts;
    const ttl = Math.floor(
      (session.notAfter - Date.now() - TOKEN_MARGIN_MS) / 1000,
    );
    if (ttl > 0)
      await redis.set(
        tokenKey(profileId),
        sealToken(config.tokenKeys, JSON.stringify(session), profileId).sealed,
        ttl,
      );
  }

  const presence = await readXboxPresence(session);
  if (!presence.ok) {
    if (presence.failure === "expired") await redis.del([tokenKey(profileId)]);
    return remember(null);
  }
  return remember(presence.value);
}

function parseCached(value: string): XboxPlayingTitle | null {
  try {
    const cached = JSON.parse(value) as Cached;
    const playing = cached?.playing;
    return playing &&
      typeof playing.name === "string" &&
      typeof playing.titleId === "string"
      ? playing
      : null;
  } catch {
    return null;
  }
}

function openSession(
  sealed: string | null,
  keys: Parameters<typeof openToken>[0],
  profileId: string,
): XboxSession | null {
  if (!sealed) return null;
  const opened = openToken(keys, sealed, profileId);
  if (!opened) return null;
  try {
    const session = JSON.parse(opened) as XboxSession;
    return typeof session.token === "string" &&
      typeof session.userHash === "string" &&
      typeof session.xuid === "string" &&
      typeof session.notAfter === "number" &&
      session.notAfter - Date.now() > TOKEN_MARGIN_MS
      ? session
      : null;
  } catch {
    return null;
  }
}
