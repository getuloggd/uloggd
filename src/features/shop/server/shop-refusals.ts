import type { ShopReason } from "@/features/shop/shop-types";

/**
 * A refusal of `public.buy_shop_item` (or of `set_avatar_frame`) read for the API, with no I/O so it
 * can be tested on its own. The database raises each rule with a stable
 * code as its message and a SQLSTATE; both must match, and what came with
 * it (the mineral short, a date, the wait) is carried beside the reason.
 */

type ApiCode =
  "forbidden" | "invalid_request" | "not_found" | "conflict" | "rate_limited";

export type ShopRefusal = {
  code: ApiCode;
  said: string;
  extra: Record<string, unknown> & { reason: ShopReason };
};

const KNOWN: Record<
  ShopReason,
  { state: string; code: ApiCode; said: string }
> = {
  authentication_required: {
    state: "42501",
    code: "forbidden",
    said: "Sign in to buy in the shop.",
  },
  account_suspended: {
    state: "42501",
    code: "forbidden",
    said: "A suspended account cannot buy in the shop.",
  },
  email_unverified: {
    state: "42501",
    code: "forbidden",
    said: "Confirm the account's email address before buying.",
  },
  account_too_new: {
    state: "42501",
    code: "forbidden",
    said: "An account can buy once it is a week old; available_at says when.",
  },
  hold_limit: {
    state: "55006",
    code: "conflict",
    said: "The account already holds as many of this item as it may.",
  },
  recipient_hold_limit: {
    state: "55006",
    code: "conflict",
    said: "That person already holds as many of this item as they may.",
  },
  reroll_used: {
    state: "55006",
    code: "conflict",
    said: "Today's mission swap was already used.",
  },
  none_held: {
    state: "55006",
    code: "conflict",
    said: "There is none of this item held to use.",
  },
  mission_done: {
    state: "55006",
    code: "conflict",
    said: "A mission already done cannot be swapped.",
  },
  no_other_mission: {
    state: "55006",
    code: "conflict",
    said: "There is no other mission to swap in today.",
  },
  no_break: {
    state: "55006",
    code: "conflict",
    said: "There is no broken streak to repair now.",
  },
  repair_recent: {
    state: "55006",
    code: "conflict",
    said: "A streak can be repaired once every 30 days; available_at says when.",
  },
  week_covered: {
    state: "55006",
    code: "conflict",
    said: "That week already had a bought cover.",
  },
  insufficient_balance: {
    state: "22023",
    code: "invalid_request",
    said: "The account does not hold enough of the mineral this costs.",
  },
  not_mutual: {
    state: "42501",
    code: "forbidden",
    said: "A gift goes to somebody who follows the buyer back.",
  },
  blocked: {
    state: "42501",
    code: "forbidden",
    said: "One of the two accounts has blocked the other.",
  },
  recipient_unavailable: {
    state: "42501",
    code: "forbidden",
    said: "This account cannot receive a gift from the caller.",
  },
  recipient_not_found: {
    state: "P0002",
    code: "not_found",
    said: "No account with that name.",
  },
  cannot_gift_self: {
    state: "22023",
    code: "invalid_request",
    said: "A gift goes to somebody else.",
  },
  gift_not_allowed: {
    state: "22023",
    code: "invalid_request",
    said: "Only a streak protection or a frame can be given.",
  },
  gift_limit: {
    state: "53400",
    code: "rate_limited",
    said: "The account has given its gifts for the last 24 hours.",
  },
  already_owned: {
    state: "55006",
    code: "conflict",
    said: "The account already owns this frame.",
  },
  recipient_owns: {
    state: "55006",
    code: "conflict",
    said: "That person already owns this frame.",
  },
  sale_ended: {
    state: "55006",
    code: "conflict",
    said: "This item is no longer sold; sold_until says since when.",
  },
  frame_not_owned: {
    state: "42501",
    code: "forbidden",
    said: "Only a frame the account owns can be worn.",
  },
  invalid_position: {
    state: "22023",
    code: "invalid_request",
    said: "position must be one of today's missions.",
  },
  unknown_item: {
    state: "22023",
    code: "invalid_request",
    said: "item is not in the shop.",
  },
  invalid_request_key: {
    state: "22023",
    code: "invalid_request",
    said: "request_key is 8 to 100 letters, digits, hyphens or underscores.",
  },
  request_key_reused: {
    state: "55006",
    code: "conflict",
    said: "That request_key was already used for a different purchase.",
  },
  purchase_isolation: {
    state: "25001",
    code: "conflict",
    said: "Purchases run at READ COMMITTED.",
  },
};

export function readShopRefusal(error: unknown): ShopRefusal | null {
  const { code, message, detail, hint } = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
    detail?: unknown;
    hint?: unknown;
  };
  if (typeof code !== "string" || typeof message !== "string") return null;
  const reason = message as ShopReason;
  const known = Object.hasOwn(KNOWN, reason) ? KNOWN[reason] : null;
  if (!known || known.state !== code) return null;
  const said = typeof detail === "string" && detail ? detail : null;
  const extra: ShopRefusal["extra"] = { reason };
  if (reason === "insufficient_balance" && said && /^[A-Z_]{1,40}$/.test(said))
    extra.mineral = said;
  if ((reason === "hold_limit" || reason === "recipient_hold_limit") && said)
    extra.limit = Number(said);
  if (
    (reason === "account_too_new" || reason === "repair_recent") &&
    said &&
    /^\d{4}-\d{2}-\d{2}T/.test(said)
  )
    extra.available_at = said;
  if (reason === "sale_ended" && said && /^\d{4}-\d{2}-\d{2}T/.test(said))
    extra.sold_until = said;
  if (known.code === "rate_limited")
    extra.retry_after = Number(hint) > 0 ? Number(hint) : 86_400;
  return { code: known.code, said: known.said, extra };
}
