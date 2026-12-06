import {
  INVENTORY_SORTS,
  INVENTORY_STATES,
  SHOP_CATEGORIES,
  SHOP_ITEMS,
  type InventorySort,
  type InventoryState,
  type ShopCategory,
  type ShopItemSlug,
} from "@/features/shop/shop-types";
import { SHOP_TEXT, say } from "@/features/shop/shop-catalogue";
import { MISSIONS } from "@/features/missions/mission-catalogue";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The inventory's filters as the page and `GET /api/v1/shop/inventory`
 * read them from a query string, and how a search and the name sort are
 * said to the database in the reader's language.
 */
export type InventoryQuery = {
  category: ShopCategory | "all";
  state: InventoryState | "all";
  sort: InventorySort;
  q: string;
};

export const INVENTORY_DEFAULTS: InventoryQuery = {
  category: "all",
  state: "all",
  sort: "recent",
  q: "",
};

function pick<T extends string>(
  list: readonly T[],
  value: string | null | undefined,
): T | null {
  return value && (list as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

/** Unknown values fall back to the defaults, as an untouched filter. */
export function readInventoryQuery(
  get: (name: string) => string | null | undefined,
): InventoryQuery {
  return {
    category: pick(SHOP_CATEGORIES, get("category")) ?? "all",
    state: pick(INVENTORY_STATES, get("state")) ?? "all",
    sort: pick(INVENTORY_SORTS, get("sort")) ?? "recent",
    q: (get("q") ?? "").trim().slice(0, 40),
  };
}

/** The query string for a filter, leaving the defaults out. */
export function inventorySearch(query: InventoryQuery, extra = {}) {
  const params = new URLSearchParams();
  if (query.category !== "all") params.set("category", query.category);
  if (query.state !== "all") params.set("state", query.state);
  if (query.sort !== "recent") params.set("sort", query.sort);
  if (query.q) params.set("q", query.q);
  for (const [key, value] of Object.entries(extra))
    if (value) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : "";
}

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** The item slugs in the reader's alphabetical order of their names. */
export function itemNameOrder(lang: UiLang): ShopItemSlug[] {
  return [...SHOP_ITEMS].sort((a, b) =>
    fold(say(lang, SHOP_TEXT[a].name)).localeCompare(
      fold(say(lang, SHOP_TEXT[b].name)),
    ),
  );
}

/**
 * A search as the database matches it: the items and missions whose name
 * holds the words in the reader's language (accents aside), and the words
 * themselves for the other person's username.
 */
export function inventorySearchTerms(lang: UiLang, q: string) {
  const words = fold(q.trim().replace(/^@/, ""));
  if (!words) return null;
  return {
    items: SHOP_ITEMS.filter((slug) =>
      fold(say(lang, SHOP_TEXT[slug].name)).includes(words),
    ),
    missions: MISSIONS.filter((mission) =>
      fold(say(lang, mission.name)).includes(words),
    ).map((mission) => mission.slug),
    user: words,
  };
}
