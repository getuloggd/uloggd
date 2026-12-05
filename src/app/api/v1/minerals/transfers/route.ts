import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { jsonBody, optionalText } from "@/server/api/body";
import { presenceFailure, provePresence } from "@/server/api/presence";
import { readPresenceProof } from "@/server/api/presence-rules";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { sessionFromHeaders } from "@/server/auth/session";
import {
  sendMinerals,
  transferRefusal,
  wantsConfirmation,
  type TransferInput,
} from "@/features/wallet/server/mineral-transfers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MINERALS = /^[A-Z_]{1,40}$/;
const REQUEST_KEY = /^[A-Za-z0-9_-]{8,100}$/;

function readInput(
  body: Record<string, unknown>,
  headers: Headers,
): TransferInput {
  const username = optionalText(body, "username", 40);
  if (!username)
    throw new ApiFailure("invalid_request", "username is required.");

  const items = body.items;
  if (
    !items ||
    typeof items !== "object" ||
    Array.isArray(items) ||
    Object.keys(items).length === 0 ||
    Object.entries(items).some(
      ([mineral, amount]) =>
        !MINERALS.test(mineral) ||
        typeof amount !== "number" ||
        !Number.isInteger(amount) ||
        amount <= 0,
    )
  )
    throw new ApiFailure(
      "invalid_request",
      "items must name at least one mineral with a whole amount above zero.",
    );

  // The body's field or the conventional header. Two different keys on one
  // request are refused rather than one picked: a retry that sent only the
  // other one would be a second send.
  const fromBody = optionalText(body, "request_key", 100);
  const fromHeader = headers.get("idempotency-key");
  if (fromBody !== null && fromHeader !== null && fromBody !== fromHeader)
    throw new ApiFailure(
      "invalid_request",
      "request_key and the Idempotency-Key header disagree.",
      { reason: "invalid_request_key" },
    );
  const requestKey = fromBody ?? fromHeader;
  if (requestKey !== null && !REQUEST_KEY.test(requestKey))
    throw new ApiFailure(
      "invalid_request",
      "request_key is 8 to 100 letters, digits, hyphens or underscores.",
      { reason: "invalid_request_key" },
    );

  return {
    username,
    items: items as Record<string, number>,
    note: optionalText(body, "note", 280),
    requestKey,
  };
}

/**
 * Sending minerals to somebody.
 *
 * The database decides everything (`public.transfer_minerals`, migration
 * 0146): who may send, to whom, how much and how often. Each refusal comes
 * back with its rule as `error.reason` (`transferRefusal`).
 *
 * A send of five minerals or more, or with a ruby, also needs the owner at the
 * keyboard: the database refuses it with `confirmation_required` until this
 * route has accepted a proof (`src/server/api/presence.ts`: the password; for
 * an account without one, a recent sign-in or a second-factor code), and then
 * the same send is made again with the proof marked on its transaction. The
 * proof is only checked when the send needs it, so a small gift never spends
 * a try at the password. A key cannot prove presence, so a key sends only
 * small amounts.
 *
 * `request_key` (or an `Idempotency-Key` header) makes the send safe to
 * retry: the same key answers with the transfer it already made, with
 * `replayed: true`, and moves nothing again.
 */
export const POST = apiRoute({
  scope: "profile.write",
  bucket: "write",
  status: 201,
  refusal: transferRefusal,
  handle: async ({ request, identity, db }) => {
    const body = await jsonBody(request);
    const input = readInput(body, request.headers);

    try {
      return {
        data: await db((client) => sendMinerals(client, input, false)),
      };
    } catch (error) {
      if (!wantsConfirmation(error)) throw error;
      const refusal = transferRefusal(error);
      if (identity.kind !== "session")
        throw new ApiFailure(
          "forbidden",
          "A send of this size, or with a ruby, is confirmed by its owner on the website.",
          refusal?.extra ?? { reason: "confirmation_required" },
        );
      if (mfaChallengeRequired(await sessionFromHeaders(request.headers)))
        throw new ApiFailure(
          "forbidden",
          "Complete two-factor verification to continue.",
          { reason: "mfa_required" },
        );
      const missing = await provePresence(
        request.headers,
        readPresenceProof(body),
      );
      if (missing) throw presenceFailure(missing);
    }

    return { data: await db((client) => sendMinerals(client, input, true)) };
  },
});
