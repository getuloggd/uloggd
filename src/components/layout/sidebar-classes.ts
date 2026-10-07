import { cn } from "@/shared/utils/utils";

/*
 * The sidebar's shared pieces. In the rail (collapsed, or a window too narrow
 * for labels) rows become 48px icon buttons and every label folds away; once
 * the sidebar is ready the change animates, and before that it does not, so a
 * page never opens with the sidebar sliding into place.
 */

/** A label that folds away in the rail. */
export const RAIL_LABEL = [
  "max-w-47.5 translate-x-0 opacity-100",
  "rail:pointer-events-none rail:max-w-0 rail:-translate-x-1.5 rail:overflow-hidden rail:whitespace-nowrap rail:opacity-0",
  "sidebar-ready:[transition:max-width_var(--motion-normal)_var(--ease-out),opacity_var(--motion-instant)_var(--ease-out),transform_var(--motion-enter)_var(--ease-out)]",
].join(" ");

/** A destination in the sidebar: icon and label; the icon alone in the rail. */
export const NAV_ROW = [
  "relative flex min-h-13 w-full items-center gap-3.25 rounded-8 px-3 text-left",
  "text-13 font-[430] text-dim",
  "transition-[background-color,color] duration-(--motion-quick) ease-out",
  "hover:bg-hover hover:text-fg data-popup-open:bg-hover data-popup-open:text-fg",
  "aria-[current=page]:bg-hover aria-[current=page]:font-[650] aria-[current=page]:text-fg",
  "aria-[current=page]:[&_svg]:text-fg aria-[current=page]:[&_svg]:[stroke-width:2.5]",
  "data-active:font-[650] data-active:text-fg data-active:[&_svg]:text-fg data-active:[&_svg]:[stroke-width:2.5]",
  "rail:w-12 rail:justify-center rail:gap-0 rail:px-0",
  "sidebar-ready:[transition:width_var(--motion-normal)_var(--ease-out),padding_var(--motion-normal)_var(--ease-out),gap_var(--motion-enter)_var(--ease-out),background-color_var(--motion-quick)_var(--ease-out),color_var(--motion-quick)_var(--ease-out)]",
].join(" ");

/** A destination the reader cannot open yet: dimmed, with a lock. */
export const NAV_ROW_LOCKED =
  "cursor-not-allowed text-muted opacity-62 hover:bg-transparent hover:text-muted";

/*
 * Who is signed in, at the foot of the sidebar or the drawer. In the sidebar a
 * row with a hairline above it reaching the frame's edges, and only the avatar
 * on the rail; in the drawer a card, always whole.
 */
export function accountButtonClass(variant: "sidebar" | "drawer") {
  return variant === "drawer"
    ? "mt-auto grid min-h-15.5 w-full cursor-pointer grid-cols-[36px_1fr_auto] items-center gap-2.5 self-stretch rounded-9 border border-edge bg-raised p-3 text-left"
    : cn(
        "relative mb-4 grid min-h-15 w-full flex-none cursor-pointer grid-cols-[36px_1fr_auto] items-center gap-2.5 rounded-8 bg-transparent px-3 py-2 text-left hover:bg-hover",
        "before:pointer-events-none before:absolute before:-inset-x-3 before:-top-2.5 before:border-t before:border-line rail:before:-inset-x-2",
        "rail:mx-auto rail:flex rail:w-12 rail:justify-center rail:gap-0 rail:px-1.5",
        "sidebar-ready:[transition:width_var(--motion-normal)_var(--ease-out),margin_var(--motion-normal)_var(--ease-out),padding_var(--motion-normal)_var(--ease-out),gap_var(--motion-enter)_var(--ease-out),background-color_var(--motion-quick)_var(--ease-out),color_var(--motion-quick)_var(--ease-out)]",
      );
}

/** The sign-in prompt's icon, where an avatar would be. */
export const SIGNED_OUT_ICON =
  "grid size-9 flex-none place-items-center rounded-8 border border-control bg-inset text-dim";
