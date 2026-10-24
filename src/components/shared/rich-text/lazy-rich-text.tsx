"use client";

import { use, useEffect, useState, useSyncExternalStore } from "react";
import { uiText } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { richTextClass } from "./rich-text-class";
import type { RichTextProps } from "./rich-text";

type Renderer = typeof import("./rich-text");

/**
 * Where the renderer's chunk is for a component: there (or the server's
 * drawing is on the page, which comes to the same), on its way, or failed.
 */
export type RichTextStatus = "ready" | "loading" | "failed";

let renderer: Renderer | null = null;
let loading: Promise<Renderer> | null = null;
let failed = false;
const listeners = new Set<() => void>();

function changed() {
  for (const listener of listeners) listener();
}

/**
 * The renderer's chunk (react-markdown, the compact reading, the sanitizer),
 * once for the page. A surface that draws texts it fetched itself waits for
 * this with its data, and one that will draw texts later (a first comment, a
 * case opened from the queue) starts it early. A download that failed is
 * dropped, so the next caller asks for it again, and the texts that were
 * waiting say they could not load until then.
 */
export function loadRichText() {
  if (!loading) {
    loading = import("./rich-text").then(
      (module) => {
        renderer = module;
        changed();
        return module;
      },
      (error: unknown) => {
        loading = null;
        failed = true;
        changed();
        throw error;
      },
    );
    if (failed) {
      failed = false;
      changed();
    }
  }
  return loading;
}

// The server draws every text in full and its bundle holds the renderer
// anyway: loaded as the module is read, so a request does not wait for it.
if (typeof window === "undefined") loadRichText().catch(() => {});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const browserStatus = (): RichTextStatus =>
  renderer ? "ready" : failed ? "failed" : "loading";

// The server waits for the renderer and draws every text, and a hydration
// reads what the server drew.
const serverStatus = (): RichTextStatus => "ready";

// One object for every render. React 19 writes an element's inner HTML
// again whenever this prop is another object (it compares the object, not
// its `__html`), so a fresh `{ __html: "" }` would wipe the server's drawing
// on the first render after hydration: the store's answer changing, or any
// render from above.
const serverDrawing = { __html: "" };

/**
 * The renderer's status, and whether this component was hydrated from the
 * server's drawing: its first render then read the server's answer while
 * the chunk was not there. Remembered from that render, since once the page
 * is hydrated the store answers as the browser does.
 */
function useRendererStatus() {
  const status = useSyncExternalStore(subscribe, browserStatus, serverStatus);
  const [hydrated] = useState(status === "ready" && !renderer);
  return [status, hydrated] as const;
}

/**
 * Whether a component's texts can be drawn now, for a list that would
 * otherwise show its comments with empty bodies. "ready" when the renderer
 * is there, and for a component hydrated from the server's drawing (each
 * text keeps that drawing until the renderer comes); "loading" for one drawn
 * on the client before the chunk (a page opened from a link), which shows
 * its loading state instead; "failed" when the download failed, which it
 * says, with a way to ask again (`loadRichText`).
 */
export function useRichTextStatus(): RichTextStatus {
  const [status, hydrated] = useRendererStatus();
  return hydrated ? "ready" : status;
}

/**
 * `RichText` for client components, without the renderer in the route's
 * first load (docs/architecture/rich-text.md, section 6, "`RichText`, loading").
 *
 * The server draws the text in full. In the browser the renderer is a chunk
 * of its own, and no text is drawn empty while it comes:
 *
 * - Hydrated, this draws the same `div` with its inner HTML left to whatever
 *   is already there, which React never hydrates, and never rewrites while
 *   the prop is the same object (`serverDrawing`), so the
 *   server's drawing stays on the page untouched (no raw Markdown, no shift)
 *   and no Suspense boundary is left waiting, which an update from above
 *   (the staff context, on every page) would have switched to its fallback.
 *   When the chunk arrives the real text takes the `div`'s place in one
 *   commit, and with it the spoilers' buttons and the mentions' client links.
 * - Mounted on the client, it draws at once when the chunk is there. The
 *   lists that mount texts this way wait for it first (`loadRichText` with
 *   their rows, `useRichTextStatus`); a text that comes before it all the
 *   same (a case quoted in the console) is a placeholder line until it
 *   arrives, and says it could not load if the download failed.
 *
 * Every element it draws carries `data-rich-text`, as the renderer's does,
 * so a page's scoped rules treat the server's drawing it holds, the
 * placeholder and the failure as they treat the text.
 */
export function RichText({
  text,
  dialect,
  lang,
  showSpoilers,
  className,
  ...props
}: RichTextProps) {
  const [status, hydrated] = useRendererStatus();
  // The text the server drew. An edit saved before the chunk came is not
  // that drawing, so it waits like a text mounted on the client.
  const [drawnText] = useState(text);
  useEffect(() => {
    // Without the chunk the server's drawing simply stays.
    if (!renderer) loadRichText().catch(() => {});
  }, []);
  const drawn =
    typeof window === "undefined"
      ? (renderer ?? use(loadRichText()))
      : renderer;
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
  const textClass = cn(richTextClass, className);
  if (hydrated && drawnText === text)
    return (
      <div
        key="server"
        {...props}
        data-rich-text=""
        className={textClass}
        dangerouslySetInnerHTML={serverDrawing}
        suppressHydrationWarning
      />
    );
  if (status === "failed")
    return (
      <div key="failed" {...props} data-rich-text="" className={textClass}>
        <span className="text-11 text-danger">{uiText(lang).couldNotLoad}</span>
      </div>
    );
  // A bar a line, up to three, while the chunk is on its way.
  const lines = Math.min(
    3,
    text.split("\n").filter((line) => line.trim()).length,
  );
  return (
    <div
      key="waiting"
      {...props}
      data-rich-text=""
      className={textClass}
      aria-busy="true"
    >
      <span className="grid" aria-hidden>
        {Array.from({ length: lines }, (_, index) => (
          <span key={index} className="flex h-[1lh] items-center">
            <span
              className={cn(
                "skeleton-block h-[0.7em] rounded-4",
                index === lines - 1 ? "w-3/5" : "w-full",
              )}
            />
          </span>
        ))}
      </span>
    </div>
  );
}
