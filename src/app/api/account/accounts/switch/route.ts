import {
  deviceAccountsAnswer,
  deviceAccountsRefusal,
  deviceAccountsRoute,
  readDeviceAccountsBody,
  switchDeviceAccount,
} from "@/server/auth/device-accounts";

export const runtime = "nodejs";

/**
 * Makes another account of this browser the active one: `{ handle }` from
 * the list. An account with two-factor owes its code again afterwards
 * (`second_factor_owed`), and the session never counts as a recent sign-in.
 */
export async function POST(request: Request) {
  return deviceAccountsRoute(request, async () => {
    const body = await readDeviceAccountsBody(request);
    const handle = body?.handle;
    if (typeof handle !== "string" || !handle || handle.length > 128)
      return deviceAccountsRefusal("invalid_request");
    const outcome = await switchDeviceAccount(request.headers, handle);
    if (!outcome.ok)
      return deviceAccountsRefusal(outcome.refusal, {
        retryAfter: outcome.retryAfter,
        cookies: outcome.cookies,
      });
    return deviceAccountsAnswer(outcome.answer, outcome.cookies, true);
  });
}
