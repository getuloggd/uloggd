"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
import { SpoilerCover } from "@/components/shared/spoiler-cover";
import type { UiLang } from "@/shared/i18n/ui-text";

export function ReviewMarkdownPreview({
  content,
  spoilers,
  lang,
}: {
  content: string;
  spoilers: boolean;
  lang: UiLang;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);

  const measure = useCallback(() => {
    const node = contentRef.current;
    if (!node) return;
    setOverflowing(node.scrollHeight > node.clientHeight + 1);
  }, []);

  useEffect(() => {
    const node = contentRef.current;
    if (!node) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    // Without its own cover, the preview can still sit under one: the feed
    // covers a session's note and its pictures together. Covered, it has no
    // size to measure until that cover opens.
    const outer = spoilers ? null : node.closest("details");
    const opened = () => {
      if (outer?.open) requestAnimationFrame(measure);
    };
    outer?.addEventListener("toggle", opened);
    return () => {
      observer.disconnect();
      outer?.removeEventListener("toggle", opened);
    };
  }, [measure, spoilers]);

  const preview = (
    <div
      className="review-markdown-preview"
      data-overflow={overflowing || undefined}
    >
      <div ref={contentRef} className="review-markdown-preview-content">
        <MarkdownContent content={content} lang={lang} variant="review" />
      </div>
    </div>
  );

  if (!spoilers) return preview;
  return (
    <SpoilerCover
      kind="review"
      lang={lang}
      onToggle={(event) => {
        if (event.currentTarget.open) requestAnimationFrame(measure);
      }}
    >
      {preview}
    </SpoilerCover>
  );
}
