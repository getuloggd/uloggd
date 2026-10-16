"use client";

import { useEffect } from "react";

const NAVIGATION_KEYS = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Enter",
  " ",
  "Escape",
]);

/**
 * Says on the document whether the reader is using a pointer or a keyboard.
 *
 * The browser decides `:focus-visible` by itself, and it counts focus moved by
 * script: a menu that focuses the item under the mouse, a dialog handing focus
 * back to the button that opened it. A mouse user got a ring around a star
 * they had just clicked, or around a link a dialog returned them to, which
 * reads as a glitch. With this, `base.css` hides the ring while the last input
 * was a pointer and shows it again on the first navigation key, so keyboard
 * users keep every ring they rely on. A text field keeps its ring either way:
 * it is where the typing goes, and the ring is how a field shows focus.
 */
export function InputModality() {
  useEffect(() => {
    const root = document.documentElement;
    const pointer = () => {
      if (root.dataset.input !== "pointer") root.dataset.input = "pointer";
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (NAVIGATION_KEYS.has(event.key) && root.dataset.input !== "keyboard")
        root.dataset.input = "keyboard";
    };
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("keydown", keyboard, true);
    return () => {
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("keydown", keyboard, true);
    };
  }, []);
  return null;
}
