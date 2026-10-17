import type {
  ConsentRequest,
  ConsentResponse,
  HeartbeatRequest,
  HeartbeatResponse,
  IdentityResponse,
  LaunchRequest,
  LaunchResponse,
  PlayerResponse,
  ViolationRequest,
} from "@/features/arcade/contracts";
import { ApiError } from "@/shared/api/api-client";
import { viewerFetch } from "@/shared/api/viewer-fetch";

/**
 * The player's own routes, under `/api/arcade` (`arcade-contract.md` 4).
 *
 * They are not v1: their bodies are exactly the contract's, without the
 * `data` envelope the site's API client insists on, and their 204s are real
 * 204s. So they are read with `viewerFetch` here (a plain `fetch` that names
 * the page's account, as the client does), and a refusal is thrown as the
 * same `ApiError` the client throws (code, status, and the reason and wait
 * in `extra`), which `refusal-messages.ts` turns into words.
 */
async function call<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<T> {
  let response: Response;
  try {
    response = await viewerFetch(path, {
      method,
      cache: "no-store",
      credentials: "same-origin",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("network", "The connection dropped.", 0, {
      reason: "network",
    });
  }
  if (response.status === 204) return null as T;
  const payload = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string } & Record<string, unknown>;
  } | null;
  if (!response.ok) {
    const { code, message, ...extra } = payload?.error ?? {};
    throw new ApiError(
      code ?? (response.status === 429 ? "rate_limited" : "internal"),
      message ?? "The request could not be completed.",
      response.status,
      extra,
    );
  }
  if (payload === null)
    throw new ApiError(
      "invalid_response",
      "The answer could not be read.",
      502,
    );
  return payload as T;
}

export function launchGame(request: LaunchRequest) {
  return call<LaunchResponse>("POST", "/api/arcade/launch", request);
}

export function sendHeartbeat(request: HeartbeatRequest) {
  return call<HeartbeatResponse>("POST", "/api/arcade/heartbeat", request);
}

export function acceptNotice(instanceId: string) {
  return call<null>("POST", "/api/arcade/notice", { instance_id: instanceId });
}

export function grantConsent(request: ConsentRequest) {
  return call<ConsentResponse>("POST", "/api/arcade/consent", request);
}

export function readPlayer(instanceId: string) {
  return call<PlayerResponse>(
    "GET",
    `/api/arcade/player?${new URLSearchParams({ instance_id: instanceId })}`,
  );
}

export function requestIdentity(instanceId: string, nonce: string) {
  return call<IdentityResponse>("POST", "/api/arcade/identity", {
    instance_id: instanceId,
    nonce,
  });
}

/** A signal for the moderators; never awaited, never shown. */
export function reportViolation(request: ViolationRequest) {
  void call<null>("POST", "/api/arcade/violation", request).catch(() => {});
}

/**
 * The end of a play, sent as the page goes away. `sendBeacon` survives the
 * navigation that follows; a `fetch` started now would be cancelled by it.
 */
export function endPlay(request: HeartbeatRequest) {
  const body = new Blob([JSON.stringify(request)], {
    type: "application/json",
  });
  try {
    if (navigator.sendBeacon?.("/api/arcade/end", body)) return;
  } catch {
    // Some browsers refuse a beacon over their size budget; keepalive below.
  }
  void fetch("/api/arcade/end", {
    method: "POST",
    keepalive: true,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  }).catch(() => {});
}
