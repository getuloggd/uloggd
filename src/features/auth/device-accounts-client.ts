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

/**
 * The list reads still on their way. Reading the list writes the active
 * account's device cookie again, so an answer that lands after a sign-out
 * would put back a cookie for the session the sign-out just deleted: a dead
 * device cookie in a browser that is signed out. Opening the account menu
 * reads the list and "Sair" is in that menu, so the two are often on their
 * way at once; the ways out wait for the reads (`listReadsSettled`).
 */
const reading = new Set<Promise<unknown>>();

/** The accounts in this browser. Fetch it when the switcher opens. */
export function listDeviceAccounts() {
  const read = call<DeviceAccounts>("");
  reading.add(read);
  void read
    .catch(() => {})
    .finally(() => {
      reading.delete(read);
    });
  return read;
}

/**
 * Settles once every list read already on its way has answered, however it
 * answered, so a sign-out sent after it is the last word on the cookies.
 * Gives up after a moment: signing out never hangs on a read, and a cookie
 * a very late answer puts back names no session, which the next read
 * expires.
 */
export async function listReadsSettled(timeoutMs = 3000) {
  if (!reading.size) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  try {
    await Promise.race([Promise.allSettled([...reading]), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Makes `handle` the active account. Check `second_factor_owed` after. */
export function switchDeviceAccount(handle: string) {
  return post<SwitchAnswer>("/switch", { handle });
}

/**
 * Signs one account out of this browser: `handle`, or the active account
 * when there is none. `viewer` is the profile id the page was rendered for;
 * when another account is active by now, nothing is done and this throws
 * `account_changed`. Sent once the list reads on their way have answered
 * (`listReadsSettled`).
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
  const [pushEndpoint] = await Promise.all([
    forgetPush ? browserPushEndpoint() : null,
    listReadsSettled(),
  ]);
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
