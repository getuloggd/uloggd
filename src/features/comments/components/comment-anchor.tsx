"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { commentAnchorTarget } from "@/features/comments/comment-anchors";

/** Fired when a link already pointing at the current hash is clicked again. */
export const COMMENT_REVEAL_EVENT = "uloggd:reveal-comment";

/** A slow page still draws its conversation inside this; past it, it is not coming. */
const WAIT_FOR_TARGET = 15_000;
/** How long the page stays still, with nothing above the target still loading, before the hold lets go. */
const SETTLE = 1_400;
/** The longest the target is held, whatever is still loading above it. */
const HOLD_AT_MOST = 10_000;

/**
 * The reader taking over the scroll: a wheel, a finger moving the page, a
 * key. A tap is not one (a cookie notice dismissed while the page loads), so
 * a press counts only on the window's scrollbar (`onScrollbar`).
 */
const TAKEN = ["wheel", "touchmove", "keydown"] as const;

/** A press on the window's scrollbar lands on the root element itself. */
const onScrollbar = (event: PointerEvent) =>
  event.target === document.documentElement;

/** In the layout: not inside a hidden streamed copy or anything else not drawn. */
const drawn = (element: Element) => element.getClientRects().length > 0;

/**
 * The element named `id` that is drawn. A page streamed in by the server
 * arrives in a hidden copy first and React moves it into place afterwards,
 * so for a moment the id can be in the document and not on the screen.
 */
function findDrawn(id: string) {
  for (const element of document.querySelectorAll<HTMLElement>(`[id="${id}"]`))
    if (drawn(element)) return element;
  return null;
}

/**
 * Whether part of the page above `target` is still a placeholder: a skeleton
 * (`skeleton-block`, which every skeleton is drawn with) or a region marked
 * busy. Whatever replaces it will move the target.
 */
function loadingAbove(target: HTMLElement) {
  const page = target.closest("main") ?? document.body;
  for (const element of page.querySelectorAll(
    '.skeleton-block, [aria-busy="true"]',
  )) {
    if (element.contains(target) || !drawn(element)) continue;
    if (
      target.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING
    )
      return true;
  }
  return false;
}

/**
 * Takes the reader to the conversation the URL's hash names: a thread's
 * heading (`#content-comments-title`, which every card's comment button
 * links to, or `#profile-comments-title`) or one comment (`#comment-<id>`,
 * from notifications, reports and "Copiar link").
 *
 * The browser and the router cannot do it on their own. Following a link,
 * the route's skeleton is drawn first, and the router, not finding the
 * target in it, drops the hash for good: the page then opened at the top.
 * Loading the address directly, the page arrives in a hidden copy that
 * React reveals a moment later, and the parts streamed in after it (a tier
 * list's board, a list's games, a list's statistics) land above the thread
 * and push it away. A comment is later still: threads are fetched after the
 * page mounts.
 *
 * So this waits for the target to be drawn, puts it in place (a heading
 * under the sticky header, by its `scroll-mt-24`; a comment mid-window) and
 * holds it there while the page above it fills in: until nothing above it
 * is a placeholder and the layout has stayed still for a beat, or the
 * reader scrolls or types. The reader scrolling while it still waits for the
 * target ends the wait as well. A back or forward step, or a reload, is
 * left alone: the browser puts the reader back where they were.
 */
export function CommentAnchor() {
  const pathname = usePathname();
  // The address a back or forward step, or a reload, arrived at. Its hash is
  // where the reader once went, not a request to go there again.
  const traversedTo = useRef<string | null>(null);

  useEffect(() => {
    const [entry] = performance.getEntriesByType("navigation");
    const type = (entry as PerformanceNavigationTiming | undefined)?.type;
    if (type === "back_forward" || type === "reload")
      traversedTo.current = window.location.href;
    const remember = () => {
      traversedTo.current = window.location.href;
    };
    window.addEventListener("popstate", remember);
    return () => window.removeEventListener("popstate", remember);
  }, []);

  useEffect(() => {
    const disposers: (() => void)[] = [];
    const dispose = () => {
      while (disposers.length) disposers.pop()?.();
    };

    function hold(id: string, found: HTMLElement, comment: boolean) {
      let target = found;
      // Instant, whatever the page's smooth scrolling says: a smooth scroll
      // overtaken by content loading above it simply stops wherever it got
      // to, and none of this is motion the reader asked for.
      const align = () =>
        target.scrollIntoView({
          block: comment ? "center" : "start",
          behavior: "instant",
        });
      align();
      if (comment) {
        target.focus({ preventScroll: true });
        target.dataset.highlight = "true";
        // The mark is not on a timer: it lives as long as the URL points
        // here, so scrolling through the rest of the thread and coming back
        // still shows which comment was linked. Only a new target or
        // leaving clears it.
        const marked = target;
        disposers.push(() => {
          delete marked.dataset.highlight;
        });
      }

      let frame = 0;
      let settleTimer = 0;
      const settle = () => {
        window.clearTimeout(settleTimer);
        settleTimer = window.setTimeout(
          () =>
            target.isConnected && loadingAbove(target) ? settle() : release(),
          SETTLE,
        );
      };
      // Content swapped in, an image or a section growing: put the target
      // back, once a frame at most.
      const moved = () => {
        if (frame) return;
        frame = window.requestAnimationFrame(() => {
          frame = 0;
          if (!target.isConnected) {
            const again = findDrawn(id);
            if (!again) return;
            target = again;
          }
          align();
          settle();
        });
      };
      const swaps = new MutationObserver(moved);
      swaps.observe(document.body, { childList: true, subtree: true });
      const sizes = new ResizeObserver(moved);
      sizes.observe(target.closest("main") ?? document.body);
      const limit = window.setTimeout(() => release(), HOLD_AT_MOST);
      const pressed = (event: PointerEvent) => {
        if (onScrollbar(event)) release();
      };
      function release() {
        swaps.disconnect();
        sizes.disconnect();
        window.cancelAnimationFrame(frame);
        window.clearTimeout(settleTimer);
        window.clearTimeout(limit);
        for (const type of TAKEN) window.removeEventListener(type, release);
        window.removeEventListener("pointerdown", pressed);
      }
      // The reader taking over ends the hold at once.
      for (const type of TAKEN)
        window.addEventListener(type, release, { passive: true });
      window.addEventListener("pointerdown", pressed, { passive: true });
      settle();
      disposers.push(release);
    }

    function run(event?: Event) {
      dispose();
      const href = window.location.href;
      // A notification pressed again asks for its comment whatever brought
      // the reader to this address.
      if (event?.type !== COMMENT_REVEAL_EVENT && href === traversedTo.current)
        return;
      traversedTo.current = null;
      const target = commentAnchorTarget(window.location.hash);
      if (!target) return;
      const existing = findDrawn(target.id);
      if (existing) {
        hold(target.id, existing, target.comment);
        return;
      }
      let frame = 0;
      const look = () => {
        if (frame) return;
        frame = window.requestAnimationFrame(() => {
          frame = 0;
          const found = findDrawn(target.id);
          if (!found) return;
          stop();
          hold(target.id, found, target.comment);
        });
      };
      // Added to the page, or a hidden part of it shown.
      const observer = new MutationObserver(look);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden", "style"],
      });
      const giveUp = window.setTimeout(() => stop(), WAIT_FOR_TARGET);
      // The reader scrolling on before the target arrives has chosen where
      // to be: the wait ends, and nothing jumps when the thread comes.
      const pressed = (event: PointerEvent) => {
        if (onScrollbar(event)) stop();
      };
      function stop() {
        observer.disconnect();
        window.cancelAnimationFrame(frame);
        window.clearTimeout(giveUp);
        for (const type of TAKEN) window.removeEventListener(type, stop);
        window.removeEventListener("pointerdown", pressed);
      }
      for (const type of TAKEN)
        window.addEventListener(type, stop, { passive: true });
      window.addEventListener("pointerdown", pressed, { passive: true });
      disposers.push(stop);
    }

    run();
    window.addEventListener("hashchange", run);
    window.addEventListener(COMMENT_REVEAL_EVENT, run);
    return () => {
      window.removeEventListener("hashchange", run);
      window.removeEventListener(COMMENT_REVEAL_EVENT, run);
      dispose();
    };
  }, [pathname]);

  return null;
}
