import type { TransferReason } from "@/features/wallet/mineral-transfer";

/**
 * A refusal of `public.transfer_minerals` read for the API, with no I/O so it
 * can be tested on its own. The database raises each rule with a stable code
 * as its message and a SQLSTATE the generic mapping already knows; this keeps
 * the code as `error.reason` and carries what came with it (the mineral that
 * ran short, the wait, the date), which the generic mapping would drop.
 * Both the SQLSTATE and the message have to match: anything else is not one
 * of these and falls through.
 */

type ApiCode =
  "forbidden" | "invalid_request" | "not_found" | "conflict" | "rate_limited";

export type TransferRefusal = {
  code: ApiCode;
  said: string;
  extra: Record<string, unknown> & { reason: TransferReason };
};

const KNOWN: Record<
  TransferReason,
  { state: string; code: ApiCode; said: string }
> = {
  authentication_required: {
    state: "42501",
    code: "forbidden",
    said: "Sign in to send minerals.",
  },
  account_suspended: {
    state: "42501",
    code: "forbidden",
    said: "A suspended account cannot send minerals.",
  },
  email_unverified: {
    state: "42501",
    code: "forbidden",
    said: "Confirm the account's email address before sending minerals.",
  },
  account_too_new: {
    state: "42501",
    code: "forbidden",
    said: "An account can send minerals once it is a week old; available_at says when.",
  },
  cannot_send_to_self: {
    state: "22023",
    code: "invalid_request",
    said: "Minerals cannot be sent to the account sending them.",
  },
  recipient_not_found: {
    state: "P0002",
    code: "not_found",
    said: "No account with that name.",
  },
  blocked: {
    state: "42501",
    code: "forbidden",
    said: "One of the two accounts has blocked the other.",
  },
  recipient_unavailable: {
    state: "42501",
    code: "forbidden",
    said: "This account cannot receive minerals from the caller.",
  },
  invalid_items: {
    state: "22023",
    code: "invalid_request",
    said: "items must name minerals, each with a whole amount above zero.",
  },
  too_many_minerals: {
    state: "22023",
    code: "invalid_request",
    said: "One send carries at most limit minerals.",
  },
  insufficient_balance: {
    state: "22023",
    code: "invalid_request",
    said: "The account does not hold that much of mineral.",
  },
  invalid_note: {
    state: "22023",
    code: "invalid_request",
    said: "note is one line of at most limit characters, with no control characters.",
  },
  note_links: {
    state: "22023",
    code: "invalid_request",
    said: "note cannot contain links.",
  },
  invalid_request_key: {
    state: "22023",
    code: "invalid_request",
    said: "request_key is 8 to 100 letters, digits, hyphens or underscores.",
  },
  request_key_reused: {
    state: "55006",
    code: "conflict",
    said: "That request_key was already used for a different send.",
  },
  confirmation_required: {
    state: "42501",
    code: "forbidden",
    said: "A send of confirm_from minerals or more, or with a ruby, needs the owner to confirm it is them.",
  },
  transfer_limit: {
    state: "53400",
    code: "rate_limited",
    said: "The account has made its sends for the last 24 hours.",
  },
  daily_limit: {
    state: "53400",
    code: "rate_limited",
    said: "That would pass the minerals the account may send in 24 hours.",
  },
  pair_limit: {
    state: "53400",
    code: "rate_limited",
    said: "That would pass the minerals the account may send this person in 24 hours.",
  },
};

export function readTransferRefusal(error: unknown): TransferRefusal | null {
  const { code, message, detail, hint } = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
    detail?: unknown;
    hint?: unknown;
  };
  if (typeof code !== "string" || typeof message !== "string") return null;
  const reason = message as TransferReason;
  const known = Object.hasOwn(KNOWN, reason) ? KNOWN[reason] : null;
  if (!known || known.state !== code) return null;

  const said = typeof detail === "string" && detail ? detail : null;
  const extra: TransferRefusal["extra"] = { reason };
  if (reason === "insufficient_balance" && said) extra.mineral = said;
  if (reason === "invalid_items" && said && /^[A-Z_]{1,40}$/.test(said))
    extra.mineral = said;
  if ((reason === "too_many_minerals" || reason === "invalid_note") && said)
    extra.limit = Number(said);
  if (reason === "confirmation_required" && said)
    extra.confirm_from = Number(said);
  if (reason === "account_too_new" && said) extra.available_at = said;
  if (known.code === "rate_limited")
    extra.retry_after = Number(hint) > 0 ? Number(hint) : 86_400;
  return { code: known.code, said: known.said, extra };
}
