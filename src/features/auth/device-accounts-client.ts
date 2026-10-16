import type {
  DeviceAccounts,
  DeviceAccountsRefusal,
  LeaveAnswer,
  LeaveThen,
  SwitchAnswer,
} from "./device-accounts";
import { VIEWER_HEADER } from "@/shared/api/viewer-header";
import {
  PUSH_ENDPOINT_FIELD,
  browserPushEndpoint,
} from "@/features/notifications/push-endpoint";

/**
 * A refusal as the browser tells it: the route's own, or `unavailable` when
 * the server that answered has no such route (a 404 that is not the route's
 * answer: a replica still on the previous build while a deploy rolls).
 */
export type DeviceAccountsFailure = DeviceAccountsRefusal | "unavailable";

/**
 * The browser's side of /api/account/accounts. Each call answers its result
 * or throws a DeviceAccountsError naming the refusal (`unavailable` for a
 * server without the route, `failed` for a network error or any other
 * answer that is not the route's).
 */
export class DeviceAccountsError extends Error {
  constructor(
    readonly refusal: DeviceAccountsFailure,
    readonly retryAfter: number | null = null,
  ) {
    super(refusal);
  }
}

/** What a refused answer says, read from its status and body. */
export function refusalOf(
  status: number,
  body: { error?: unknown } | null,
): DeviceAccountsFailure {
  // The route always names its refusal; its own 404 is `unknown_account`.
  if (typeof body?.error === "string")
    return body.error as DeviceAccountsRefusal;
  return status === 404 ? "unavailable" : "failed";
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
    (T & { error?: unknown; retry_after?: number }) | null;
  if (!response.ok || !body)
    throw new DeviceAccountsError(
      refusalOf(response.status, body),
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
 *
 * `forgetPush` is for leaving for good ("Sair", "Gerenciar contas"): this
 * browser's push endpoint goes along, and the account stops being pushed to
 * here if it was the one that turned notifications on. Left out by the
 * flows that sign the same account straight back in ("Entrar de novo"),
 * whose notifications should still arrive afterwards.
 */
export async function leaveDeviceAccount({
  handle,
  then,
  viewer,
  forgetPush = false,
}: {
  handle?: string;
  then: LeaveThen;
  viewer?: string | null;
  forgetPush?: boolean;
}) {
  const pushEndpoint = forgetPush ? await browserPushEndpoint() : null;
  return post<LeaveAnswer>(
    "/leave",
    {
      ...(handle ? { handle } : {}),
      then,
      ...(pushEndpoint ? { [PUSH_ENDPOINT_FIELD]: pushEndpoint } : {}),
    },
    viewer ? { [VIEWER_HEADER]: viewer } : {},
  );
}
