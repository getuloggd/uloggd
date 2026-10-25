import { useEffect, type RefObject } from "react";

/**
 * Focuses `field` once the popover it opens in is drawn, without scrolling.
 *
 * `autoFocus` focused it as it mounted, while the popover still sat at the
 * page's top left, before Base UI placed it by the button that opened it,
 * and the browser scrolled the page up to it: "+" then "Carrossel de jogos"
 * in the settings' Vitrine sent the page to its top (2026-10-25), as
 * emoji-mart's own focus had from a comment field (`emoji-picker.tsx`).
 * The popover itself moves no focus (`initialFocus={false}` in the bar), so
 * the two never race.
 */
export function useFocusWhenDrawn(field: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      field.current?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(frame);
  }, [field]);
}
