import "server-only";
import { getAuth } from "./auth";
import { asOwner } from "@/server/api/owner";
import { withRequestDatabase } from "@/server/db/request-context";
import { sameOrigin } from "@/server/api/same-origin";
import { getMediaUrl } from "@/features/media/media-url";
import { MAX_DEVICE_ACCOUNTS } from "@/integrations/better-auth/cookies";
import type {
  ActivatedDeviceAccount,
  DeviceAccountEntry,
} from "@/integrations/better-auth/device-accounts";
import { VIEWER_HEADER } from "@/shared/api/viewer-header";
import type {
  ActivatedAccount,
  DeviceAccount,
  DeviceAccounts,
  DeviceAccountsRefusal,
  LeaveAnswer,
  LeaveThen,
  SwitchAnswer,
} from "@/features/auth/device-accounts";
import {
  DEVICE_ACCOUNT_PROFILE_SQL,
  type DeviceAccountProfileRow,
} from "./device-account-query";
import { expiredCookie, lastingSetCookies } from "./route-cookies";

/**
 * The accounts in this browser, for the site's routes under
 * /api/account/accounts. The tokens stay here: the browser names an account
 * by its handle (its session id), and Better Auth's server-only endpoints
 * (`src/integrations/better-auth/device-accounts.ts`) map a handle to a
 * session only through the signed cookies this request carries.
 *
 * Nothing on the server records which accounts share a browser: the list
 * lives in that browser's cookies and is read from them on each request.
 */

/**
 * Switches into one account, at most this many in this window. Counted by
 * `claim_api_rate_limit` under its own bucket, keyed on the account switched
 * into, under the same per-account lock the presence check takes first (the
 * function's own lock is on an `api_keys` row a profile id never matches).
 */
export const ACCOUNT_SWITCHES = { allowance: 30, window: "10 minutes" };

/**
 * The proxy's own cookies say "this account is active and not suspended" and
 * "this account finished onboarding" for one user id. Another account's
 * pages must ask again.
 */
const PROXY_COOKIES = ["uloggd-active", "uloggd-onboarded"];

type Outcome<T> =
  | { ok: true; answer: T; cookies: string[] }
  | {
      ok: false;
      refusal: DeviceAccountsRefusal;
      retryAfter?: number;
      cookies: string[];
    };

/**
 * The cookies a Better Auth call set, as they must be sent on: its expiries
 * would otherwise reach the browser as empty cookies (`route-cookies.ts`).
 */
const cookiesOf = (headers: Headers | null | undefined) =>
  lastingSetCookies(headers?.getSetCookie() ?? []);

function activated(account: ActivatedDeviceAccount): ActivatedAccount {
  return {
    handle: account.handle,
    id: account.userId,
    second_factor_owed: account.secondFactorOwed,
  };
}

/** One account, read in a transaction of its own as that account. */
async function profileOf(entry: DeviceAccountEntry) {
  return asOwner(
    entry.userId,
    async (client) =>
      (await client.query<DeviceAccountProfileRow>(DEVICE_ACCOUNT_PROFILE_SQL))
        .rows[0] ?? null,
    entry.mfaVerified,
    entry.passkeyVerified,
  );
}

async function listing(headers: Headers) {
  const { headers: set, response } = await getAuth().api.listDeviceAccounts({
    headers,
    returnHeaders: true,
  });
  return { listed: response, cookies: cookiesOf(set) };
}

export async function readDeviceAccounts(
  headers: Headers,
): Promise<{ answer: DeviceAccounts; cookies: string[] }> {
  const { listed, cookies } = await listing(headers);
  const accounts: DeviceAccount[] = [];
  // One short transaction per account, one after another: at most
  // MAX_DEVICE_ACCOUNTS + 1, and only when the menu opens.
  for (const entry of listed.accounts) {
    const profile = await profileOf(entry);
    // The account is gone (deleted elsewhere); its session goes with it.
    if (!profile) continue;
    accounts.push({
      handle: entry.handle,
      id: profile.id,
      username: profile.username,
      display_name: profile.display_name,
      avatar_url: getMediaUrl(profile.avatar_url),
      verified: profile.verified === true,
      suspended: profile.suspended === true,
      active: entry.active,
      second_factor: entry.secondFactor,
    });
  }
  return {
    answer: {
      accounts,
      active: listed.active,
      pending: listed.pending,
      limit: MAX_DEVICE_ACCOUNTS,
    },
    cookies,
  };
}

/** Null when the switch may go ahead, otherwise the seconds to wait. */
async function claimSwitch(profileId: string): Promise<number | null> {
  const row = await withRequestDatabase(
    null,
    async (client) => {
      await client.query(
        "select pg_advisory_xact_lock(hashtextextended('account_switch:' || $1, 0))",
        [profileId],
      );
      return (
        await client.query<{ allowed: boolean; reset_at: string }>(
          `select allowed, reset_at from public.claim_api_rate_limit(
             key_ref => $1, bucket_name => 'account_switch', allowance => $2,
             window_size => $3::interval)`,
          [profileId, ACCOUNT_SWITCHES.allowance, ACCOUNT_SWITCHES.window],
        )
      ).rows[0];
    },
    true,
  );
  if (!row) throw new Error("account switch allowance unavailable");
  if (row.allowed) return null;
  return Math.max(
    1,
    Math.ceil((new Date(row.reset_at).getTime() - Date.now()) / 1000),
  );
}

export async function switchDeviceAccount(
  headers: Headers,
  handle: string,
): Promise<Outcome<SwitchAnswer>> {
  const { listed } = await listing(headers);
  const target = listed.accounts.find((entry) => entry.handle === handle);
  if (!target) return { ok: false, refusal: "unknown_account", cookies: [] };
  if (!target.active) {
    const wait = await claimSwitch(target.userId);
    if (wait !== null)
      return {
        ok: false,
        refusal: "rate_limited",
        retryAfter: wait,
        cookies: [],
      };
  }
  const { headers: set, response } = await getAuth().api.switchDeviceAccount({
    headers,
    body: { handle },
    returnHeaders: true,
  });
  if (response.status === "unknown_account")
    return { ok: false, refusal: "unknown_account", cookies: cookiesOf(set) };
  return {
    ok: true,
    answer: { account: activated(response.account) },
    cookies: cookiesOf(set),
  };
}

/**
 * Signs one account out of this browser. Without a handle it is the active
 * one; then, when the page said which account it was rendered for
 * (`viewer`, from VIEWER_HEADER) and another is active now, nothing is done:
 * the tab is stale, and "Sair" there meant the account it showed.
 */
export async function leaveDeviceAccount(
  headers: Headers,
  body: { handle?: string; then: LeaveThen },
  viewer: string | null = null,
): Promise<Outcome<LeaveAnswer>> {
  if (viewer && !body.handle) {
    const { listed } = await listing(headers);
    const active = listed.accounts.find((entry) => entry.active);
    if (active?.userId !== viewer)
      return { ok: false, refusal: "account_changed", cookies: [] };
  }
  const { headers: set, response } = await getAuth().api.leaveDeviceAccount({
    headers,
    body,
    returnHeaders: true,
  });
  if (response.status === "unknown_account")
    return { ok: false, refusal: "unknown_account", cookies: cookiesOf(set) };
  return {
    ok: true,
    answer: {
      left:
        response.status === "left"
          ? { handle: response.left.handle, id: response.left.userId }
          : null,
      active: response.active ? activated(response.active) : null,
    },
    cookies: cookiesOf(set),
  };
}

/** The account the page was rendered for, when it said. */
export function viewerOf(request: Request) {
  return request.headers.get(VIEWER_HEADER);
}

/** Never stored anywhere: every answer is this browser's, now. */
const NO_STORE = { "Cache-Control": "no-store" } as const;

const STATUS: Record<DeviceAccountsRefusal, number> = {
  invalid_origin: 403,
  session_only: 403,
  invalid_request: 400,
  unknown_account: 404,
  account_changed: 409,
  rate_limited: 429,
  failed: 500,
};

export function deviceAccountsRefusal(
  refusal: DeviceAccountsRefusal,
  extra: { retryAfter?: number; cookies?: string[] } = {},
) {
  const response = Response.json(
    {
      error: refusal,
      ...(extra.retryAfter ? { retry_after: extra.retryAfter } : {}),
    },
    { status: STATUS[refusal], headers: NO_STORE },
  );
  if (extra.retryAfter)
    response.headers.set("Retry-After", String(extra.retryAfter));
  for (const cookie of extra.cookies ?? [])
    response.headers.append("set-cookie", cookie);
  return response;
}

/**
 * The answer, with the cookies Better Auth set. When the active account
 * changed, the proxy's own cookies are expired too.
 */
export function deviceAccountsAnswer(
  body: unknown,
  cookies: string[],
  activeChanged = false,
) {
  const response = Response.json(body, { headers: NO_STORE });
  for (const cookie of cookies) response.headers.append("set-cookie", cookie);
  if (activeChanged)
    for (const name of PROXY_COOKIES)
      response.headers.append("set-cookie", expiredCookie(name));
  return response;
}

/**
 * Same-origin browser requests only: the cookies are the credential, so a
 * cross-site request is refused, and a request with an API key is refused
 * outright (a key is never an account in a browser).
 */
export function deviceAccountsGuard(request: Request) {
  if (request.headers.has("authorization"))
    return deviceAccountsRefusal("session_only");
  if (!sameOrigin(request)) return deviceAccountsRefusal("invalid_origin");
  return null;
}

/**
 * The JSON body of a POST, or null when there is none worth reading. Room
 * for a handle and this browser's push endpoint (up to 2048 characters) on
 * a leave, and nothing more.
 */
export async function readDeviceAccountsBody(
  request: Request,
): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get("content-length")) > 4096) return null;
  try {
    const body: unknown = await request.json();
    return body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Runs a route's work, answering an unplanned failure without its detail. */
export async function deviceAccountsRoute(
  request: Request,
  work: () => Promise<Response>,
) {
  const refused = deviceAccountsGuard(request);
  if (refused) return refused;
  try {
    return await work();
  } catch (error) {
    console.error(
      "[device-accounts] request failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return deviceAccountsRefusal("failed");
  }
}
