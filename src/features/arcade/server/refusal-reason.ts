import { ARCADE_REFUSALS } from "@/features/arcade/contracts";

/**
 * The Arcade reason a database error carries, read without any server
 * machinery, so the moderation console's route can say it without loading
 * the rest of Arcade.
 *
 * The definer functions raise with `MESSAGE` set to one reason code, some
 * prefixed with their own name ("launch: not_playable"); Drizzle keeps the
 * driver's error as `cause`. Only a reason in the contract's vocabulary is
 * returned: anything else was not planned, and says nothing outward.
 */

type PostgresError = {
  code?: unknown;
  message?: unknown;
  hint?: unknown;
  detail?: unknown;
};

const KNOWN = new Set<string>(Object.values(ARCADE_REFUSALS).flat());

/** The driver's error, or the one Drizzle wrapped as `cause`. */
export function postgresError(error: unknown) {
  const outer = (error ?? {}) as PostgresError & { cause?: PostgresError };
  const pick = (value: unknown) => (typeof value === "string" ? value : null);
  const fromCause = !pick(outer.code) && outer.cause ? outer.cause : null;
  return {
    code: pick(outer.code) ?? pick(outer.cause?.code),
    message: pick(fromCause ? fromCause.message : outer.message) ?? "",
    hint: pick(fromCause ? fromCause.hint : outer.hint),
    detail: pick(fromCause ? fromCause.detail : outer.detail),
  };
}

/** The reason code, or null when the error is not a planned Arcade refusal. */
export function arcadeReasonFromError(error: unknown) {
  const { code, message } = postgresError(error);
  if (!code) return null;
  if (code === "53400") return "rate_limited";
  const reason = message.replace(/^[a-z_]+: /, "").trim();
  return KNOWN.has(reason) ? reason : null;
}
