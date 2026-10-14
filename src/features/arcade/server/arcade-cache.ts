import "server-only";
import type { FramePolicy } from "../contracts";
import {
  sharedRedis,
  type RedisKeyValue,
} from "@/integrations/redis/redis-client";

/**
 * Arcade's Redis keys (docs/architecture/arcade.md 9.6), shared by every
 * replica so a kill or a suspension reaches all of them at once:
 *
 *   arcade:frame:live:<slug>   30 s   the live origin the proxy pins
 *   arcade:state:<app id>      30 s   playable or closed, for heartbeats
 *   arcade:play:<instance id>  10 min profile, app, frame id, last write,
 *                                     and the play's role and slug
 *
 * Redis is only a cache. On a miss, an outage or anything unreadable these
 * functions call `load()`, which reads the database, so the answer is always
 * the database's at worst 30 s late, and immediately after an invalidation.
 * Every path that changes playability deletes the app's keys; a global flag
 * change deletes every live game's (`forgetArcadeGlobal` in playability.ts),
 * whose loads then read the database's live frame policy, which refuses
 * under the flag. A write that loses a race with that delete is bounded by
 * the same 30 s.
 *
 * Nothing reads `arcade:global` any more: the global flag reaches the proxy
 * and the heartbeat through the keys above. `globalKillActive` is kept only
 * beside `invalidateArcadeGlobal`, which `forgetArcadeGlobal` still calls,
 * and the three go together once that call does.
 */

const SHORT_TTL = 30;
const PLAY_TTL = 10 * 60;

const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const keys = {
  live: (slug: string) => `arcade:frame:live:${slug}`,
  state: (appId: string) => `arcade:state:${appId.toLowerCase()}`,
  global: "arcade:global",
  play: (instanceId: string) => `arcade:play:${instanceId.toLowerCase()}`,
};

let warnedAt = 0;
function warn() {
  // One line a minute at most: an outage would otherwise log every request.
  if (Date.now() - warnedAt < 60_000) return;
  warnedAt = Date.now();
  console.warn("[arcade] Redis unavailable; reading the database");
}

function redis(): RedisKeyValue | null {
  // Building the client can throw too (an unreadable REDIS_CA_CERT_PATH),
  // and that is Redis being unavailable like any other: the database answers.
  try {
    return sharedRedis();
  } catch {
    warn();
    return null;
  }
}

async function read(key: string): Promise<string | null> {
  const client = redis();
  if (!client) return null;
  try {
    return await client.get(key);
  } catch {
    warn();
    return null;
  }
}

function write(key: string, value: string, ttlSeconds: number) {
  const client = redis();
  if (!client) return;
  // Not awaited by readers: filling the cache never delays an answer.
  client.set(key, value, ttlSeconds).catch(warn);
}

/**
 * The cached value, parsed and checked, or a fresh one from `load()` that is
 * then written back. `parse` returns undefined for anything it does not
 * recognise, which counts as a miss.
 */
async function cached<T>(
  key: string,
  ttlSeconds: number,
  parse: (raw: string) => T | undefined,
  serialise: (value: T) => string,
  load: () => Promise<T>,
): Promise<T> {
  const raw = await read(key);
  if (raw !== null) {
    let value: T | undefined;
    try {
      value = parse(raw);
    } catch {
      value = undefined;
    }
    if (value !== undefined) return value;
  }
  const value = await load();
  write(key, serialise(value), ttlSeconds);
  return value;
}

function isNullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function parsePolicy(raw: string): FramePolicy | null | undefined {
  const value: unknown = JSON.parse(raw);
  if (value === null) return null;
  if (typeof value !== "object") return undefined;
  const policy = value as Record<string, unknown>;
  return isNullableText(policy.origin) &&
    isNullableText(policy.app_id) &&
    isNullableText(policy.release_id)
    ? {
        origin: policy.origin as string | null,
        app_id: policy.app_id as string | null,
        release_id: policy.release_id as string | null,
      }
    : undefined;
}

/** The live frame policy of a slug, which does not depend on the viewer. */
export async function cachedLivePolicy(
  slug: string,
  load: () => Promise<FramePolicy | null>,
): Promise<FramePolicy | null> {
  if (!SLUG.test(slug)) return load();
  return cached(keys.live(slug), SHORT_TTL, parsePolicy, JSON.stringify, load);
}

/** Whether an app is playable, for heartbeats and identity. */
export async function cachedAppState(
  appId: string,
  load: () => Promise<"playable" | "closed">,
): Promise<"playable" | "closed"> {
  if (!UUID.test(appId)) return load();
  return cached(
    keys.state(appId),
    SHORT_TTL,
    (raw) => (raw === "playable" || raw === "closed" ? raw : undefined),
    (value) => value,
    load,
  );
}

/**
 * Whether the global kill flag is set, cached in `arcade:global`. No route
 * asks this any more (see the header); a game's own keys carry the flag.
 */
export async function globalKillActive(
  load: () => Promise<boolean>,
): Promise<boolean> {
  return cached(
    keys.global,
    SHORT_TTL,
    (raw) => (raw === "1" ? true : raw === "0" ? false : undefined),
    (value) => (value ? "1" : "0"),
    load,
  );
}

/**
 * A running play, for the heartbeat. `scopes` (what the game holds, so a
 * revoked grant is noticed on a hit) and `pendingSeconds` (active seconds of
 * beats not yet written to the play row, which is written at most every 2
 * minutes) are optional and kept exactly as given; a heartbeat that finds
 * them missing writes the row instead.
 *
 * `role` and `slug` are what the launch knew: only a `player` play may be
 * answered from the app's shared state, because a reviewer's or an owner's
 * play is judged by other rules (arcade-contract.md, decision C2). An entry
 * without a role, from an older build, is treated as not a player's.
 */
export type ArcadePlay = {
  profileId: string;
  appId: string;
  frameId: string;
  lastWriteMs: number;
  scopes?: string[];
  pendingSeconds?: number;
  role?: ArcadePlayRole;
  slug?: string | null;
};

export type ArcadePlayRole = "player" | "reviewer" | "owner";

const ROLES: readonly unknown[] = ["player", "reviewer", "owner"];

function isRole(value: unknown): value is ArcadePlayRole {
  return ROLES.includes(value);
}

function isScopes(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((scope) => typeof scope === "string")
  );
}

function isSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** What the launch route knows about a play, so heartbeats skip the database. */
export async function rememberPlay(
  instanceId: string,
  play: ArcadePlay,
): Promise<void> {
  const client = redis();
  if (!client || !UUID.test(instanceId)) return;
  try {
    await client.set(
      keys.play(instanceId),
      JSON.stringify({
        profile_id: play.profileId,
        app_id: play.appId,
        frame_id: play.frameId,
        last_write_ms: play.lastWriteMs,
        ...(isScopes(play.scopes) ? { scopes: play.scopes } : {}),
        ...(isSeconds(play.pendingSeconds)
          ? { pending_seconds: play.pendingSeconds }
          : {}),
        ...(isRole(play.role) ? { role: play.role } : {}),
        ...(isNullableText(play.slug) ? { slug: play.slug } : {}),
      }),
      PLAY_TTL,
    );
  } catch {
    warn();
  }
}

/**
 * The remembered play, or null on a miss, an outage or a bad entry. An
 * optional field that is malformed is left out, never guessed.
 */
export async function readPlay(instanceId: string): Promise<ArcadePlay | null> {
  if (!UUID.test(instanceId)) return null;
  const raw = await read(keys.play(instanceId));
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof value?.profile_id === "string" &&
      typeof value.app_id === "string" &&
      typeof value.frame_id === "string" &&
      isSeconds(value.last_write_ms)
    )
      return {
        profileId: value.profile_id,
        appId: value.app_id,
        frameId: value.frame_id,
        lastWriteMs: value.last_write_ms,
        ...(isScopes(value.scopes) ? { scopes: value.scopes } : {}),
        ...(isSeconds(value.pending_seconds)
          ? { pendingSeconds: value.pending_seconds }
          : {}),
        ...(isRole(value.role) ? { role: value.role } : {}),
        ...(isNullableText(value.slug) ? { slug: value.slug } : {}),
      };
  } catch {
    // Unreadable: a miss.
  }
  return null;
}

/** After the play ended: its next heartbeat must ask the database. */
export async function forgetPlay(instanceId: string): Promise<void> {
  if (!UUID.test(instanceId)) return;
  await remove([keys.play(instanceId)]);
}

async function remove(list: string[]) {
  const client = redis();
  if (!client || !list.length) return;
  try {
    await client.del(list);
  } catch {
    // The keys expire within 30 s on their own; nothing else to do.
    warn();
  }
}

function appKeys(target: { appId: string; slug: string | null }) {
  const list: string[] = [];
  if (UUID.test(target.appId)) list.push(keys.state(target.appId));
  if (target.slug && SLUG.test(target.slug)) list.push(keys.live(target.slug));
  return list;
}

/** After any change to an app's playability: approval, make-live, suspend... */
export async function invalidateArcadeApp(target: {
  appId: string;
  slug: string | null;
}): Promise<void> {
  await remove(appKeys(target));
}

/**
 * After a site ban or its lifting: every app of that developer. The keys
 * are per app; the profile id names whose apps they are, for the caller.
 */
export async function invalidateArcadeDeveloper(
  profileId: string,
  slugs: { appId: string; slug: string | null }[],
): Promise<void> {
  void profileId;
  await remove(slugs.flatMap(appKeys));
}

/**
 * After the global kill flag is set or cleared, beside forgetting every live
 * game's keys, which is what closes running games.
 */
export async function invalidateArcadeGlobal(): Promise<void> {
  await remove([keys.global]);
}
