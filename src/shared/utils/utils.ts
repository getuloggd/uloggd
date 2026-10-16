import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/*
 * The theme scales of src/styles/tokens.css, so tailwind-merge can tell them
 * apart. Without them `text-12` (a size) and `text-muted` (a colour) look like
 * the same group to it, and merging one drops the other. Keep in step with the
 * @theme block there.
 */
const TEXT = [
  "9",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
  "19",
  "20",
  "24",
  "28",
  "30",
];
const RADIUS = [
  "2",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
  "14",
  "16",
];
const COLOR = [
  "page",
  "canvas",
  "panel",
  "raised",
  "inset",
  "hover",
  "overlay",
  "quiet-hover",
  "skeleton",
  "fg",
  "dim",
  "muted",
  "line",
  "line-strong",
  "edge",
  "control",
  "control-hover",
  "field",
  "field-hover",
  "brand",
  "brand-bright",
  "brand-wash",
  "brand-tonal",
  "danger",
  "gold",
  "success",
  "info",
  "warning",
  "alert",
  ...["playing", "backlog", "wishlist", "liked", "completed"].flatMap(
    (state) => [state, `${state}-bg`, `${state}-soft`, `${state}-border`],
  ),
];

const twMerge = extendTailwindMerge({
  extend: {
    theme: { text: TEXT, radius: RADIUS, color: COLOR },
  },
});

/** Conditional classes first, Tailwind conflicts resolved last. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
