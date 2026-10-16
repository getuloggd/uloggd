import {
  deviceAccountsAnswer,
  deviceAccountsRefusal,
  deviceAccountsRoute,
  leaveDeviceAccount,
  readDeviceAccountsBody,
  viewerOf,
} from "@/server/auth/device-accounts";
import {
  forgetBrowserPush,
  pushEndpointOf,
} from "@/features/notifications/server/push-devices";
import { PUSH_ENDPOINT_FIELD } from "@/features/notifications/push-endpoint";

export const runtime = "nodejs";

/**
 * Signs one account out of this browser and no other:
 * `{ handle?, then, push_endpoint? }`. Without a handle it is the active
 * account, and `then` says what follows: `next`, the account used last
 * becomes active (asking for its code if it has one), or `none`, no account
 * is active. With nothing active and no handle, a sign-in waiting for its
 * code is given up. `push_endpoint` is this browser's push endpoint: when
 * the account leaving is the one notifications here were turned on for, it
 * stops being pushed to here. Signing out of every account is still POST
 * /[lang]/auth/signout.
 */
export async function POST(request: Request) {
  return deviceAccountsRoute(request, async () => {
    const body = await readDeviceAccountsBody(request);
    const handle = body?.handle;
    const then = body?.then;
    const pushEndpoint = pushEndpointOf(body?.[PUSH_ENDPOINT_FIELD]);
    if (
      (handle !== undefined &&
        (typeof handle !== "string" || !handle || handle.length > 128)) ||
      (then !== "next" && then !== "none") ||
      (body?.[PUSH_ENDPOINT_FIELD] !== undefined && !pushEndpoint)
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
    const left = outcome.answer.left?.id;
    if (left && pushEndpoint) await forgetBrowserPush([left], pushEndpoint);
    return deviceAccountsAnswer(outcome.answer, outcome.cookies, true);
  });
}
