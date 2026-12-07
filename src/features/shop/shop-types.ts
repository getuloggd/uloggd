import type { MineralHolding, MineralKind } from "@/features/wallet/minerals";

/**
 * What the shop's routes answer (`/api/v1/shop`, `/shop/inventory`,
 * `/shop/purchases`, `/missions/reroll`, `/missions/repair`). Plain
 * serializable shapes, shared by the routes, the page and Missões.
 */

/** The consumables of phase 1 (0163), in the catalogue's order. */
export const CONSUMABLE_ITEMS = [
  "streak-protection",
  "mission-reroll",
  "streak-repair",
] as const;

/**
 * The avatar frames of phase 2 (0164), in the catalogue's order: from the
 * commonest mineral to the rarest. Each is owned once and worn around the
 * avatar (`features/shop/frames`).
 */
export const FRAME_ITEMS = [
  "frame-copper",
  "frame-arcade-pad",
  "frame-pixel-hero",
  "frame-neon",
  "frame-eternal-flame",
  "frame-goty-2026",
  "frame-diamond",
  "frame-ruby-crown",
] as const;

/** Every item this build knows, in the catalogue's order. */
export const SHOP_ITEMS = [...CONSUMABLE_ITEMS, ...FRAME_ITEMS] as const;

export type ShopItemSlug = (typeof SHOP_ITEMS)[number];
export type FrameSlug = (typeof FRAME_ITEMS)[number];

export function isShopItem(slug: string): slug is ShopItemSlug {
  return (SHOP_ITEMS as readonly string[]).includes(slug);
}

export function isFrame(slug: string | null | undefined): slug is FrameSlug {
  return slug != null && (FRAME_ITEMS as readonly string[]).includes(slug);
}

/**
 * Why something cannot be bought now, as the database says it. The trust
 * reasons are the mineral rules' (`minerals.md`).
 */
export type ShopReason =
  | "authentication_required"
  | "account_suspended"
  | "email_unverified"
  | "account_too_new"
  | "hold_limit"
  | "recipient_hold_limit"
  | "reroll_used"
  | "none_held"
  | "mission_done"
  | "no_other_mission"
  | "no_break"
  | "repair_recent"
  | "week_covered"
  | "insufficient_balance"
  | "not_mutual"
  | "blocked"
  | "recipient_unavailable"
  | "recipient_not_found"
  | "cannot_gift_self"
  | "gift_not_allowed"
  | "gift_limit"
  | "already_owned"
  | "recipient_owns"
  | "sale_ended"
  | "frame_not_owned"
  | "invalid_position"
  | "unknown_item"
  | "invalid_request_key"
  | "request_key_reused"
  | "purchase_isolation";

/** One item in `GET /api/v1/shop`, with the reader's place in it. */
export type ShopItem = {
  slug: ShopItemSlug;
  /** Spent (a protection, a swap, a repair) or owned for good (a frame). */
  kind: "consumable" | "frame";
  mineral: MineralKind;
  price: number;
  /** How many bought and not spent may be held; null for what is used at once. */
  hold_max: number | null;
  /** How many the reader holds now. */
  held: number;
  /** Null when the reader may buy it now. */
  reason: ShopReason | null;
  /** When a reason lifts on its own (a new account, the last repair). */
  available_at: string | null;
  /** Whether it can be given to somebody else: every item, since 0165. */
  giftable: boolean;
  /**
   * Where it is bought: the shop, for every item since 0165 (a swap or a
   * repair bought here is held and used from the Missões page).
   */
  bought_in: "shop" | "missions";
  /** When a seasonal item leaves the shop; null while it is always sold. */
  sold_until: string | null;
};

/** Whose avatar the frames are drawn around in the shop's previews. */
export type ShopWearer = {
  username: string;
  display_name: string | null;
  avatar_url: string | null;
};

export type ShopAnswer = {
  items: ShopItem[];
  /** The reader's minerals; null for a visitor. */
  balance: MineralHolding[] | null;
  /**
   * The item the shop features this São Paulo week (Monday to Sunday), the
   * same for everybody, and when the week ends.
   */
  featured: { item: ShopItemSlug; ends_at: string };
  /** The frame the reader wears; null for none or a visitor. */
  equipped_frame: FrameSlug | null;
  /** The reader, for the frames' previews; null for a visitor. */
  wearer: ShopWearer | null;
};

export type ShopPerson = { username: string; display_name: string | null };

/** The inventory's categories (`/shop/inventory`); cosmetics are frames. */
export const SHOP_CATEGORIES = [
  "protections",
  "repairs",
  "rerolls",
  "cosmetics",
] as const;
export type ShopCategory = (typeof SHOP_CATEGORIES)[number];

/**
 * The inventory's states. A gift received is a protection (held or spent)
 * or a frame (owned).
 */
export const INVENTORY_STATES = [
  "available",
  "used",
  "gift_received",
  "gift_sent",
] as const;
export type InventoryState = (typeof INVENTORY_STATES)[number];

export const INVENTORY_SORTS = ["recent", "name"] as const;
export type InventorySort = (typeof INVENTORY_SORTS)[number];

/** The items each category holds. */
export const CATEGORY_ITEMS: Record<ShopCategory, readonly ShopItemSlug[]> = {
  protections: ["streak-protection"],
  repairs: ["streak-repair"],
  rerolls: ["mission-reroll"],
  cosmetics: FRAME_ITEMS,
};

/** One thing in the reader's inventory. */
export type ShopInventoryEntry = {
  id: string;
  item: ShopItemSlug;
  category: ShopCategory;
  /** Held (a frame: owned), spent, or given to somebody else. */
  state: "available" | "used" | "gift_sent";
  /** Bought by the reader, or received as a gift. */
  source: "bought" | "gift";
  /** When it was bought or received. */
  acquired_at: string;
  /** Who gave it (a gift received) or who received it (a gift sent). */
  person: ShopPerson | null;
  /** The mission day it acted on: the day covered, repaired or swapped. */
  used_on: string | null;
  /** What the reader paid; null for a gift received. */
  paid: { mineral: MineralKind; price: number } | null;
  /** For a repair: how long the streak it restored was. */
  restored: number | null;
  /** For a swap: the mission swapped out and the one swapped in. */
  reroll: { from: string; to: string } | null;
};

export type InventoryCounts = Record<
  "all" | ShopCategory | InventoryState,
  number
>;

export type ShopInventoryAnswer = {
  /** Protections held against their ceilings, and today's swap. */
  summary: {
    protections: {
      earned: { held: number; max: number };
      bought: { held: number; max: number };
    };
    reroll_used_today: boolean;
  };
  /** How many things fall under each category and state, unfiltered. */
  counts: InventoryCounts;
  entries: ShopInventoryEntry[];
  /** The frame the reader wears; null for none. */
  equipped_frame: FrameSlug | null;
  /** The reader, for the frames drawn in the list. */
  wearer: ShopWearer | null;
};

/** What a purchase answers. */
export type ShopReceipt = {
  purchase_id: string;
  item: ShopItemSlug;
  /** The same request_key again: the purchase already made, nothing paid. */
  replayed: boolean;
  /** The recipient's username, for a gift. */
  gift_to: string | null;
  /** On /missions: a swap or a repair held was spent instead of bought. */
  used_held?: boolean;
};

/** A swap or a repair held, from `public.my_held_shop_items`. */
export type HeldItem = {
  held: number;
  max: number;
  /** Why one held cannot be used now (`reroll_used`, `no_break`...); null when it can. */
  use_reason: ShopReason | null;
  use_available_at: string | null;
};
