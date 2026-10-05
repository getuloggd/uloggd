/**
 * Public health responses, read by the external uptime monitor and nothing
 * else of value to anyone.
 *
 * The payload is fixed: a status word and a timestamp, never the reason. A
 * probe that fails, throws or runs out of time is "unavailable" with a 503;
 * its error is discarded here rather than logged or echoed, so no SQL, host,
 * connection string, token or stack can leave through this path.
 *
 * Pure (no pools, no env), so the contract is unit tested without a database.
 */

export type HealthStatus = "ok" | "unavailable";
export type HealthPayload = { status: HealthStatus; timestamp: string };

/** Short and explicit: a monitor needs an answer, not a slow success. */
export const HEALTH_TIMEOUT_MS = 2_000;

export const HEALTH_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  // Never stored by a browser, a CDN or the monitor: a cached "ok" would hide
  // a real outage.
  "Cache-Control": "no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
} as const;

export function healthResponse(
  status: HealthStatus,
  now: Date = new Date(),
): Response {
  const payload: HealthPayload = { status, timestamp: now.toISOString() };
  return new Response(JSON.stringify(payload), {
    status: status === "ok" ? 200 : 503,
    headers: HEALTH_HEADERS,
  });
}

/**
 * Runs a dependency probe with a deadline. The probe resolves `true` when the
 * dependency answered as expected; anything else, including a rejection or the
 * deadline, is "unavailable".
 */
export async function probeHealth(
  probe: () => Promise<boolean>,
  options: { timeoutMs?: number; now?: () => Date } = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? HEALTH_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  let healthy = false;
  try {
    healthy =
      (await Promise.race([
        Promise.resolve()
          .then(probe)
          .catch(() => false),
        deadline,
      ])) === true;
  } finally {
    clearTimeout(timer);
  }
  return healthResponse(
    healthy ? "ok" : "unavailable",
    (options.now ?? (() => new Date()))(),
  );
}
