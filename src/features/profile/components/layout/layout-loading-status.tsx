"use client";

import { useEffect, useRef, useState } from "react";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";

/** A block still waiting for its data: the renderer's Suspense fallback. */
const BUSY_BLOCK = '[data-layout-block][aria-busy="true"]';

/**
 * The profile's one loading announcement.
 *
 * Every block that reads data waits behind its own Suspense boundary, so a
 * default profile has three or four placeholders on screen at once. Each one
 * used to be its own `role="status"`, and a screen reader heard "Carregando"
 * three or four times over. The placeholders now say nothing; this says it
 * once for the whole layout, for as long as any block is still busy, and goes
 * quiet when the last one has arrived.
 *
 * It watches the layout it sits in rather than being told, because the
 * blocks resolve on the server's stream: React swaps each fallback for its
 * content in the DOM, and nothing on the client is called when it does.
 * Empty on the server and on the first client render, so hydration matches;
 * the region is in the page before its text is, which is what makes the text
 * announced at all.
 */
export function LayoutLoadingStatus({ lang }: { lang: UiLang }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const layout = ref.current?.closest("[data-profile-layout]");
    if (!layout) return;
    const read = () => setBusy(layout.querySelector(BUSY_BLOCK) !== null);
    read();
    const watcher = new MutationObserver(read);
    watcher.observe(layout, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-busy"],
    });
    return () => watcher.disconnect();
  }, []);

  return (
    <p ref={ref} role="status" className="sr-only">
      {busy ? uiText(lang).loading : ""}
    </p>
  );
}
