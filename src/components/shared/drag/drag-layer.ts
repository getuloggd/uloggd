"use client";

import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { Point, Rect } from "./drag-geometry";

/**
 * What the drag engine draws over the page (`use-drag-engine.ts`): the
 * ghost under the pointer, the drop line, and the words a screen reader
 * hears. Plain DOM in the body, not React: they follow the pointer every
 * frame, and moving them through state re-rendered a whole tier list of
 * covers on each move, which is what made the old ghost and the row's
 * highlight trail behind. On the float layer, over the sticky header, the
 * popups and everything else, and never in the way of the pointer.
 */

/** Whether this reader asked for less motion, either way they can ask. */
export function prefersStill() {
  return (
    document.documentElement.dataset.reduceMotion === "true" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * The bottom of the sticky site header, which covers the top of the page:
 * nothing under it can be dropped on, and the top edge's scroll starts
 * under it.
 */
export function stickyTop() {
  const header = document.querySelector<HTMLElement>(".content-header");
  const bottom = header ? header.getBoundingClientRect().bottom : 0;
  return bottom > 0 && bottom < window.innerHeight / 2 ? bottom : 0;
}

export const rectOf = (element: Element): Rect => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom };
};

const place = (element: HTMLElement, x: number, y: number) => {
  element.style.transform = `translate3d(${x}px, ${y}px, 0)`;
};

/** Hooks a copy must not carry: the engine would find the ghost itself. */
const HOOKS = [
  "id",
  "tabindex",
  "data-drag-item",
  "data-drag-group",
  "data-drag-handle",
  "data-drag-ghost",
  "data-drag-source",
  "data-drop-zone",
  "data-drop-hit",
  "data-drop-slot",
];

/** The part of an item its ghost copies, and lands back on. */
export const ghostPart = (item: HTMLElement) =>
  item.querySelector<HTMLElement>("[data-drag-ghost]") ?? item;

export type Ghost = {
  remove(): void;
  /** Follows the pointer: the grab point stays under it. */
  follow(pointer: Point): void;
  /** Glides onto a rectangle (where it landed, or home) and goes. */
  settle(to: Rect | null, done?: () => void): void;
};

/**
 * A copy of what is dragged, at its size, lifted off the page at the point
 * it was grabbed, so the cover stays under the finger exactly where it was
 * held rather than centred on it. `[data-drag-ghost]` inside the item names
 * the part to copy (a card's cover, a tier's colour block).
 *
 * A copy in the body loses what it inherited from the page (a tier's colour
 * is a custom property on its row), so its own fill and ink are written on
 * it as they were computed.
 */
export function createGhost(source: HTMLElement, grab: Point): Ghost {
  const from = ghostPart(source);
  const rect = rectOf(from);
  const computed = getComputedStyle(from);
  const still = prefersStill();
  const copy = from.cloneNode(true) as HTMLElement;
  for (const element of [copy, ...copy.querySelectorAll("*")])
    for (const hook of HOOKS) element.removeAttribute(hook);
  Object.assign(copy.style, {
    margin: "0",
    width: `${rect.right - rect.left}px`,
    height: `${rect.bottom - rect.top}px`,
    boxSizing: "border-box",
    backgroundColor: computed.backgroundColor,
    color: computed.color,
    borderRadius: computed.borderRadius,
    opacity: "0.96",
    transformOrigin: `${grab.x - rect.left}px ${grab.y - rect.top}px`,
    transition: still
      ? "none"
      : "transform var(--motion-quick) var(--ease-out), box-shadow var(--motion-quick) var(--ease-out)",
  });
  const frame = document.createElement("div");
  frame.className = "pointer-events-none fixed top-0 left-0 z-(--layer-float)";
  frame.setAttribute("aria-hidden", "true");
  frame.inert = true;
  frame.append(copy);
  place(frame, rect.left, rect.top);
  document.body.append(frame);
  // Lifted: a little larger and turned, with a shadow, around the grab
  // point; still, it only gains the shadow.
  requestAnimationFrame(() => {
    copy.style.boxShadow = "0 14px 34px rgb(0 0 0 / 0.42)";
    if (!still) copy.style.transform = "scale(1.05) rotate(-2deg)";
  });

  let gone = false;
  const remove = () => {
    gone = true;
    frame.remove();
  };
  return {
    remove,
    follow(pointer) {
      if (gone) return;
      place(
        frame,
        rect.left + pointer.x - grab.x,
        rect.top + pointer.y - grab.y,
      );
    },
    settle(to, done) {
      if (gone) return done?.();
      if (!to || still) {
        remove();
        return done?.();
      }
      frame.style.transition = "transform var(--motion-quick) var(--ease-out)";
      copy.style.transform = "";
      copy.style.boxShadow = "";
      place(frame, to.left, to.top);
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        remove();
        done?.();
      };
      frame.addEventListener("transitionend", finish, { once: true });
      window.setTimeout(finish, 260);
    },
  };
}

export type Indicator = {
  show(rect: Rect | null): void;
  remove(): void;
};

/**
 * Where a drop lands: a line between two places, or a ring around the place
 * a swap goes onto. Drawn over the page from measured rectangles, so it
 * never takes room in a row and nothing reflows while the pointer moves;
 * cut to what is visible, so it never shows over the sticky header or
 * outside a scrolling box.
 */
export function createIndicator(kind: "line" | "box"): Indicator {
  const element = document.createElement("div");
  element.className =
    kind === "line"
      ? "pointer-events-none fixed top-0 left-0 z-(--layer-float) rounded-full bg-brand shadow-[0_0_0_1px_var(--color-panel)]"
      : "pointer-events-none fixed top-0 left-0 z-(--layer-float) rounded-6 bg-brand/15 ring-2 ring-brand-bright";
  element.setAttribute("aria-hidden", "true");
  element.hidden = true;
  document.body.append(element);
  return {
    show(rect) {
      if (!rect) {
        element.hidden = true;
        return;
      }
      element.hidden = false;
      element.style.width = `${rect.right - rect.left}px`;
      element.style.height = `${rect.bottom - rect.top}px`;
      place(element, rect.left, rect.top);
    },
    remove() {
      element.remove();
    },
  };
}

let liveRegion: HTMLElement | null = null;
let lastSaid = "";

/**
 * Says something to a screen reader at once, from one live region in the
 * body that every drag shares. The same words twice in a row are still
 * said twice (a move that went nowhere, then another).
 */
export function announce(text: string) {
  if (!text) return;
  if (!liveRegion || !liveRegion.isConnected) {
    liveRegion = document.createElement("div");
    liveRegion.className = "sr-only";
    liveRegion.setAttribute("aria-live", "assertive");
    liveRegion.setAttribute("aria-atomic", "true");
    document.body.append(liveRegion);
  }
  const said = text === lastSaid ? `${text}\u00a0` : text;
  lastSaid = said;
  liveRegion.textContent = said;
}

/** The id of the hidden line that tells a keyboard how to move things. */
export const dragHintId = (lang: UiLang) => `drag-hint-${lang}`;

/** Draws the keyboard's instructions once per language, hidden. */
export function ensureDragHint(lang: UiLang) {
  const id = dragHintId(lang);
  if (document.getElementById(id)) return;
  const hint = document.createElement("p");
  hint.id = id;
  hint.hidden = true;
  hint.textContent = tri(
    lang,
    "Para mover com o teclado, aperte Espaço ou Enter, use as setas e aperte Espaço ou Enter de novo para soltar. Esc cancela.",
    "To move it with the keyboard, press Space or Enter, use the arrow keys, then press Space or Enter again to drop it. Escape cancels.",
    "Para moverlo con el teclado, pulsa Espacio o Intro, usa las flechas y pulsa Espacio o Intro otra vez para soltarlo. Esc cancela.",
  );
  document.body.append(hint);
}

/** What is said as a thing is lifted, moved, dropped or put back. */
export function dragWords(lang: UiLang) {
  return {
    lifted: (name: string, where: string) =>
      tri(
        lang,
        `Movendo ${name}. ${where}. Use as setas; Espaço ou Enter solta, Esc cancela.`,
        `Moving ${name}. ${where}. Use the arrow keys; Space or Enter drops it, Escape cancels.`,
        `Moviendo ${name}. ${where}. Usa las flechas; Espacio o Intro lo suelta, Esc cancela.`,
      ),
    moved: (where: string) => `${where}.`,
    dropped: (name: string, where: string) =>
      tri(
        lang,
        `${name} solto. ${where}.`,
        `${name} dropped. ${where}.`,
        `${name} soltado. ${where}.`,
      ),
    cancelled: (name: string) =>
      tri(
        lang,
        `Movimento cancelado. ${name} voltou para onde estava.`,
        `Move cancelled. ${name} is back where it was.`,
        `Movimiento cancelado. ${name} volvió a su lugar.`,
      ),
  };
}
