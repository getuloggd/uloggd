import "server-only";
import {
  logIntegrationFailure,
  logIntegrationStatus,
} from "@/server/logging/server-log";

/**
 * One request to Microsoft or Xbox, bounded in time, never cached and never
 * logged with a body: these bodies carry tokens. A network failure or a
 * timeout comes back as null, logged by scope.
 */
export const XBOX_TIMEOUT_MS = 8_000;

export async function xboxRequest(
  scope: string,
  url: string,
  init: RequestInit,
): Promise<Response | null> {
  try {
    return await fetch(url, {
      ...init,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(XBOX_TIMEOUT_MS),
    });
  } catch (error) {
    logIntegrationFailure(scope, error);
    return null;
  }
}

/** The status and, at most, a machine code from the body: never the body. */
export function logXboxStatus(scope: string, status: number, code?: string) {
  logIntegrationStatus(scope, status, code);
}

/** JSON, or null when the body is not JSON. */
export async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** The ways an Xbox step can fail, in the words the callback and sync use. */
export type XboxFailure =
  /** Microsoft or Xbox did not answer in time, or answered 5xx. */
  | "unavailable"
  /** The grant is no longer accepted: sign in again. */
  | "expired"
  /** Xbox refused this account (no Xbox profile, a child account, a region). */
  | "refused"
  /** An answer that does not hold together. */
  | "invalid";

export type XboxResult<T> =
  { ok: true; value: T } | { ok: false; failure: XboxFailure };

export const failed = (failure: XboxFailure) =>
  ({ ok: false, failure }) as const;
