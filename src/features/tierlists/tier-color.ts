/** The 12 tier colours the editor offers, matching the seeded defaults. */
export const TIER_COLORS = [
  "#e35d6a",
  "#f0883e",
  "#e3b341",
  "#57ab5a",
  "#539bf5",
  "#6cb6ff",
  "#986ee2",
  "#c297ff",
  "#ec6cb9",
  "#768390",
  "#39c5cf",
  "#a2d2fb",
] as const;

/**
 * Longest a tier label may be: what the database keeps (`save_tierlist`
 * cuts at 30), so the editor never stops short of it. At 24 it cut
 * "Larguei no meio do caminho" while it was typed.
 */
export const TIER_LABEL_MAX = 30;

/** WCAG relative luminance of a 0-255 sRGB colour. */
function luminance(r: number, g: number, b: number) {
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The near-black ink's luminance (#0b0a0d). */
const DARK_INK = luminance(0x0b, 0x0a, 0x0d);

/**
 * Black or white for a label sitting on `hex`: whichever has the higher
 * contrast ratio against it. A cut on perceived brightness (Rec. 601 luma
 * at 0.6) put white on five of the twelve presets, the green and the blue
 * at 2.85:1, where black holds 5.1:1 to 6.9:1; by the ratio every preset
 * takes black, at 5.1:1 or more, and a dark colour an author mixes takes
 * white.
 */
export function readableInk(hex: string): "#0b0a0d" | "#ffffff" {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return "#ffffff";
  const value = parseInt(match[1], 16);
  const fill = luminance((value >> 16) & 255, (value >> 8) & 255, value & 255);
  const onWhite = 1.05 / (fill + 0.05);
  const onDark = (fill + 0.05) / (DARK_INK + 0.05);
  return onDark >= onWhite ? "#0b0a0d" : "#ffffff";
}
