import { ApiFailure } from "@/server/api/route";
import { optionalText } from "@/server/api/body";

const REQUEST_KEY = /^[A-Za-z0-9_-]{8,100}$/;

/**
 * A purchase's idempotency key: the body's `request_key` or the
 * conventional `Idempotency-Key` header, as a mineral send reads it. Two
 * different keys on one request are refused rather than one picked.
 */
export function purchaseRequestKey(
  body: Record<string, unknown>,
  headers: Headers,
) {
  const fromBody = optionalText(body, "request_key", 100);
  const fromHeader = headers.get("idempotency-key");
  if (fromBody !== null && fromHeader !== null && fromBody !== fromHeader)
    throw new ApiFailure(
      "invalid_request",
      "request_key and the Idempotency-Key header disagree.",
      { reason: "invalid_request_key" },
    );
  const key = fromBody ?? fromHeader;
  if (key !== null && !REQUEST_KEY.test(key))
    throw new ApiFailure(
      "invalid_request",
      "request_key is 8 to 100 letters, digits, hyphens or underscores.",
      { reason: "invalid_request_key" },
    );
  return key;
}
