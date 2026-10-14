"use client";

import { useEffect } from "react";

/** Guards mounted right now; a Strict Mode remount passes through zero. */
let mounted = 0;

/**
 * Keeps a player document from being left by a client-side navigation
 * (`arcade.md` 4.1).
 *
 * The document's `frame-src` was built for one game. A soft navigation away
 * would carry that policy to the next page, and one back in would carry
 * another page's policy to the player. The player pages themselves link out
 * with plain anchors, but the root layout still renders components that can
 * navigate (the cookie notice, the context menu, the install prompt), so:
 *
 * - every click on a same-origin link is turned into `location.assign`, in
 *   the capture phase, before Next's own handler sees it;
 * - if this layout unmounts because a client navigation happened anyway, the
 *   new address is reloaded, so the next page gets its own document.
 *
 * Renders nothing.
 */
export function PlayerDocumentGuard() {
  useEffect(() => {
    mounted += 1;
    const path = window.location.pathname;

    function onClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.hasAttribute("download")) return;
      // A new tab is a new document of its own.
      const target = anchor.getAttribute("target");
      if (target && target !== "_self") return;
      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      event.preventDefault();
      event.stopPropagation();
      window.location.assign(url.href);
    }

    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      mounted -= 1;
      // After the commit that unmounted it: a remount in the same pass (Strict
      // Mode, a layout key change) brings the count back first, and an address
      // that did not change means nothing navigated.
      window.setTimeout(() => {
        if (mounted === 0 && window.location.pathname !== path)
          window.location.reload();
      }, 0);
    };
  }, []);

  return null;
}
