"use client";

import {
  useEffect,
  useLayoutEffect,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type TouchEvent as ReactTouchEvent,
} from "react";
import type { UiLang } from "@/shared/i18n/ui-text";
import {
  edgeScrollStep,
  insertionAt,
  intersect,
  isHome,
  keyboardTarget,
  swapAt,
  zoneAt,
  type DropAxis,
  type DropTarget,
  type DropZoneLayout,
  type KeyboardKey,
  type KeyboardZone,
  type Point,
  type Rect,
} from "./drag-geometry";
import {
  announce,
  createGhost,
  createIndicator,
  dragHintId,
  dragWords,
  ensureDragHint,
  ghostPart,
  rectOf,
  stickyTop,
  type Ghost,
  type Indicator,
} from "./drag-layer";

/**
 * One drag engine for every editor that reorders things: a tier list's
 * covers and tiers, a list's cards, a bingo card's cells.
 *
 * - Pointer events, so a mouse, a pen and a finger take the same path. A
 *   mouse or a pen starts dragging after 5px; a finger after holding still
 *   for a moment (`LONG_PRESS_MS`), so a swipe over the covers still scrolls
 *   the page, and a hold let go without moving opens the site's menu, as a
 *   long press always did. On a grip made only for dragging (`touch:
 *   "immediate"`) a finger drags as soon as it moves.
 * - The ghost is a copy of the item held at the point it was grabbed, drawn
 *   over everything (`drag-layer.ts`).
 * - Targets come from rectangles measured when the drag starts and again
 *   after a scroll, read once a frame (`drag-geometry.ts`), and the drop is
 *   shown by a line over the page: nothing reflows while the pointer moves.
 * - Near an edge the page, or the scrolling box the pointer is in, scrolls
 *   faster the closer it gets and only the way the pointer is heading,
 *   instantly rather than through the page's smooth `scroll-behavior`,
 *   which restarted a glide every frame and moved the page a few pixels at
 *   a time.
 * - Let go away from every zone, or Esc, and it glides back home.
 * - The keyboard: Space or Enter lifts the focused item, the arrows move it
 *   and say where it is, Space or Enter drops it, Esc puts it back.
 *
 * The markup says what is what, through the helpers below: `dragItem` on
 * each item, `dropZone` on the box its items sit in, `dropHit` on a larger
 * area that counts as the zone (a whole tier row), `dropSlot` on an empty
 * place that can be dropped on, `[data-drag-ghost]` on the part of an item
 * to copy as its ghost, and `handle(group, id)` spread on what is grabbed.
 * While it is dragged the item wears `data-drag-source` and the zone under
 * the pointer `data-drop-over`, for the consumer's classes to style.
 */

export type DragVia = "pointer" | "keyboard";
export type ActiveDrag = { group: string; id: string; via: DragVia };
/** Where an item is: its zone and its index there. */
export type DragPlace = { zone: string; index: number };
export type DragDrop = ActiveDrag & {
  target: DropTarget;
  /** Where it was when it was lifted. */
  origin: DragPlace | null;
};

export type DragGroup = {
  /**
   * `insert` puts the item between two others (a line shows where); `swap`
   * puts it onto another place, which a ring shows.
   */
  mode?: "insert" | "swap";
  /** Whether the keyboard lifts and moves it (the default). */
  keyboard?: boolean;
  /**
   * Whether the engine draws where it lands (the default); off where the
   * editor shows it itself, as a pyramid rings the cover it goes before.
   */
  indicator?: boolean;
  /**
   * How a finger starts it: `hold`, still for a moment, where the item is
   * most of what is under the finger and a swipe has to scroll the page;
   * `immediate`, on moving, from a grip made for it (`touch-none`).
   */
  touch?: "hold" | "immediate";
};

export type DragEngineOptions = {
  rootRef: RefObject<HTMLElement | null>;
  groups: Record<string, DragGroup>;
  disabled?: boolean;
  lang: UiLang;
  /** How a screen reader names an item, and says where it is. */
  name: (drag: ActiveDrag) => string;
  where: (drag: ActiveDrag, place: DragPlace & { count: number }) => string;
  onStart?: (drag: ActiveDrag) => void;
  /** The target changed, at most once a frame. */
  onTarget?: (drag: ActiveDrag, target: DropTarget | null) => void;
  /**
   * Let go over a target, or dropped from the keyboard (which has moved it
   * there already through `onKeyboardMove`).
   */
  onDrop: (drop: DragDrop) => void;
  /** An arrow key moved a lifted item: show it there. */
  onKeyboardMove?: (drop: DragDrop) => void;
  /**
   * Put back: a pointer let go away from every zone or Esc pressed. After
   * keyboard moves, the consumer puts the item back where it was.
   */
  onCancel?: (drag: ActiveDrag & { origin: DragPlace | null }) => void;
};

/** How long a finger holds still before it drags. */
export const LONG_PRESS_MS = 320;
/** How far a mouse, a pen or a finger on a grip moves before it drags. */
const MOUSE_SLOP = 5;
/** How far a finger may wander while holding, before it scrolls instead. */
const TOUCH_SLOP = 8;
/** How far the pointer goes up or down before an edge that way may scroll. */
const INTENT_SLOP = 8;

export const dragItem = (group: string, id: string | number) => ({
  "data-drag-item": String(id),
  "data-drag-group": group,
});
export const dropZone = (
  group: string,
  id: string,
  axis: DropAxis = "flow",
) => ({
  "data-drop-zone": id,
  "data-drop-group": group,
  "data-drop-axis": axis,
});
export const dropHit = (group: string, id: string) => ({
  "data-drop-hit": id,
  "data-drop-group": group,
});
export const dropSlot = (group: string, id: string | number) => ({
  "data-drop-slot": String(id),
  "data-drag-group": group,
});

const quote = (value: string) => JSON.stringify(value);
const positionsSelector = (group: string) =>
  `[data-drag-item][data-drag-group=${quote(group)}], [data-drop-slot][data-drag-group=${quote(group)}]`;
const itemSelector = (group: string, id: string) =>
  `[data-drag-item=${quote(id)}][data-drag-group=${quote(group)}]`;
const handleSelector = (group: string, id: string) =>
  `[data-drag-handle=${quote(`${group}:${id}`)}]`;
const zonesSelector = (group: string) =>
  `[data-drop-zone][data-drop-group=${quote(group)}]`;
/**
 * The group's zones under the root, the root included: a list's grid is both
 * the root and its one zone, and querySelectorAll never returns the element
 * it is called on, so the grid found no zone and every drop went home.
 */
const zonesIn = (root: HTMLElement, group: string) => {
  const selector = zonesSelector(group);
  const inside = [...root.querySelectorAll<HTMLElement>(selector)];
  return root.matches(selector) ? [root, ...inside] : inside;
};

const idOf = (element: HTMLElement) =>
  element.dataset.dragItem ?? element.dataset.dropSlot ?? "";
const shown = (rect: Rect) => rect.right > rect.left || rect.bottom > rect.top;

/** The boxes around an element that cut what is visible of it. */
function clippersOf(element: HTMLElement) {
  const found: HTMLElement[] = [];
  for (
    let node: HTMLElement | null = element;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const style = getComputedStyle(node);
    if (style.overflowX !== "visible" || style.overflowY !== "visible")
      found.push(node);
  }
  return found;
}

const scrollsY = (element: HTMLElement) => {
  const { overflowY } = getComputedStyle(element);
  return (
    (overflowY === "auto" || overflowY === "scroll") &&
    element.scrollHeight > element.clientHeight + 1
  );
};

type Session = {
  phase: "press" | "drag";
  group: string;
  id: string;
  mode: "insert" | "swap";
  pointerId: number;
  pointerType: string;
  /** A finger that has to hold before it drags. */
  hold: boolean;
  handle: HTMLElement;
  source: HTMLElement;
  start: Point;
  last: Point;
  /** Farthest from the start a finger went after the drag began. */
  wandered: number;
  /**
   * The highest and lowest the pointer has been, and whether it has gone
   * up or down from them. An edge scrolls only once the pointer has headed
   * its way: a cover grabbed near the bottom of the screen and carried up
   * must not send the page down under it before it gets anywhere, and a
   * finger resting at the top that slips down a little keeps it going up.
   */
  highest: number;
  lowest: number;
  wentUp: boolean;
  wentDown: boolean;
  timer: number;
  home: DragPlace | null;
  ghost: Ghost | null;
  indicator: Indicator | null;
  zones: { element: HTMLElement; clippers: HTMLElement[] }[];
  scrollers: HTMLElement[];
  layout: DropZoneLayout[];
  dirty: boolean;
  target: DropTarget | null;
  over: HTMLElement | null;
  frame: number;
  frameAt: number;
  edgeSince: number;
  restore: () => void;
};

type Lifted = ActiveDrag & { origin: DragPlace | null };

function createController(setActive: (drag: ActiveDrag | null) => void) {
  let options: DragEngineOptions | null = null;
  let session: Session | null = null;
  let lifted: Lifted | null = null;

  const root = () => options?.rootRef.current ?? null;
  const groupOf = (group: string) => options?.groups[group] ?? {};
  const drag = (from: { group: string; id: string }, via: DragVia) => ({
    group: from.group,
    id: from.id,
    via,
  });

  /** Where an item is now, read from the page. */
  function placeOf(group: string, id: string) {
    const item = root()?.querySelector<HTMLElement>(itemSelector(group, id));
    const zone = item?.closest<HTMLElement>(zonesSelector(group));
    if (!item || !zone) return null;
    const positions = [
      ...zone.querySelectorAll<HTMLElement>(positionsSelector(group)),
    ];
    return {
      zone: zone.dataset.dropZone ?? "",
      index: positions.indexOf(item),
      count: positions.filter((one) => one.dataset.dragItem !== undefined)
        .length,
    };
  }

  function say(text: string) {
    announce(text);
  }

  // ── Pointer ──────────────────────────────────────────────────────────
  function pointerDown(
    event: ReactPointerEvent<HTMLElement>,
    group: string,
    id: string,
  ) {
    if (!options || options.disabled || session || !event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (lifted) finishKeyboard(true);
    const handle = event.currentTarget;
    const source =
      handle.closest<HTMLElement>(itemSelector(group, id)) ?? handle;
    // No text selection and no native image drag under a mouse; a finger
    // keeps its default, which is scrolling the page until it has held.
    if (event.pointerType !== "touch") event.preventDefault();
    const point = { x: event.clientX, y: event.clientY };
    session = {
      phase: "press",
      group,
      id,
      mode: groupOf(group).mode ?? "insert",
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      hold:
        event.pointerType === "touch" && groupOf(group).touch !== "immediate",
      handle,
      source,
      start: point,
      last: point,
      wandered: 0,
      highest: point.y,
      lowest: point.y,
      wentUp: false,
      wentDown: false,
      timer: 0,
      home: null,
      ghost: null,
      indicator: null,
      zones: [],
      scrollers: [],
      layout: [],
      dirty: true,
      target: null,
      over: null,
      frame: 0,
      frameAt: 0,
      edgeSince: 0,
      restore: () => {},
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onPointerCancel, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("blur", onBlur);
    if (session.hold)
      session.timer = window.setTimeout(activate, LONG_PRESS_MS);
  }

  function onMove(event: PointerEvent) {
    if (!session || event.pointerId !== session.pointerId) return;
    session.last = { x: event.clientX, y: event.clientY };
    const moved = Math.hypot(
      session.last.x - session.start.x,
      session.last.y - session.start.y,
    );
    const { y } = session.last;
    session.highest = Math.min(session.highest, y);
    session.lowest = Math.max(session.lowest, y);
    session.wentUp ||= session.lowest - y > INTENT_SLOP;
    session.wentDown ||= y - session.highest > INTENT_SLOP;
    if (session.phase === "drag") {
      session.wandered = Math.max(session.wandered, moved);
      return;
    }
    if (session.hold) {
      if (moved > TOUCH_SLOP) end();
    } else if (moved >= MOUSE_SLOP) activate();
  }

  function activate() {
    const current = session;
    const root_ = root();
    if (!current || current.phase !== "press" || !root_ || !options) return;
    window.clearTimeout(current.timer);
    current.phase = "drag";
    const { group, id, source } = current;
    current.home = placeOf(group, id);
    current.ghost = createGhost(source, current.start);
    current.ghost.follow(current.last);
    const mode = current.mode;
    if (groupOf(group).indicator !== false)
      current.indicator = createIndicator(mode === "swap" ? "box" : "line");
    source.setAttribute("data-drag-source", "");
    current.zones = zonesIn(root_, group).map((element) => ({
      element,
      clippers: clippersOf(element),
    }));
    current.scrollers = [
      ...new Set(
        current.zones.flatMap((zone) => zone.clippers.filter(scrollsY)),
      ),
    ];
    // Over the page while it lasts: no text selection, the closed hand
    // everywhere, and nothing in the editor answering the pointer (a
    // cover's tooltip opening under the ghost); targets are measured, so
    // nothing needs to be hit.
    const body = document.body.style;
    const before = {
      cursor: body.cursor,
      userSelect: body.userSelect,
      webkitUserSelect: body.webkitUserSelect,
      pointerEvents: root_.style.pointerEvents,
    };
    body.cursor = "grabbing";
    body.userSelect = "none";
    body.webkitUserSelect = "none";
    root_.style.pointerEvents = "none";
    current.restore = () => {
      body.cursor = before.cursor;
      body.userSelect = before.userSelect;
      body.webkitUserSelect = before.webkitUserSelect;
      root_.style.pointerEvents = before.pointerEvents;
    };
    document.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", onScroll);
    if (current.hold && "vibrate" in navigator) navigator.vibrate(8);
    const active = drag(current, "pointer");
    setActive(active);
    options.onStart?.(active);
    current.frame = requestAnimationFrame(frame);
  }

  function onScroll() {
    if (session) session.dirty = true;
  }

  function measure(current: Session) {
    const top = stickyTop();
    const view = {
      left: 0,
      top,
      right: window.innerWidth,
      bottom: window.innerHeight,
    };
    current.layout = current.zones.map(({ element, clippers }) => {
      const id = element.dataset.dropZone ?? "";
      const hit = root()?.querySelector<HTMLElement>(
        `[data-drop-hit=${quote(id)}][data-drop-group=${quote(current.group)}]`,
      );
      let clip: Rect | null = view;
      for (const clipper of clippers)
        clip = clip && intersect(clip, rectOf(clipper));
      return {
        id,
        axis: (element.dataset.dropAxis as DropAxis) ?? "flow",
        hit: rectOf(hit ?? element),
        box: rectOf(element),
        clip: clip ?? { left: 0, top: 0, right: 0, bottom: 0 },
        positions: [
          ...element.querySelectorAll<HTMLElement>(
            positionsSelector(current.group),
          ),
        ]
          .filter((one) => one.dataset.dragItem !== current.id)
          .map((one) => ({ id: idOf(one), rect: rectOf(one) }))
          .filter((one) => shown(one.rect)),
      };
    });
    current.dirty = false;
  }

  const heading = (current: Session, step: number) =>
    step < 0 ? current.wentUp : current.wentDown;

  /** Scrolls the box the pointer is in near its edge, or else the page. */
  function scroll(current: Session, now: number, elapsed: number) {
    const { x, y } = current.last;
    let moved = false;
    for (const scroller of current.scrollers) {
      const rect = rectOf(scroller);
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom)
        continue;
      const step = edgeScrollStep({
        pointer: y,
        start: rect.top,
        end: rect.bottom,
        heldMs: current.edgeSince ? now - current.edgeSince : 0,
        elapsedMs: elapsed,
      });
      const room =
        step < 0
          ? scroller.scrollTop > 0
          : scroller.scrollTop + scroller.clientHeight <
            scroller.scrollHeight - 1;
      if (step && room && heading(current, step)) {
        scroller.scrollBy({ top: step, behavior: "instant" });
        moved = true;
        break;
      }
    }
    if (!moved) {
      const step = edgeScrollStep({
        pointer: y,
        start: stickyTop(),
        end: window.innerHeight,
        heldMs: current.edgeSince ? now - current.edgeSince : 0,
        elapsedMs: elapsed,
      });
      const page = document.scrollingElement ?? document.documentElement;
      const room =
        step < 0
          ? page.scrollTop > 0
          : page.scrollTop + window.innerHeight < page.scrollHeight - 1;
      if (step && room && heading(current, step)) {
        window.scrollBy({ top: step, behavior: "instant" });
        moved = true;
      }
    }
    if (moved) {
      current.edgeSince ||= now;
      current.dirty = true;
    } else current.edgeSince = 0;
  }

  /** The point targets are read at: kept inside what can be seen. */
  function aim(current: Session): Point {
    return {
      x: Math.min(Math.max(current.last.x, 1), window.innerWidth - 1),
      y: Math.min(
        Math.max(current.last.y, stickyTop() + 1),
        window.innerHeight - 1,
      ),
    };
  }

  function retarget(current: Session) {
    if (current.dirty) measure(current);
    const point = aim(current);
    const zone = zoneAt(current.layout, point, current.target?.zone ?? null);
    const found = zone
      ? current.mode === "swap"
        ? swapAt(zone, point)
        : insertionAt(zone, point)
      : null;
    const target: DropTarget | null = found && {
      zone: found.zone,
      index: found.index,
      beforeId: found.beforeId,
      overId: found.overId,
    };
    const home =
      !!target && current.mode === "insert" && isHome(target, current.home);
    const caret =
      found && zone && !home
        ? intersect(found.caret, zone.clip ?? found.caret)
        : null;
    current.indicator?.show(caret);
    const changed =
      target?.zone !== current.target?.zone ||
      target?.index !== current.target?.index ||
      target?.overId !== current.target?.overId;
    current.target = target;
    if (!changed) return;
    const over = target
      ? (current.zones.find(
          (one) => one.element.dataset.dropZone === target.zone,
        )?.element ?? null)
      : null;
    if (over !== current.over) {
      current.over?.removeAttribute("data-drop-over");
      over?.setAttribute("data-drop-over", "");
      current.over = over;
    }
    options?.onTarget?.(drag(current, "pointer"), target);
  }

  function frame(now: number) {
    const current = session;
    if (!current || current.phase !== "drag") return;
    const elapsed = current.frameAt ? now - current.frameAt : 16;
    current.frameAt = now;
    scroll(current, now, elapsed);
    current.ghost?.follow(current.last);
    retarget(current);
    current.frame = requestAnimationFrame(frame);
  }

  function onUp(event: PointerEvent) {
    if (!session || event.pointerId !== session.pointerId) return;
    const current = session;
    current.last = { x: event.clientX, y: event.clientY };
    if (current.phase === "press") return end();
    current.wandered = Math.max(
      current.wandered,
      Math.hypot(
        current.last.x - current.start.x,
        current.last.y - current.start.y,
      ),
    );
    // A finger that held and let go without moving asked for the menu a
    // long press opens, not for a drag.
    if (current.hold && current.wandered <= 10) {
      const { source, last } = current;
      cancel(false);
      source.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: last.x,
          clientY: last.y,
        }),
      );
      return;
    }
    retarget(current);
    const target = current.target;
    if (!target) return cancel(true);
    if (current.mode === "insert" && isHome(target, current.home))
      return cancel(true, false);
    drop(current, target);
  }

  function onPointerCancel(event: PointerEvent) {
    if (!session || event.pointerId !== session.pointerId) return;
    if (session.phase === "press") return end();
    cancel(true);
  }

  function onKey(event: KeyboardEvent) {
    if (!session) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (session.phase === "press") end();
      else cancel(true);
    }
  }

  function onContextMenu(event: MouseEvent) {
    // A finger held on an image or a link opens the browser's own menu, and
    // the site's opens on a long press: neither while dragging.
    if (session?.pointerType !== "touch" || !event.isTrusted) return;
    event.preventDefault();
    event.stopPropagation();
  }

  function onBlur() {
    if (session?.phase === "drag") cancel(true);
    else end();
  }

  /** Stops listening; the ghost is the caller's to settle. */
  function end() {
    const current = session;
    if (!current) return;
    session = null;
    window.clearTimeout(current.timer);
    cancelAnimationFrame(current.frame);
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onPointerCancel, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("contextmenu", onContextMenu, true);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("scroll", onScroll, { capture: true });
    window.removeEventListener("resize", onScroll);
    current.indicator?.remove();
    current.over?.removeAttribute("data-drop-over");
    current.source.removeAttribute("data-drag-source");
    current.restore();
    if (current.phase === "drag") {
      setActive(null);
      swallowClick();
    }
    return current;
  }

  /** Back home: the ghost glides onto the item, shown again under it. */
  function cancel(animate: boolean, report = true) {
    const current = end();
    if (!current) return;
    const { source, ghost } = current;
    if (report)
      options?.onCancel?.({
        ...drag(current, "pointer"),
        origin: current.home,
      });
    if (!animate) return ghost?.remove();
    source.style.visibility = "hidden";
    ghost?.settle(source.isConnected ? rectOf(ghostPart(source)) : null, () => {
      source.style.visibility = "";
    });
  }

  function drop(current: Session, target: DropTarget) {
    end();
    const active = drag(current, "pointer");
    options?.onDrop({ ...active, target, origin: current.home });
    // Once the drop is on the page, the ghost lands where the item now is
    // (in a swap, the place it went onto).
    const landed =
      current.mode === "swap" ? (target.overId ?? current.id) : current.id;
    const ghost = current.ghost;
    requestAnimationFrame(() => {
      const element = root()?.querySelector<HTMLElement>(
        itemSelector(current.group, landed),
      );
      if (!element) return ghost?.remove();
      element.style.visibility = "hidden";
      ghost?.settle(rectOf(ghostPart(element)), () => {
        element.style.visibility = "";
      });
      const place = placeOf(current.group, current.id);
      if (options && place)
        say(
          dragWords(options.lang).dropped(
            options.name(active),
            options.where(active, place),
          ),
        );
    });
  }

  /** The click a drag ends on is not a press of what is under it. */
  function swallowClick() {
    const swallow = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    window.setTimeout(
      () => window.removeEventListener("click", swallow, { capture: true }),
      0,
    );
  }

  // ── Keyboard ─────────────────────────────────────────────────────────
  function refocus(group: string, id: string, then?: () => void) {
    requestAnimationFrame(() => {
      const handle = root()?.querySelector<HTMLElement>(
        handleSelector(group, id),
      );
      if (handle && document.activeElement !== handle)
        handle.focus({ preventScroll: true });
      handle?.scrollIntoView({ block: "nearest", behavior: "instant" });
      then?.();
    });
  }

  function sayPlace(active: ActiveDrag, words: (where: string) => string) {
    const place = placeOf(active.group, active.id);
    if (options && place) say(words(options.where(active, place)));
  }

  function keyboardZones(group: string): KeyboardZone[] {
    const root_ = root();
    if (!root_) return [];
    return zonesIn(root_, group).map((zone) => ({
      id: zone.dataset.dropZone ?? "",
      axis: (zone.dataset.dropAxis as DropAxis) ?? "flow",
      positions: [
        ...zone.querySelectorAll<HTMLElement>(positionsSelector(group)),
      ]
        .map((one) => ({ id: idOf(one), rect: rectOf(one) }))
        .filter((one) => shown(one.rect)),
    }));
  }

  function finishKeyboard(commit: boolean) {
    const current = lifted;
    if (!current || !options) return;
    lifted = null;
    setActive(null);
    document.removeEventListener("pointerdown", onOutside, true);
    const words = dragWords(options.lang);
    if (!commit) {
      options.onCancel?.(current);
      refocus(current.group, current.id, () =>
        say(words.cancelled(options?.name(current) ?? "")),
      );
      return;
    }
    const place = placeOf(current.group, current.id);
    if (place)
      options.onDrop({
        ...current,
        target: {
          zone: place.zone,
          index: place.index,
          beforeId: null,
          overId: null,
        },
      });
    sayPlace(current, (where) =>
      words.dropped(options?.name(current) ?? "", where),
    );
  }

  function onOutside(event: PointerEvent) {
    if (!lifted) return;
    const handle = root()?.querySelector(
      handleSelector(lifted.group, lifted.id),
    );
    if (handle && event.target instanceof Node && handle.contains(event.target))
      return;
    finishKeyboard(true);
  }

  function keyDown(
    event: ReactKeyboardEvent<HTMLElement>,
    group: string,
    id: string,
  ) {
    if (!options || options.disabled || session) return;
    if (groupOf(group).keyboard === false) return;
    if (event.target !== event.currentTarget) return;
    const words = dragWords(options.lang);
    const mine = lifted && lifted.group === group && lifted.id === id;
    if (!mine) {
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault();
      if (lifted) finishKeyboard(true);
      const active = drag({ group, id }, "keyboard");
      const place = placeOf(group, id);
      lifted = {
        ...active,
        origin: place && { zone: place.zone, index: place.index },
      };
      setActive(active);
      options.onStart?.(active);
      document.addEventListener("pointerdown", onOutside, true);
      if (place)
        say(words.lifted(options.name(active), options.where(active, place)));
      return;
    }
    const current = lifted!;
    switch (event.key) {
      case " ":
      case "Enter":
        event.preventDefault();
        finishKeyboard(true);
        return;
      case "Tab":
        finishKeyboard(true);
        return;
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        finishKeyboard(false);
        return;
      case "ArrowUp":
      case "ArrowDown":
      case "ArrowLeft":
      case "ArrowRight":
      case "Home":
      case "End": {
        event.preventDefault();
        const target = keyboardTarget(
          keyboardZones(group),
          id,
          event.key as KeyboardKey,
        );
        if (!target) {
          sayPlace(current, words.moved);
          return;
        }
        options.onKeyboardMove?.({ ...current, target });
        refocus(group, id, () => sayPlace(current, words.moved));
      }
    }
  }

  return {
    configure(next: DragEngineOptions) {
      options = next;
      if (next.disabled) {
        if (session?.phase === "drag") cancel(false);
        else end();
        if (lifted) finishKeyboard(true);
      }
    },
    /** Whether a finger is dragging, for the page not to scroll under it. */
    dragging: () =>
      session?.phase === "drag" && session.pointerType === "touch",
    pointerDown,
    keyDown,
    dispose() {
      const current = end();
      current?.ghost?.remove();
      lifted = null;
      document.removeEventListener("pointerdown", onOutside, true);
    },
  };
}

/**
 * The drag engine for one editor. `handle(group, id)` goes on what is
 * grabbed (the item itself, or a grip in it); `active` is the drag going
 * on, for the editor to hold its saves and style the lifted item.
 */
export function useDragEngine(options: DragEngineOptions) {
  const [active, setActive] = useState<ActiveDrag | null>(null);
  const [controller] = useState(() => createController(setActive));
  useLayoutEffect(() => {
    controller.configure(options);
  });
  useEffect(() => () => controller.dispose(), [controller]);

  const { disabled, lang } = options;
  const keyboard = Object.values(options.groups).some(
    (group) => group.keyboard !== false,
  );
  useEffect(() => {
    if (disabled) return;
    if (keyboard) ensureDragHint(lang);
    // Registered before any touch starts, and not passive, or a browser
    // scrolls the page under a finger that is dragging.
    const hold = (event: TouchEvent) => {
      if (controller.dragging() && event.cancelable) event.preventDefault();
    };
    window.addEventListener("touchmove", hold, { passive: false });
    return () => window.removeEventListener("touchmove", hold);
  }, [controller, disabled, keyboard, lang]);

  function handle(group: string, id: string | number) {
    const key = String(id);
    const withKeyboard = options.groups[group]?.keyboard !== false;
    return {
      "data-drag-handle": `${group}:${key}`,
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) =>
        controller.pointerDown(event, group, key),
      // The site's menu opens on a long press of its own; here a hold
      // drags, and a hold let go without moving opens it.
      onTouchStart: (event: ReactTouchEvent<HTMLElement>) =>
        event.stopPropagation(),
      ...(withKeyboard && {
        onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) =>
          controller.keyDown(event, group, key),
        "aria-describedby": dragHintId(lang),
      }),
    };
  }

  return { active, handle };
}
