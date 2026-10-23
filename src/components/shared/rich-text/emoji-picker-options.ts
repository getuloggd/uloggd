import type { UiLang } from "@/shared/i18n/ui-text";
import { iconId, twemojiSrc } from "@/shared/text/emoji-match";

/*
 * What the emoji picker (`emoji-picker.tsx`) asks of the page, as plain
 * functions: the button imports this without loading the picker, and the
 * tests run it in Node (docs/architecture/rich-text.md, section 4).
 */

/** emoji-mart's two looks. */
export type PickerTheme = "light" | "dark";

/** The site's themes drawn on dark surfaces. */
const DARK_THEMES = new Set(["gray", "dark", "onyx"]);

/** emoji-mart's look for the site's theme (`data-theme` on the root). */
export function pickerTheme(theme: string | null | undefined): PickerTheme {
  return theme && DARK_THEMES.has(theme) ? "dark" : "light";
}

/** emoji-mart's locales for the site's: its Portuguese is `pt`. */
export type PickerLocale = "pt" | "en" | "es";

export function pickerLocale(lang: UiLang): PickerLocale {
  return lang === "pt-BR" ? "pt" : lang;
}

/**
 * The Twemoji 17 sheet the grid is drawn from (built by
 * `scripts/maintenance/build-emoji-sheet.mjs`): cells of 32 pixels on a
 * screen at 1x, 64 on any denser one, where the 24 CSS pixels an emoji is
 * drawn at are 30 device pixels or more.
 */
export function emojiSheetUrl(devicePixelRatio: number) {
  return `/emoji/twemoji-17-${devicePixelRatio > 1 ? 64 : 32}.webp`;
}

/**
 * emoji-mart's `getImageURL(set, unified)`, for an emoji drawn alone: the
 * page's own Twemoji SVG, named by the page's rule (`iconId`), so the
 * picker and the text never draw one emoji two ways.
 */
export function emojiImageUrl(unified: string) {
  const native = String.fromCodePoint(
    ...unified.split("-").map((hex) => Number.parseInt(hex, 16)),
  );
  return twemojiSrc(iconId(native));
}

const channel = (value: string, scale: number) => {
  const number = Number.parseFloat(value);
  if (!Number.isFinite(number)) return null;
  const byte = Math.round(
    value.endsWith("%") ? (number / 100) * 255 : number * scale,
  );
  return Math.min(255, Math.max(0, byte));
};

/**
 * A colour as emoji-mart's `--rgb-*` properties take it, "r, g, b" (its
 * stylesheet writes `rgba(var(--em-rgb-color), .65)`), or null for a colour
 * it cannot read. The alpha is dropped: the picker's own translucent steps
 * are built over these.
 *
 * Reads hex and what browsers compute a colour to: `rgb()`/`rgba()`, with
 * commas or spaces, and `color(srgb r g b)`, which a mix computes to.
 */
export function rgbTriplet(color: string): string | null {
  const value = color.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value);
  if (hex) {
    const digits =
      hex[1].length <= 4
        ? [...hex[1].slice(0, 3)].map((digit) => digit + digit)
        : [hex[1].slice(0, 2), hex[1].slice(2, 4), hex[1].slice(4, 6)];
    return digits.map((pair) => Number.parseInt(pair, 16)).join(", ");
  }
  const functional = /^(rgba?|color)\((.*)\)$/.exec(value);
  if (!functional) return null;
  let parts = functional[2]
    .split("/")[0]
    .split(/[\s,]+/)
    .filter(Boolean);
  let scale = 1;
  if (functional[1] === "color") {
    if (parts[0] !== "srgb") return null;
    parts = parts.slice(1);
    scale = 255;
  }
  if (parts.length < 3) return null;
  const rgb = parts.slice(0, 3).map((part) => channel(part, scale));
  return rgb.every((byte) => byte !== null) ? rgb.join(", ") : null;
}

/** emoji-mart's button for each emoji, and the room beside its rows. */
const EMOJI_BUTTON = 36;
const PICKER_GUTTERS = 12 + 16;
/** What a popup leaves of the window: 12 px each side, and its 1 px edges. */
const POPUP_MARGIN = 24 + 2;

/**
 * How many emoji a row holds: as many as fit the window beside a popup's
 * margins, nine (emoji-mart's own) at most, six at least. A 320 px phone
 * gets seven, 360 px eight.
 */
export function pickerPerLine(viewportWidth: number) {
  const fit = Math.floor(
    (viewportWidth - POPUP_MARGIN - PICKER_GUTTERS) / EMOJI_BUTTON,
  );
  return Math.min(9, Math.max(6, fit));
}

/** The picker's width for `perLine` emoji, as emoji-mart lays it out. */
export function pickerWidth(perLine: number) {
  return perLine * EMOJI_BUTTON + PICKER_GUTTERS;
}

/**
 * The picker's height, and its placeholder's: emoji-mart's 435 px, or less
 * when the popup has less room (Base UI's `--available-height`, inside the
 * popup's 1 px edges). emoji-mart keeps 230 px at the least.
 */
export const pickerHeightClass =
  "h-[min(435px,calc(var(--available-height,435px)-2px))]";
