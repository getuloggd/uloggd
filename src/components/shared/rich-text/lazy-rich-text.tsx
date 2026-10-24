"use client";

import { use, useEffect, useState } from "react";
import { cn } from "@/shared/utils/utils";
import { richTextClass } from "./rich-text-class";
import type { RichTextProps } from "./rich-text";

type Renderer = typeof import("./rich-text");

let renderer: Renderer | null = null;
let loading: Promise<Renderer> | null = null;

/**
 * The renderer's chunk (react-markdown, the compact reading, the sanitizer),
 * once for the page. A surface that draws texts it fetched itself waits for
 * this with its data, and one that will draw texts later (a first comment, a
 * case opened from the queue) starts it when it mounts, so a text never
 * appears before its renderer. A download that failed is asked for again
 * by the next caller.
 */
export function loadRichText() {
  loading ??= import("./rich-text").then(
    (module) => (renderer = module),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

// The server draws every text in full and its bundle holds the renderer
// anyway: loaded as the module is read, so a request does not wait for it.
if (typeof window === "undefined") loadRichText().catch(() => {});

/**
 * `RichText` for client components, without the renderer in the route's
 * first load (docs/architecture/rich-text.md, section 6, "`RichText`, loading").
 *
 * The server draws the text in full. In the browser the renderer is a chunk
 * of its own: until it arrives, this draws the same `div` with its inner
 * HTML left to whatever is already there, which React never hydrates or
 * rewrites, so the server's drawing stays on the page untouched (no raw
 * Markdown, no shift) and no Suspense boundary is left waiting, which an
 * update from above (the staff context, on every page) would have switched
 * to its fallback. When the chunk arrives the real text takes the `div`'s
 * place in one commit, and with it the spoilers' buttons and the mentions'
 * client links. A text mounted later on the client is drawn at once when
 * the chunk is already there, which `loadRichText` makes sure of.
 */
export function RichText({
  text,
  dialect,
  lang,
  showSpoilers,
  className,
  ...props
}: RichTextProps) {
  const [loaded, setLoaded] = useState(renderer);
  useEffect(() => {
    // Without the chunk the server's drawing simply stays.
    if (!loaded) loadRichText().then(setLoaded, () => {});
  }, [loaded]);
  const drawn =
    typeof window === "undefined" ? (renderer ?? use(loadRichText())) : loaded;
  if (drawn)
    return (
      <drawn.RichText
        {...props}
        text={text}
        dialect={dialect}
        lang={lang}
        showSpoilers={showSpoilers}
        className={className}
      />
    );
  if (!text.trim()) return null;
  return (
    <div
      {...props}
      className={cn(richTextClass, className)}
      dangerouslySetInnerHTML={{ __html: "" }}
      suppressHydrationWarning
    />
  );
}
