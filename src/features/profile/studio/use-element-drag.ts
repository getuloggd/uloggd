"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { CanvasElement } from "@/features/profile/layout/layout-blocks";
import { referenceLength } from "@/features/profile/components/layout/layout-grid";
import {
  clampBox,
  isLine,
  minimumSize,
  type ElementBox,
} from "@/features/profile/layout/layout-canvas";
import { edgeScrollDelta } from "@/shared/utils/edge-scroll";
import {
  elementsInRect,
  groupDelta,
  marqueeRect,
  pointInCanvas,
  resizeBox,
  rotationAfter,
  unrotateDelta,
  type ResizeHandle,
  type UnitRect,
} from "./element-geometry";
import {
  naturalSizes,
  snapRect,
  snapResize,
  unionRect,
  visualRect,
  type NaturalSize,
} from "./element-visual";
import {
  armedDelta,
  scrollWithinCanvas,
  startEdgeArming,
  updateEdgeArming,
  type EdgeArming,
  type SnapGuide,
} from "./studio-geometry";

/**
 * Dragging on a canvas: moving the selected elements, resizing one by a
 * handle, rotating one, or drawing a marquee over empty canvas.
 *
 * Like the block drag, no library and no React while the pointer moves: the
 * pointer is followed on the window, the geometry is worked out in canvas
 * units (`element-geometry.ts`, `snapBox`), and what moves is written as the
 * custom properties the renderer's classes already read (`--el-x` and the
 * rest) on the element's frame and on its selection box, so a frame costs a
 * style write. Those properties are React's too, so the values it drew are
 * noted when the press begins and put back when it ends (`holdStyles`).
 * React draws once when the drag starts and once when it ends, and the
 * document changes only on the drop, through the same operation the
 * keyboard uses; a drop that moved nothing changes nothing. Escape, a
 * cancelled pointer or the window losing focus puts everything back.
 *
 * The canvas may scroll while dragging (the site's edge band, both axes),
 * so the pointer's place in canvas units is measured against the canvas's
 * box every frame, while the press's own place is taken once, at the start:
 * what scrolled in between is travel too.
 */

export type DragMode = "move" | "resize" | "rotate" | "marquee";

/** How far a press travels before it is a move rather than a click. */
const MOVE_THRESHOLD = 3;

type Nodes = { frame: HTMLElement | null; chrome: HTMLElement | null };

type Base = {
  sectionId: string;
  canvas: HTMLElement;
  aspect: number;
  startX: number;
  startY: number;
  /** Where the press was in canvas units, taken once: a scroll since moves the canvas, not it. */
  origin: { x: number; y: number };
  x: number;
  y: number;
  shift: boolean;
  alt: boolean;
  armX: EdgeArming | null;
  armY: EdgeArming | null;
  raf: number;
  frame: number;
  since: number;
  stop: () => void;
  /** Puts back the styles the drag wrote over (`holdStyles`). */
  restore: () => void;
  guides: { x: HTMLElement | null; y: HTMLElement | null };
};

type Session = Base &
  (
    | {
        mode: "move";
        ids: string[];
        boxes: Map<string, ElementBox>;
        /** What the moving elements draw, together, before the move. */
        drawn: UnitRect;
        /** What the others draw: the lines a move snaps to. */
        others: UnitRect[];
        nodes: Map<string, Nodes>;
        /** The delta the last frame drew, so the drop lands where it showed. */
        delta: { dx: number; dy: number };
        moved: boolean;
      }
    | {
        mode: "resize";
        id: string;
        handle: ResizeHandle;
        box: ElementBox;
        rotation: number;
        /** A picture's own size: its proportions hold unless Shift frees them. */
        picture: NaturalSize | null;
        /** A text, a block or a line, whose height follows its content: the ratio is never kept. */
        hugged: boolean;
        min: number;
        others: UnitRect[];
        nodes: Nodes;
        result: ElementBox;
        moved: boolean;
      }
    | {
        mode: "rotate";
        id: string;
        box: ElementBox;
        rotation: number;
        nodes: Nodes;
        result: number;
        moved: boolean;
      }
    | {
        mode: "marquee";
        elements: { id: string; box: ElementBox }[];
        node: HTMLElement | null;
        extend: boolean;
        result: string[];
        moved: boolean;
      }
  );

export type DragStart = {
  clientX: number;
  clientY: number;
  shiftKey: boolean;
  altKey: boolean;
};

function percent(fraction: number) {
  return `${Math.round(fraction * 100000) / 1000}%`;
}

function writeBox(nodes: Nodes, box: ElementBox, aspect: number) {
  for (const node of [nodes.frame, nodes.chrome]) {
    if (!node) continue;
    node.style.setProperty("--el-x", percent(box.x));
    node.style.setProperty("--el-y", percent(box.y / aspect));
    node.style.setProperty("--el-w", percent(box.w));
    node.style.setProperty("--el-h", percent(box.h / aspect));
    // A text or a block re-wraps at its new width while the handle moves.
    node.style.setProperty("--el-bw", referenceLength(box.w));
    node.style.setProperty("--el-bh", referenceLength(box.h));
  }
}

/** What a drag writes on an element's frame and its chrome box. */
const LIVE_PROPERTIES = [
  "--el-x",
  "--el-y",
  "--el-w",
  "--el-h",
  "--el-r",
  "--el-bw",
  "--el-bh",
];

/** What an element draws, with the picture sizes the canvas has resolved. */
function drawnOf(element: CanvasElement) {
  return visualRect(element, naturalSizes.get(element.id));
}

export type StyleLike = Pick<
  CSSStyleDeclaration,
  "getPropertyValue" | "getPropertyPriority" | "setProperty" | "removeProperty"
>;

/**
 * Takes note of the properties a drag is about to write over and returns
 * what puts them back. The values are React's: it draws them through the
 * style prop and afterwards writes only the keys whose values changed, so a
 * property the drag removed, or left at its own value, would stay that way
 * until a reload. Letting go puts back exactly what React drew; a drop that
 * changed the document then has React write the new values over them.
 */
export function holdStyles(
  styles: readonly StyleLike[],
  names: readonly string[] = LIVE_PROPERTIES,
) {
  const held = styles.map((style) =>
    names.map((name) => ({
      name,
      value: style.getPropertyValue(name),
      priority: style.getPropertyPriority(name),
    })),
  );
  return () => {
    styles.forEach((style, index) => {
      for (const { name, value, priority } of held[index]) {
        if (value) style.setProperty(name, value, priority);
        else style.removeProperty(name);
      }
    });
  };
}

function stylesOf(nodes: Iterable<Nodes>) {
  const styles: CSSStyleDeclaration[] = [];
  for (const { frame, chrome } of nodes)
    for (const node of [frame, chrome]) if (node) styles.push(node.style);
  return styles;
}

function nodesFor(canvas: HTMLElement, id: string): Nodes {
  const root = canvas.parentElement ?? canvas;
  return {
    frame: canvas.querySelector<HTMLElement>(`[data-element-id="${id}"]`),
    chrome: root.querySelector<HTMLElement>(`[data-element-chrome="${id}"]`),
  };
}

function guideNodes(canvas: HTMLElement) {
  const root = canvas.parentElement ?? canvas;
  return {
    x: root.querySelector<HTMLElement>('[data-snap-guide="x"]'),
    y: root.querySelector<HTMLElement>('[data-snap-guide="y"]'),
  };
}

function drawGuides(
  guides: Base["guides"],
  shown: readonly SnapGuide[],
  aspect: number,
) {
  for (const axis of ["x", "y"] as const) {
    const node = guides[axis];
    if (!node) continue;
    const guide = shown.find((one) => one.axis === axis);
    if (!guide) {
      node.style.display = "none";
      continue;
    }
    node.style.display = "block";
    if (axis === "x") node.style.left = percent(guide.at);
    else node.style.top = percent(guide.at / aspect);
  }
}

/**
 * The click that follows the release of a drag lands on whatever is under
 * the pointer and would change the selection the drag just made. It is the
 * drag's, so it is taken here.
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

export function useElementDrag({
  scrollerRef,
  snapping = true,
  onMove,
  onResize,
  onRotate,
  onMarquee,
}: {
  scrollerRef: RefObject<HTMLElement | null>;
  /** The snapping guides are on (the bar's toggle); Alt passes them for one drag. */
  snapping?: boolean;
  onMove: (ids: readonly string[], dx: number, dy: number) => void;
  onResize: (id: string, box: ElementBox) => void;
  onRotate: (id: string, degrees: number) => void;
  onMarquee: (sectionId: string, ids: string[], extend: boolean) => void;
}) {
  const [dragging, setDragging] = useState<DragMode | null>(null);
  const session = useRef<Session | null>(null);
  const handlers = useRef({ onMove, onResize, onRotate, onMarquee, snapping });
  useEffect(() => {
    handlers.current = { onMove, onResize, onRotate, onMarquee, snapping };
  }, [onMove, onResize, onRotate, onMarquee, snapping]);

  /** One frame: where the pointer is in canvas units, and what that does. */
  const paint = useCallback(() => {
    const current = session.current;
    if (!current) return;
    const rect = current.canvas.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    const start = current.origin;
    const now = pointInCanvas(current.x, current.y, rect);
    const travelled = Math.hypot(
      current.x - current.startX,
      current.y - current.startY,
    );
    if (!current.moved && travelled < MOVE_THRESHOLD) return;
    current.moved = true;
    const dx = now.x - start.x;
    const dy = now.y - start.y;
    switch (current.mode) {
      case "move": {
        const boxes = [...current.boxes.values()];
        let delta = groupDelta(boxes, dx, dy, current.aspect);
        let guides: SnapGuide[] = [];
        if (!current.alt && handlers.current.snapping) {
          // What the group draws, together, snaps: a single element's
          // visible edges, or a selection's outer ones.
          const snapped = snapRect(
            {
              ...current.drawn,
              x: current.drawn.x + delta.dx,
              y: current.drawn.y + delta.dy,
            },
            current.others,
            current.aspect,
          );
          guides = snapped.guides;
          delta = groupDelta(
            boxes,
            delta.dx + snapped.dx,
            delta.dy + snapped.dy,
            current.aspect,
          );
        }
        current.delta = delta;
        for (const [id, box] of current.boxes) {
          const nodes = current.nodes.get(id);
          if (nodes)
            writeBox(
              nodes,
              clampBox(
                { ...box, x: box.x + delta.dx, y: box.y + delta.dy },
                current.aspect,
              ),
              current.aspect,
            );
        }
        drawGuides(current.guides, guides, current.aspect);
        break;
      }
      case "resize": {
        const local = unrotateDelta(dx, dy, current.rotation);
        const picture = current.picture;
        const options = {
          aspect: current.aspect,
          // A picture keeps its own proportions unless Shift frees them;
          // anything else keeps its box's only with Shift; a text, a block
          // or a line never, as its height follows its content.
          keepRatio: current.hugged
            ? false
            : picture
              ? !current.shift
              : current.shift,
          ratio: picture ? picture.width / picture.height : undefined,
          fromCentre: current.alt,
          rotation: current.rotation,
          min: current.min,
        };
        let guides: SnapGuide[] = [];
        if (handlers.current.snapping) {
          const snapped = snapResize(
            current.box,
            current.handle,
            local.dx,
            local.dy,
            current.others,
            options,
          );
          current.result = snapped.box;
          guides = snapped.guides;
        } else
          current.result = resizeBox(
            current.box,
            current.handle,
            local.dx,
            local.dy,
            options,
          );
        writeBox(current.nodes, current.result, current.aspect);
        drawGuides(current.guides, guides, current.aspect);
        break;
      }
      case "rotate": {
        current.result = rotationAfter(
          current.box,
          current.rotation,
          start,
          now,
          current.shift,
        );
        for (const node of [current.nodes.frame, current.nodes.chrome])
          node?.style.setProperty("--el-r", `${current.result}deg`);
        break;
      }
      case "marquee": {
        const area = marqueeRect(start, now);
        current.result = elementsInRect(area, current.elements);
        const node = current.node;
        if (node) {
          node.style.display = "block";
          node.style.left = percent(area.x);
          node.style.top = percent(area.y / current.aspect);
          node.style.width = percent(area.w);
          node.style.height = percent(area.h / current.aspect);
        }
        for (const element of current.elements) {
          const chrome = (
            current.canvas.parentElement ?? current.canvas
          ).querySelector<HTMLElement>(`[data-element-chrome="${element.id}"]`);
          if (chrome)
            chrome.dataset.marqueed = current.result.includes(element.id)
              ? "true"
              : "false";
        }
        break;
      }
    }
  }, []);

  const finish = useCallback(
    (commit: boolean, released: "up" | "later" | "none") => {
      const current = session.current;
      if (!current) return;
      session.current = null;
      cancelAnimationFrame(current.raf);
      current.stop();
      drawGuides(current.guides, [], current.aspect);
      if (current.moved && released === "up") swallowNextClick();
      else if (current.moved && released === "later")
        window.addEventListener("pointerup", swallowNextClick, {
          once: true,
          capture: true,
        });
      // The live styles give way to what React drew; a drop that changed the
      // document has React write its new values next. A press that never
      // moved leaves the element exactly as it was.
      current.restore();
      if (current.mode === "marquee") {
        if (current.node) current.node.style.display = "none";
        for (const element of current.elements) {
          const chrome = (
            current.canvas.parentElement ?? current.canvas
          ).querySelector<HTMLElement>(`[data-element-chrome="${element.id}"]`);
          if (chrome) delete chrome.dataset.marqueed;
        }
      }
      setDragging(null);
      if (!commit || !current.moved) return;
      const { onMove, onResize, onRotate, onMarquee } = handlers.current;
      switch (current.mode) {
        case "move":
          if (current.delta.dx || current.delta.dy)
            onMove(current.ids, current.delta.dx, current.delta.dy);
          break;
        case "resize":
          onResize(current.id, current.result);
          break;
        case "rotate":
          onRotate(current.id, current.result);
          break;
        case "marquee":
          onMarquee(current.sectionId, current.result, current.extend);
          break;
      }
    },
    [],
  );

  const begin = useCallback(
    (
      start: DragStart,
      canvas: HTMLElement,
      aspect: number,
      sectionId: string,
      rest:
        | Omit<
            Extract<Session, { mode: "move" }>,
            keyof Base | "delta" | "moved"
          >
        | Omit<
            Extract<Session, { mode: "resize" }>,
            keyof Base | "result" | "moved"
          >
        | Omit<
            Extract<Session, { mode: "rotate" }>,
            keyof Base | "result" | "moved"
          >
        | Omit<
            Extract<Session, { mode: "marquee" }>,
            keyof Base | "result" | "moved"
          >,
    ) => {
      if (session.current) return;
      const move = (event: PointerEvent) => {
        const current = session.current;
        if (!current) return;
        current.x = event.clientX;
        current.y = event.clientY;
        current.shift = event.shiftKey;
        current.alt = event.altKey;
      };
      const up = () => finish(true, "up");
      const cancel = () => finish(false, "none");
      const key = (event: KeyboardEvent) => {
        if (event.key === "Shift" || event.key === "Alt") {
          const current = session.current;
          if (current) {
            current.shift = event.shiftKey || event.key === "Shift";
            current.alt = event.altKey || event.key === "Alt";
          }
          if (event.key === "Alt") event.preventDefault();
          return;
        }
        if (event.key !== "Escape") return;
        // The workspace also listens for Escape (to let go of the selection);
        // this one is the drag's alone.
        event.preventDefault();
        event.stopPropagation();
        finish(false, "later");
      };
      const keyUp = (event: KeyboardEvent) => {
        const current = session.current;
        if (!current) return;
        if (event.key === "Shift") current.shift = false;
        if (event.key === "Alt") current.alt = false;
      };
      const loop = (now: number) => {
        const current = session.current;
        if (!current) return;
        const scroller = scrollerRef.current;
        if (scroller && current.mode !== "marquee") {
          const box = scroller.getBoundingClientRect();
          current.armY = updateEdgeArming(
            current.armY ?? startEdgeArming(start.clientY, box.top, box.bottom),
            current.y,
            box.top,
            box.bottom,
          );
          current.armX = updateEdgeArming(
            current.armX ?? startEdgeArming(start.clientX, box.left, box.right),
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
          const reach = current.canvas.getBoundingClientRect();
          const dy = insideX
            ? scrollWithinCanvas(
                armedDelta(
                  edgeScrollDelta({
                    y: current.y,
                    top: box.top,
                    bottom: box.bottom,
                    ...timing,
                  }),
                  current.armY,
                ),
                reach,
                box,
              )
            : 0;
          const dx =
            insideY && scroller.scrollWidth > scroller.clientWidth
              ? scrollWithinCanvas(
                  armedDelta(
                    edgeScrollDelta({
                      y: current.x,
                      top: box.left,
                      bottom: box.right,
                      ...timing,
                    }),
                    current.armX,
                  ),
                  { top: reach.left, bottom: reach.right },
                  { top: box.left, bottom: box.right },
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
      window.addEventListener("keyup", keyUp, true);
      window.addEventListener("blur", cancel);
      const base: Base = {
        sectionId,
        canvas,
        aspect,
        startX: start.clientX,
        startY: start.clientY,
        origin: pointInCanvas(
          start.clientX,
          start.clientY,
          canvas.getBoundingClientRect(),
        ),
        x: start.clientX,
        y: start.clientY,
        shift: start.shiftKey,
        alt: start.altKey,
        armX: null,
        armY: null,
        raf: 0,
        frame: 0,
        since: 0,
        guides: guideNodes(canvas),
        restore: holdStyles(
          rest.mode === "move"
            ? stylesOf(rest.nodes.values())
            : rest.mode === "marquee"
              ? []
              : stylesOf([rest.nodes]),
        ),
        stop: () => {
          root.style.userSelect = selecting;
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          window.removeEventListener("pointercancel", cancel);
          window.removeEventListener("keydown", key, true);
          window.removeEventListener("keyup", keyUp, true);
          window.removeEventListener("blur", cancel);
        },
      };
      const started =
        rest.mode === "move"
          ? { ...base, ...rest, delta: { dx: 0, dy: 0 }, moved: false }
          : rest.mode === "resize"
            ? { ...base, ...rest, result: rest.box, moved: false }
            : rest.mode === "rotate"
              ? { ...base, ...rest, result: rest.rotation, moved: false }
              : { ...base, ...rest, result: [], moved: false };
      session.current = started as Session;
      setDragging(rest.mode);
      session.current.raf = requestAnimationFrame(loop);
    },
    [finish, paint, scrollerRef],
  );

  /**
   * The selected elements follow the pointer, and what they draw, together,
   * snaps to the canvas and to what the others draw. Locked ones stay.
   */
  const startMove = useCallback(
    (
      start: DragStart,
      canvas: HTMLElement,
      section: {
        id: string;
        aspect: number;
        elements: readonly CanvasElement[];
      },
      ids: readonly string[],
    ) => {
      const chosen = new Set(ids);
      const moving = section.elements.filter(
        (element) => chosen.has(element.id) && !element.locked,
      );
      const drawn = unionRect(moving.map(drawnOf));
      if (!drawn) return;
      const boxes = new Map(
        moving.map((element) => [element.id, element.box] as const),
      );
      const others = section.elements
        .filter((element) => !chosen.has(element.id))
        .map(drawnOf);
      const nodes = new Map<string, Nodes>();
      for (const id of boxes.keys()) nodes.set(id, nodesFor(canvas, id));
      begin(start, canvas, section.aspect, section.id, {
        mode: "move",
        ids: [...boxes.keys()],
        boxes,
        drawn,
        others,
        nodes,
      });
    },
    [begin],
  );

  const startResize = useCallback(
    (
      start: DragStart,
      canvas: HTMLElement,
      section: {
        id: string;
        aspect: number;
        elements: readonly CanvasElement[];
      },
      element: CanvasElement,
      handle: ResizeHandle,
    ) => {
      const natural =
        element.type === "image" ? naturalSizes.get(element.id) : undefined;
      begin(start, canvas, section.aspect, section.id, {
        mode: "resize",
        id: element.id,
        handle,
        box: element.box,
        rotation: element.rotation,
        picture: natural ?? null,
        hugged:
          element.type === "text" ||
          element.type === "block" ||
          isLine(element),
        min: minimumSize(element),
        others: section.elements
          .filter((other) => other.id !== element.id)
          .map(drawnOf),
        nodes: nodesFor(canvas, element.id),
      });
    },
    [begin],
  );

  const startRotate = useCallback(
    (
      start: DragStart,
      canvas: HTMLElement,
      section: { id: string; aspect: number },
      element: { id: string; box: ElementBox; rotation: number },
    ) => {
      begin(start, canvas, section.aspect, section.id, {
        mode: "rotate",
        id: element.id,
        box: element.box,
        rotation: element.rotation,
        nodes: nodesFor(canvas, element.id),
      });
    },
    [begin],
  );

  const startMarquee = useCallback(
    (
      start: DragStart,
      canvas: HTMLElement,
      section: {
        id: string;
        aspect: number;
        elements: readonly { id: string; box: ElementBox }[];
      },
    ) => {
      const root = canvas.parentElement ?? canvas;
      begin(start, canvas, section.aspect, section.id, {
        mode: "marquee",
        elements: section.elements.map(({ id, box }) => ({ id, box })),
        node: root.querySelector<HTMLElement>("[data-marquee]"),
        extend: start.shiftKey,
      });
    },
    [begin],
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

  return { dragging, startMove, startResize, startRotate, startMarquee };
}
