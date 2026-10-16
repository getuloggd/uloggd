import type {
  DeviceAccounts,
  DeviceAccountsRefusal,
  LeaveAnswer,
  LeaveThen,
  SwitchAnswer,
} from "./device-accounts";
import { VIEWER_HEADER } from "@/shared/api/viewer-header";

/**
 * The browser's side of /api/account/accounts. Each call answers its result
 * or throws a DeviceAccountsError naming the refusal (`failed` for a network
 * error or an answer that is not the route's).
 */
export class DeviceAccountsError extends Error {
  constructor(
    readonly refusal: DeviceAccountsRefusal,
    readonly retryAfter: number | null = null,
  ) {
    super(refusal);
  }
}

async function call<T>(
  path: string,
  init: RequestInit & { headers?: Record<string, string> } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/account/accounts${path}`, {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
    });
  } catch {
    throw new DeviceAccountsError("failed");
  }
  const body = (await response.json().catch(() => null)) as
    (T & { error?: DeviceAccountsRefusal; retry_after?: number }) | null;
  if (!response.ok || !body)
    throw new DeviceAccountsError(
      body?.error ?? "failed",
      typeof body?.retry_after === "number" ? body.retry_after : null,
    );
  return body;
}

const post = <T>(
  path: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
) =>
  call<T>(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

/** The accounts in this browser. Fetch it when the switcher opens. */
export function listDeviceAccounts() {
  return call<DeviceAccounts>("");
}

/** Makes `handle` the active account. Check `second_factor_owed` after. */
export function switchDeviceAccount(handle: string) {
  return post<SwitchAnswer>("/switch", { handle });
}

/**
 * Signs one account out of this browser: `handle`, or the active account
 * when there is none. `viewer` is the profile id the page was rendered for;
 * when another account is active by now, nothing is done and this throws
 * `account_changed`.
 */
export function leaveDeviceAccount({
  handle,
  then,
  viewer,
}: {
  handle?: string;
  then: LeaveThen;
  viewer?: string | null;
}) {
  return post<LeaveAnswer>(
    "/leave",
    { ...(handle ? { handle } : {}), then },
    viewer ? { [VIEWER_HEADER]: viewer } : {},
  );
}
