import "server-only";
import {
  invalidateArcadeApp,
  invalidateArcadeDeveloper,
  invalidateArcadeGlobal,
} from "./arcade-cache";
import { arcadeAppKeys } from "./arcade-calls";

/**
 * Forgetting what Redis holds about a game once its playability changed.
 *
 * The database has already decided by the time these run: approval, going
 * live, a listing approved, a suspension, a flag, a removal, a ban. Redis is
 * only a cache in front of it, with 30-second keys, so a failure here is
 * logged and never fails the request that made the change; the keys expire
 * on their own soon after.
 */

export async function forgetArcadeApp(appId: string, slug: string | null) {
  try {
    await invalidateArcadeApp({ appId, slug });
  } catch {
    console.error("arcade.cache.invalidate_failed", { appId });
  }
}

/** For callers that know only the app's id, as staff do. */
export async function forgetArcadeAppById(appId: string) {
  let keys: { appId: string; slug: string | null }[];
  try {
    keys = await arcadeAppKeys({ appId });
  } catch {
    keys = [];
  }
  if (!keys.length) keys = [{ appId, slug: null }];
  await Promise.all(keys.map((key) => forgetArcadeApp(key.appId, key.slug)));
}

/** Every game of a developer, after a ban or a lifted one. */
export async function forgetArcadeDeveloper(profileId: string) {
  try {
    const keys = await arcadeAppKeys({ profileId });
    await invalidateArcadeDeveloper(profileId, keys);
  } catch {
    console.error("arcade.cache.invalidate_failed", { developer: true });
  }
}

/**
 * The global kill flag, set or cleared: every game's playability changed,
 * so every game's keys go, as for an app flag. The heartbeat refills a
 * game's state from its live frame policy, which the database refuses under
 * the global flag, so running frames close at their next beat and new player
 * documents frame nothing at once, rather than after the 30 s the keys would
 * otherwise live. A few at a time: the Redis client queues a bounded number
 * of commands.
 */
export async function forgetArcadeGlobal(
  apps: readonly { appId: string; slug: string | null }[],
) {
  try {
    await invalidateArcadeGlobal();
  } catch {
    console.error("arcade.cache.invalidate_failed", { global: true });
  }
  for (let at = 0; at < apps.length; at += 50)
    await Promise.all(
      apps
        .slice(at, at + 50)
        .map((app) => forgetArcadeApp(app.appId, app.slug)),
    );
}
