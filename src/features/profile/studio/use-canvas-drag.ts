"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { BlockType } from "@/features/profile/layout/layout-blocks";
import { edgeScrollDelta } from "@/shared/utils/edge-scroll";
import {
  armedDelta,
  dropTarget,
  indicatorLine,
  startEdgeArming,
  updateEdgeArming,
  type ColumnBox,
  type DropTarget,
  type EdgeArming,
} from "./studio-geometry";

/**
 * Dragging a block, or a new block from the palette, onto the canvas.
 *
 * No library: the pointer is followed on the window, the place it points to
 * is worked out from the columns' and blocks' boxes (`dropTarget`), and the
 * auto-scroll is the site's shared edge band, on both axes (at a fixed zoom
 * the canvas can be wider than its room). Moving the pointer only moves
 * two fixed elements, the ghost and the insertion line, through their style;
 * React draws once when the drag starts and once when it ends, and the
 * document changes only on the drop, through the same operation the keyboard
 * uses. Escape, a cancelled pointer or a drop outside every column leaves the
 * layout exactly as it was.
 */

export type DragPayload =
  | { kind: "block"; id: string; label: string }
  | { kind: "new"; type: BlockType; label: string };

type Session = {
  payload: DragPayload;
  x: number;
  y: number;
  /** Which edges may scroll the canvas yet, per axis (`EdgeArming`). */
  armX: EdgeArming | null;
  armY: EdgeArming | null;
  target: DropTarget | null;
  raf: number;
  frame: number;
  since: number;
  stop: () => void;
};

function measure(root: HTMLElement, exclude: string | null): ColumnBox[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>("[data-drop-column]"),
    (column) => ({
      id: column.dataset.dropColumn!,
      rect: column.getBoundingClientRect(),
      blocks: Array.from(
        column.querySelectorAll<HTMLElement>(":scope > [data-block-id]"),
      )
        .filter((block) => block.dataset.blockId !== exclude)
        .map((block) => ({
          id: block.dataset.blockId!,
          rect: block.getBoundingClientRect(),
        })),
    }),
  );
}

/**
 * The click that follows the release of a drag lands on whatever is under
 * the pointer (a section's background, the page) and would change the
 * selection the drop just made. It is the drag's, so it is taken here.
 */
function swallowNextClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    clear();
  };
  const clear = () => {
    window.removeEventListener("click", swallow, true);
    window.clearTimeout(timer);
  };
  window.addEventListener("click", swallow, true);
  const timer = window.setTimeout(clear, 400);
}

export function useCanvasDrag({
  canvasRef,
  scrollerRef,
  onDrop,
  onCancel,
}: {
  canvasRef: RefObject<HTMLElement | null>;
  scrollerRef: RefObject<HTMLElement | null>;
  onDrop: (payload: DragPayload, target: DropTarget) => void;
  onCancel: (payload: DragPayload) => void;
}) {
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const session = useRef<Session | null>(null);
  const handlers = useRef({ onDrop, onCancel });

  useEffect(() => {
    handlers.current = { onDrop, onCancel };
  }, [onDrop, onCancel]);

  const paint = useCallback(() => {
    const current = session.current;
    const canvas = canvasRef.current;
    if (!current || !canvas) return;
    const exclude =
      current.payload.kind === "block" ? current.payload.id : null;
    const columns = measure(canvas, exclude);
    const target = dropTarget(columns, current.x, current.y);
    current.target = target;
    const line = lineRef.current;
    if (line) {
      const column =
        target && columns.find((one) => one.id === target.columnId);
      if (column && target) {
        const { left, right, y } = indicatorLine(column, target);
        line.style.display = "block";
        line.style.transform = `translate3d(${left}px, ${y - 1.5}px, 0)`;
        line.style.width = `${Math.max(right - left, 24)}px`;
      } else line.style.display = "none";
    }
    const ghost = ghostRef.current;
    if (ghost) {
      ghost.style.transform = `translate3d(${current.x + 14}px, ${current.y + 14}px, 0)`;
      ghost.dataset.over = target ? "true" : "false";
    }
  }, [canvasRef]);

  /**
   * Ends the drag. `released` says how: the pointer let go (a click follows
   * at once), Escape (the click follows when the pointer lets go), or
   * something that sends no click at all.
   */
  const finish = useCallback(
    (commit: boolean, released: "up" | "later" | "none") => {
      const current = session.current;
      if (!current) return;
      if (released === "up") swallowNextClick();
      else if (released === "later")
        window.addEventListener("pointerup", swallowNextClick, {
          once: true,
          capture: true,
        });
      session.current = null;
      cancelAnimationFrame(current.raf);
      current.stop();
      if (ghostRef.current) ghostRef.current.style.display = "none";
      if (lineRef.current) lineRef.current.style.display = "none";
      setDragging(null);
      if (commit && current.target)
        handlers.current.onDrop(current.payload, current.target);
      else handlers.current.onCancel(current.payload);
    },
    [],
  );

  const start = useCallback(
    (payload: DragPayload, x: number, y: number) => {
      if (session.current) return;
      const move = (event: PointerEvent) => {
        const current = session.current;
        if (!current) return;
        current.x = event.clientX;
        current.y = event.clientY;
      };
      const up = () => finish(true, "up");
      const cancel = () => finish(false, "none");
      const key = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        // The workspace also listens for Escape (to let go of the selection);
        // this one is the drag's alone.
        event.preventDefault();
        event.stopPropagation();
        finish(false, "later");
      };
      const loop = (now: number) => {
        const current = session.current;
        if (!current) return;
        const scroller = scrollerRef.current;
        if (scroller) {
          const box = scroller.getBoundingClientRect();
          // A drag that starts in an edge band does not scroll toward that
          // edge until the pointer means it (`EdgeArming`).
          current.armY = updateEdgeArming(
            current.armY ?? startEdgeArming(y, box.top, box.bottom),
            current.y,
            box.top,
            box.bottom,
          );
          current.armX = updateEdgeArming(
            current.armX ?? startEdgeArming(x, box.left, box.right),
            current.x,
            box.left,
            box.right,
          );
          const timing = {
            heldMs: current.since ? now - current.since : 0,
            elapsedMs: current.frame ? now - current.frame : 16,
          };
          const insideX = current.x >= box.left && current.x <= box.right;
          const insideY = current.y >= box.top && current.y <= box.bottom;
          const dy = insideX
            ? armedDelta(
                edgeScrollDelta({
                  y: current.y,
                  top: box.top,
                  bottom: box.bottom,
                  ...timing,
                }),
                current.armY,
              )
            : 0;
          // Sideways only when there is somewhere to go: at "fit" the frame
          // is never wider than the canvas.
          const dx =
            insideY && scroller.scrollWidth > scroller.clientWidth
              ? armedDelta(
                  edgeScrollDelta({
                    y: current.x,
                    top: box.left,
                    bottom: box.right,
                    ...timing,
                  }),
                  current.armX,
                )
              : 0;
          current.frame = now;
          if (dx || dy) {
            current.since ||= now;
            scroller.scrollBy(dx, dy);
          } else current.since = 0;
        }
        paint();
        current.raf = requestAnimationFrame(loop);
      };
      const root = document.documentElement;
      const selecting = root.style.userSelect;
      root.style.userSelect = "none";
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
      window.addEventListener("keydown", key, true);
      window.addEventListener("blur", cancel);
      session.current = {
        payload,
        x,
        y,
        armX: null,
        armY: null,
        target: null,
        raf: 0,
        frame: 0,
        since: 0,
        stop: () => {
          root.style.userSelect = selecting;
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          window.removeEventListener("pointercancel", cancel);
          window.removeEventListener("keydown", key, true);
          window.removeEventListener("blur", cancel);
        },
      };
      const ghost = ghostRef.current;
      if (ghost) {
        const text = ghost.querySelector("[data-ghost-label]");
        if (text) text.textContent = payload.label;
        ghost.style.display = "flex";
      }
      setDragging(payload);
      session.current.raf = requestAnimationFrame(loop);
    },
    [finish, paint, scrollerRef],
  );

  // A drag never outlives the editor.
  useEffect(
    () => () => {
      const current = session.current;
      if (!current) return;
      session.current = null;
      cancelAnimationFrame(current.raf);
      current.stop();
    },
    [],
  );

  return { dragging, start, ghostRef, lineRef };
}
