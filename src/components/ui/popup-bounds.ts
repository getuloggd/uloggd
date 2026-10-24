import { cn } from "@/shared/utils/utils";

/**
 * How tall a popup may be: never taller than the room between what opened
 * it and the window's edge, and what does not fit scrolls inside it.
 *
 * Base UI measures that room for every placement and sets it on the
 * positioner as `--available-height`, but a variable is not a limit: a
 * select's list or a menu took its whole height anyway, so the report
 * dialog's ten reasons and the copy dialog's seventeen stores ran past the
 * bottom of the window, the last ones out of reach (2026-10-20). The limit
 * sits on the positioner, which no caller styles, so no caller's class can
 * take it away and a popup's own cap (a select's `max-h-[min(60dvh,360px)]`)
 * still applies under it; the column lets the popup shrink to it.
 *
 * Plain functions in a plain module: the select, the menu and the popover
 * share them, and a test reads them.
 */
export const popupPositionerClass = (className?: string) =>
  cn("flex max-h-(--available-height) flex-col", className);

/**
 * The popup's half: it scrolls what does not fit, in the site's thin
 * scrollbar, and a swipe that reaches its end stops there instead of moving
 * the page or the dialog behind. An option the keyboard brings into view
 * keeps the panel's 5px above or below it. A short popup has nothing to
 * scroll, so it looks as it always did.
 */
export const popupScrollClass = (className?: string) =>
  cn(
    "min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain scroll-py-1.25",
    // Chromium and Safari draw the bar from these: a 4px rounded thumb in
    // the line's colour on no track, and no arrow buttons, which a thin
    // standard bar still drew at both ends on Windows (2026-10-24). They
    // stop applying in a browser that also has the standard properties
    // set, so those go only where the webkit bar does not exist (Firefox).
    "[&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-track]:bg-transparent",
    "[&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:border-2 [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:bg-(--shell-line-strong) [&::-webkit-scrollbar-thumb]:bg-clip-padding",
    "supports-[not_selector(::-webkit-scrollbar)]:[scrollbar-color:var(--shell-line-strong)_transparent] supports-[not_selector(::-webkit-scrollbar)]:[scrollbar-width:thin]",
    className,
  );

// Base UI takes a className or a function of the state; the wrappers pass
// either on with the popup's classes in front of the caller's.
type ClassName<State> = string | ((state: State) => string | undefined);

export function withPopupScroll<State>(
  className: ClassName<State> | undefined,
): ClassName<State> {
  return typeof className === "function"
    ? (state: State) => popupScrollClass(className(state))
    : popupScrollClass(className);
}
