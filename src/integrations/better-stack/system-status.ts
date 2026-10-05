import "server-only";
import { createStatusReader, type SystemState } from "./status-page";

declare global {
  var uloggdSystemStatus: (() => Promise<SystemState>) | undefined;
}

/**
 * The server's shared reader: one per process, so every page render in a
 * worker reuses the same answer for 45 seconds. `no-store` because this cache
 * is the only one; Next's data cache would add a second, longer-lived copy.
 */
export function readSystemState() {
  globalThis.uloggdSystemStatus ??= createStatusReader({
    fetch: (url, init) =>
      fetch(url, {
        ...init,
        cache: "no-store",
        headers: { Accept: "application/json" },
      }),
  });
  return globalThis.uloggdSystemStatus();
}
