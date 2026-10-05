"use client";

import { useEffect } from "react";

/**
 * Keeps every skeleton's pulse on one clock.
 *
 * A page often hands one placeholder to an identical one: the route's
 * loading state gives way to the page's own Suspense fallback, a client
 * component mounts its own. Each new element started `skeleton-pulse` from
 * full opacity, so a block halfway through its fade jumped back to solid: the
 * placeholder visibly flickered before the content arrived. Anchoring each
 * pulse to the document timeline's origin puts a newly mounted block in the
 * same phase as the one it replaces, and the hand-over cannot be seen.
 */
function align(root: ParentNode) {
  const blocks =
    root instanceof Element && root.matches(".skeleton-block")
      ? [root, ...root.querySelectorAll(".skeleton-block")]
      : [...root.querySelectorAll(".skeleton-block")];
  for (const block of blocks)
    for (const animation of block.getAnimations())
      if (
        animation instanceof CSSAnimation &&
        animation.animationName === "skeleton-pulse" &&
        animation.startTime !== 0
      )
        animation.startTime = 0;
}

export function SkeletonPulseSync() {
  useEffect(() => {
    if (typeof CSSAnimation === "undefined") return;
    align(document);
    const observer = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof Element) align(node);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
