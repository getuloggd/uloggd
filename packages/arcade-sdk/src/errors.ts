import { ERROR_CODES, type ErrorCode } from "./protocol.ts";

/** Every rejection the client, the mock and the host produce. */
export class ArcadeSDKError extends Error {
  readonly code: ErrorCode;
  /** The CLOSE code, when the session ended with one. */
  readonly closeCode: number | undefined;

  constructor(code: ErrorCode, message?: string, closeCode?: number) {
    super(message || code);
    this.name = "ArcadeSDKError";
    this.code = code;
    this.closeCode = closeCode;
  }
}

/**
 * The code an unknown thrown value maps to: its own `code` when that is one
 * of the protocol's, otherwise `internal`, so nothing else crosses the wire.
 */
export function errorCodeOf(error: unknown): ErrorCode {
  const code = (error as { code?: unknown } | null)?.code;
  return (ERROR_CODES as readonly unknown[]).indexOf(code) >= 0
    ? (code as ErrorCode)
    : "internal";
}

export type TokenErrorCode =
  | "malformed"
  | "unsupported_header"
  | "unknown_key"
  | "bad_signature"
  | "wrong_type"
  | "wrong_issuer"
  | "wrong_audience"
  | "expired"
  | "not_yet_valid"
  | "too_old"
  | "nonce_mismatch"
  | "mock_refused"
  | "test_refused"
  | "jwks_unavailable";

/** Every refusal from `verifyIdentityToken` and `verifyEventToken`. */
export class ArcadeTokenError extends Error {
  readonly code: TokenErrorCode;

  constructor(code: TokenErrorCode, message?: string) {
    super(message || code);
    this.name = "ArcadeTokenError";
    this.code = code;
  }
}
