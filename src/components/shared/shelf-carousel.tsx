"use client";

import {
  Children,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { UiLang } from "@/shared/i18n/ui-text";
import { useStill } from "@/shared/hooks/use-still";

/** How long the drift keeps out of the way after somebody moves the shelf. */
const MANUAL_HOLD_MS = 2500;
/** Pixels per millisecond: the cadence every auto shelf on the site shares. */
const DRIFT_SPEED = 0.04;

/**
 * A horizontal shelf of cards, dragged like every other strip on the site.
 *
 * An auto shelf drifts forever in one direction. When the first card has
 * gone past the left edge it is moved to the end of the row and the position
 * steps back by its width, so the strip never runs out and never jumps. The
 * cards are keyed elements, so React moves the same DOM node with its state:
 * a card that was liked is still liked when it comes round again. (Drawing
 * the row twice did the same visually but gave every card a stale twin.)
 *
 * It used to run to the end, turn around and come back, and on most screens
 * it did not move at all: the drift added a fraction of a pixel to
 * `scrollLeft` each frame and the browser rounded it away. The position is
 * kept as a float here and only written out.
 *
 * No buttons: a mouse drags it, a finger or trackpad swipes it, a keyboard
 * scrolls the focused track. Dragging or focusing it pauses the drift, which
 * picks up again a moment after the hand leaves.
 */
export function ShelfCarousel({
  children,
  label,
  className = "",
  autoPlay = false,
}: {
  children: React.ReactNode;
  label: string;
  lang?: UiLang;
  className?: string;
  autoPlay?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [rotation, setRotation] = useState(0);
  const position = useRef(0);
  /** Pixels to add to the position once a rotation has been committed. */
  const pendingShift = useRef<number | null>(null);
  const lastManualMove = useRef(0);
  const focused = useRef(false);
  const drag = useRef({ pointerId: -1, x: 0, start: 0, moved: false });

  // Motion only where it is wanted: a reader who asked for less sees a still,
  // draggable shelf.
  const still = useStill();
  const drifting = autoPlay && !still;

  const items = Children.toArray(children);
  const count = items.length;
  const offset = drifting && count ? ((rotation % count) + count) % count : 0;
  const ordered = offset
    ? [...items.slice(offset), ...items.slice(0, offset)]
    : items;

  const step = (card: Element | null) => {
    const node = track.current;
    if (!node || !(card instanceof HTMLElement)) return 0;
    return (
      card.offsetWidth + (parseFloat(getComputedStyle(node).columnGap) || 0)
    );
  };

  /**
   * Moves a card across the ends when the position has passed one, and says
   * how far the position will have to move once React has reordered them.
   */
  const rotateFor = (value: number, backwards: boolean) => {
    const node = track.current;
    if (!node || !drifting || count < 2 || pendingShift.current !== null)
      return;
    if (node.scrollWidth <= node.clientWidth + 2) return;
    const first = step(node.firstElementChild);
    if (!backwards && first > 0 && value >= first) {
      pendingShift.current = -first;
      setRotation((current) => current + 1);
    } else if (backwards && value <= 0) {
      const last = step(node.lastElementChild);
      if (last <= 0) return;
      pendingShift.current = last;
      setRotation((current) => current - 1);
    }
  };

  // After a reorder, before paint: shift by the card that moved, so nothing
  // on screen changes place.
  useLayoutEffect(() => {
    const node = track.current;
    const shift = pendingShift.current;
    if (!node || shift === null) return;
    pendingShift.current = null;
    position.current += shift;
    drag.current.start += shift;
    node.scrollLeft = position.current;
  }, [rotation]);

  useEffect(() => {
    if (!drifting) return;
    const node = track.current;
    if (!node) return;
    position.current = node.scrollLeft;
    let frame = 0;
    let previous = 0;
    const tick = (time: number) => {
      const elapsed = previous ? Math.min(time - previous, 40) : 0;
      previous = time;
      const idle =
        !document.hidden &&
        !focused.current &&
        drag.current.pointerId === -1 &&
        time - lastManualMove.current > MANUAL_HOLD_MS;
      if (idle && node.scrollWidth > node.clientWidth + 2) {
        position.current += elapsed * DRIFT_SPEED;
        node.scrollLeft = position.current;
        rotateFor(position.current, false);
      } else if (drag.current.pointerId === -1) {
        // Somebody else moved it (a swipe, a wheel): continue from there.
        position.current = node.scrollLeft;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // `rotateFor` reads refs and the item count; the loop restarts with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drifting, count]);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    lastManualMove.current = performance.now();
    if (!event.isPrimary || event.button !== 0 || event.pointerType !== "mouse")
      return;
    const node = track.current;
    if (!node) return;
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      start: node.scrollLeft,
      moved: false,
    };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const node = track.current;
    if (!node || drag.current.pointerId !== event.pointerId) return;
    const distance = event.clientX - drag.current.x;
    // Captured only once it is clearly a drag, so a plain click still reaches
    // the card it landed on.
    if (Math.abs(distance) > 4 && !drag.current.moved) {
      drag.current.moved = true;
      setDragging(true);
      node.setPointerCapture(event.pointerId);
    }
    if (!drag.current.moved) return;
    event.preventDefault();
    lastManualMove.current = performance.now();
    const next = drag.current.start - distance;
    const backwards = next < position.current;
    position.current = next;
    node.scrollLeft = next;
    rotateFor(next, backwards);
  }

  function finish(event: ReactPointerEvent<HTMLDivElement>) {
    if (drag.current.pointerId !== event.pointerId) return;
    drag.current.pointerId = -1;
    setDragging(false);
    lastManualMove.current = performance.now();
    const node = track.current;
    if (node?.hasPointerCapture(event.pointerId))
      node.releasePointerCapture(event.pointerId);
  }

  /** A drag that ends on a link is a drag, not a click on that link. */
  function swallowDraggedClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (!drag.current.moved) return;
    event.preventDefault();
    event.stopPropagation();
    drag.current.moved = false;
  }

  return (
    <div
      className={`shelf-carousel ${className}`}
      data-autoplay={autoPlay || undefined}
      data-drifting={drifting || undefined}
      data-dragging={dragging || undefined}
    >
      <div
        ref={track}
        className="shelf-carousel-track"
        role="group"
        aria-label={label}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onPointerLeave={finish}
        onClickCapture={swallowDraggedClick}
        onDragStart={(event) => event.preventDefault()}
        onWheel={() => {
          lastManualMove.current = performance.now();
        }}
        onTouchStart={() => {
          lastManualMove.current = performance.now();
        }}
        onFocus={() => {
          focused.current = true;
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            focused.current = false;
        }}
      >
        {ordered}
      </div>
    </div>
  );
}
