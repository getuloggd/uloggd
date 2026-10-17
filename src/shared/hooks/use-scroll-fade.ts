"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A row that scrolls sideways says so: whichever edge has more beyond it
 * fades out over 28px, so a tab or a chip cut by the edge reads as "there is
 * more this way" instead of as a label that did not fit. The settings tab row
 * has done this since it learned to scroll; the search page's scope tabs and
 * filter chips were cut mid-word ("Listas 30") with nothing saying so.
 *
 * `watch` re-measures when the row's content changes without its box
 * resizing (a count arriving in a chip).
 */
export function useScrollFade<T extends HTMLElement>(watch?: unknown) {
  const ref = useRef<T>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  const measure = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    const start = node.scrollLeft > 1;
    const end = node.scrollLeft + node.clientWidth < node.scrollWidth - 1;
    setEdges((current) =>
      current.start === start && current.end === end ? current : { start, end },
    );
  }, []);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    measure();
    node.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    for (const child of node.children) observer.observe(child);
    return () => {
      node.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [measure, watch]);

  // Written out whole so Tailwind finds them.
  const fade = edges.start
    ? edges.end
      ? "[mask-image:linear-gradient(to_right,transparent,black_28px,black_calc(100%-28px),transparent)]"
      : "[mask-image:linear-gradient(to_right,transparent,black_28px)]"
    : edges.end
      ? "[mask-image:linear-gradient(to_right,black_calc(100%-28px),transparent)]"
      : "";
  return { ref, fade };
}
