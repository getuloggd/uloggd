import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Validation of an IGDB webhook delivery, kept free of the route so every
 * refusal can be tested on its own.
 *
 * IGDB signs nothing; it sends back the secret given at registration in
 * `X-Secret`. That secret is compared in constant time and never logged.
 * Which endpoint and operation a delivery is about comes from the URL the
 * webhook was registered with (`?endpoint=games&operation=update`), checked
 * against a fixed allowlist, and from `X-Endpoint` / `X-Operation` when IGDB
 * sends them, which then have to agree. Neither value is ever used to build
 * SQL: they only select one of the literal strings below.
 */
export const WEBHOOK_ENDPOINTS = ["games", "companies"] as const;
export const WEBHOOK_OPERATIONS = ["create", "update", "delete"] as const;
export const WEBHOOK_MAX_BYTES = 64 * 1024;

export type WebhookEvent = {
  endpoint: (typeof WEBHOOK_ENDPOINTS)[number];
  operation: (typeof WEBHOOK_OPERATIONS)[number];
  entityId: number;
  payload: Record<string, unknown>;
  fingerprint: string;
};

export type WebhookRefusal = {
  status: 400 | 401 | 413 | 503;
  code:
    | "not_configured"
    | "bad_secret"
    | "bad_endpoint"
    | "bad_operation"
    | "bad_agent"
    | "too_large"
    | "bad_body";
};

function sameSecret(given: string | null, expected: string) {
  if (!given) return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function pick<T extends readonly string[]>(
  allowed: T,
  ...values: (string | null)[]
): T[number] | null {
  const present = values
    .map((value) => value?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value));
  if (!present.length) return null;
  if (present.some((value) => value !== present[0])) return null;
  return (allowed as readonly string[]).includes(present[0])
    ? (present[0] as T[number])
    : null;
}

export function validateWebhook(input: {
  secret: string | undefined;
  headers: Headers;
  search: URLSearchParams;
  body: string;
  agentPrefix?: string;
}): WebhookEvent | WebhookRefusal {
  if (!input.secret || input.secret.length < 24)
    return { status: 503, code: "not_configured" };
  if (!sameSecret(input.headers.get("x-secret"), input.secret))
    return { status: 401, code: "bad_secret" };
  const agent = input.headers.get("user-agent")?.trim() ?? "";
  if (!agent || (input.agentPrefix && !agent.startsWith(input.agentPrefix)))
    return { status: 400, code: "bad_agent" };
  const endpoint = pick(
    WEBHOOK_ENDPOINTS,
    input.search.get("endpoint"),
    input.headers.get("x-endpoint"),
  );
  if (!endpoint) return { status: 400, code: "bad_endpoint" };
  const operation = pick(
    WEBHOOK_OPERATIONS,
    input.search.get("operation"),
    input.headers.get("x-operation"),
  );
  if (!operation) return { status: 400, code: "bad_operation" };
  if (Buffer.byteLength(input.body) > WEBHOOK_MAX_BYTES)
    return { status: 413, code: "too_large" };
  let payload: unknown;
  try {
    payload = JSON.parse(input.body);
  } catch {
    return { status: 400, code: "bad_body" };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload))
    return { status: 400, code: "bad_body" };
  const record = payload as Record<string, unknown>;
  const entityId = Number(record.id);
  if (!Number.isSafeInteger(entityId) || entityId <= 0)
    return { status: 400, code: "bad_body" };
  // The same event delivered twice is one inbox row. updated_at and checksum
  // are part of it, so two real updates of one game are two rows.
  const fingerprint = createHash("sha256")
    .update(
      [
        endpoint,
        operation,
        entityId,
        String(record.updated_at ?? ""),
        String(record.checksum ?? ""),
        createHash("sha256").update(input.body).digest("hex"),
      ].join("|"),
    )
    .digest("hex");
  return { endpoint, operation, entityId, payload: record, fingerprint };
}

/** Reads at most `limit` bytes of a body, refusing anything longer. */
export async function readBounded(request: Request, limit = WEBHOOK_MAX_BYTES) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
