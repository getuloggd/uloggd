import {
  deviceAccountsAnswer,
  deviceAccountsRefusal,
  deviceAccountsRoute,
  leaveDeviceAccount,
  readDeviceAccountsBody,
  viewerOf,
} from "@/server/auth/device-accounts";

export const runtime = "nodejs";

/**
 * Signs one account out of this browser and no other: `{ handle?, then }`.
 * Without a handle it is the active account, and `then` says what follows:
 * `next`, the account used last becomes active (asking for its code if it
 * has one), or `none`, no account is active. With nothing active and no
 * handle, a sign-in waiting for its code is given up. Signing out of every
 * account is still POST /[lang]/auth/signout.
 */
export async function POST(request: Request) {
  return deviceAccountsRoute(request, async () => {
    const body = await readDeviceAccountsBody(request);
    const handle = body?.handle;
    const then = body?.then;
    if (
      (handle !== undefined &&
        (typeof handle !== "string" || !handle || handle.length > 128)) ||
      (then !== "next" && then !== "none")
    )
      return deviceAccountsRefusal("invalid_request");
    const outcome = await leaveDeviceAccount(
      request.headers,
      { ...(handle ? { handle } : {}), then },
      viewerOf(request),
    );
    if (!outcome.ok)
      return deviceAccountsRefusal(outcome.refusal, {
        cookies: outcome.cookies,
      });
    return deviceAccountsAnswer(outcome.answer, outcome.cookies, true);
  });
}
