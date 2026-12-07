import { tri, type UiLang } from "@/shared/i18n/ui-text";

/** The six minerals, in the order they are shown and drawn. */
export type MineralKind =
  "COPPER" | "IRON" | "GOLD" | "EMERALD" | "DIAMOND" | "RUBY";

/**
 * One slot in a wallet.
 *
 * `weight` is the draw weight, carried so the interface can state the odds it
 * is actually playing rather than a copy of them that goes stale.
 */
export type MineralHolding = {
  mineral: MineralKind;
  amount: number;
  weight: number;
  rank: number;
};

/** Where each mineral's picture lives, from the old uloggd's own set. */
export const MINERAL_ART: Record<MineralKind, string> = {
  COPPER: "/minerals/copper.png",
  IRON: "/minerals/iron.png",
  GOLD: "/minerals/gold.png",
  EMERALD: "/minerals/emerald.png",
  DIAMOND: "/minerals/diamond.png",
  RUBY: "/minerals/ruby.png",
};

/**
 * The colour of each mineral's art, for the tiles tinted with it (the
 * wallet's history) and the shop's tier dots. Taken from the pictures
 * themselves, so it reads as the mineral's own colour in every theme rather
 * than as one of the site's tokens.
 */
export const MINERAL_TINT: Record<MineralKind, string> = {
  COPPER: "#c8743c",
  IRON: "#9aa3ad",
  GOLD: "#f2c230",
  EMERALD: "#34b874",
  DIAMOND: "#62d4f4",
  RUBY: "#e0245e",
};

/** Shared localized name for the wallet and the mineral notice. */
export function mineralName(mineral: MineralKind, lang: UiLang) {
  const names: Record<MineralKind, [string, string, string]> = {
    COPPER: ["Cobre", "Copper", "Cobre"],
    IRON: ["Ferro", "Iron", "Hierro"],
    GOLD: ["Ouro", "Gold", "Oro"],
    EMERALD: ["Esmeralda", "Emerald", "Esmeralda"],
    DIAMOND: ["Diamante", "Diamond", "Diamante"],
    RUBY: ["Rubi", "Ruby", "Rubí"],
  };
  return tri(lang, ...names[mineral]);
}

/**
 * The odds as a percentage, from the weight the database drew with.
 *
 * Derived rather than listed, so a rate change in the migration reaches the
 * interface without a second edit. The total is passed in because a single
 * holding cannot know it.
 */
export function mineralOdds(weight: number, totalWeight: number) {
  if (totalWeight <= 0) return 0;
  return (weight / totalWeight) * 100;
}

/** Sums the draw weights, the denominator for the odds. */
export function totalWeight(holdings: MineralHolding[]) {
  return holdings.reduce((sum, holding) => sum + holding.weight, 0);
}
