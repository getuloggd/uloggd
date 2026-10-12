/**
 * The editor's keyboard, as a mapping from a key press to a command.
 *
 * Two scopes: the workspace (undo, redo, the shortcuts' help, leaving the
 * preview, letting go of the selection), which listens on the window, and a focused block (select,
 * move, remove), which listens on the block. Typing in a field always wins:
 * Ctrl+Z inside a title undoes the typing, not the layout.
 */

export type KeyLike = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

export type WorkspaceCommand = "undo" | "redo" | "escape" | "help";
export type BlockCommand =
  "select" | "move-up" | "move-down" | "remove" | "deselect";

/** Whether the key press is meant for a text field rather than the editor. */
export function typingTarget(target: EventTarget | null) {
  if (!target || typeof (target as Element).closest !== "function")
    return false;
  const element = target as Element;
  return Boolean(
    element.closest(
      'input, textarea, select, [contenteditable=""], [contenteditable="true"], .cm-editor',
    ),
  );
}

export function workspaceCommand(
  event: KeyLike,
  typing: boolean,
): WorkspaceCommand | null {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (event.key === "Escape") return "escape";
  // "?" takes Shift on most layouts, so Shift is not checked; typed into a
  // field it is a question mark.
  if (event.key === "?") return typing || mod || event.altKey ? null : "help";
  if (typing || event.altKey || !mod) return null;
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !event.shiftKey) return "redo";
  return null;
}

export type EscapeAction = "leave-preview" | "return-to-canvas" | "deselect";

/**
 * What Escape does in the workspace. Inside the properties of something
 * selected, the first Escape gives the focus back to that thing on the
 * canvas and keeps it selected (letting go there would drop the focus to the
 * top of the page, since its properties go with it); the next one lets go.
 */
export function escapeAction({
  preview,
  selected,
  inProperties,
}: {
  preview: boolean;
  selected: boolean;
  inProperties: boolean;
}): EscapeAction {
  if (preview) return "leave-preview";
  if (selected && inProperties) return "return-to-canvas";
  return "deselect";
}

export function blockCommand(event: KeyLike): BlockCommand | null {
  const mod = event.ctrlKey || event.metaKey;
  if (event.altKey && !mod && !event.shiftKey) {
    if (event.key === "ArrowUp") return "move-up";
    if (event.key === "ArrowDown") return "move-down";
    return null;
  }
  if (mod || event.altKey) return null;
  if (event.key === "Enter" || event.key === " ") return "select";
  if (event.key === "Delete" || event.key === "Backspace") return "remove";
  if (event.key === "Escape") return "deselect";
  return null;
}

export type ElementCommand =
  | { kind: "nudge"; dx: number; dy: number }
  | { kind: "remove" }
  | { kind: "duplicate" }
  | { kind: "copy" }
  | { kind: "cut" }
  | { kind: "paste" }
  | { kind: "select-all" }
  | { kind: "cycle"; direction: 1 | -1 }
  | { kind: "order"; to: "front" | "back" | "forward" | "backward" }
  | { kind: "lock" }
  | { kind: "deselect" };

/**
 * What a key does to the selected elements of a canvas. Arrows nudge by one
 * unit, ten with Shift; the usual edit keys copy, cut, paste, duplicate and
 * select all; Tab walks the canvas's elements in order; Ctrl with a bracket
 * moves through the z-order (Shift takes it all the way). Typing in a field
 * always wins, as for every other key.
 */
export function elementCommand(
  event: KeyLike,
  typing: boolean,
): ElementCommand | null {
  if (typing) return null;
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (mod && !event.altKey) {
    if (key === "d") return { kind: "duplicate" };
    if (key === "c") return { kind: "copy" };
    if (key === "x") return { kind: "cut" };
    if (key === "v") return { kind: "paste" };
    if (key === "a") return { kind: "select-all" };
    if (key === "l") return { kind: "lock" };
    // Shift turns a bracket into a brace on US and ABNT2 keyboards alike, so
    // Ctrl+Shift+] arrives as "}".
    if (event.key === "]" || event.key === "}")
      return { kind: "order", to: event.shiftKey ? "front" : "forward" };
    if (event.key === "[" || event.key === "{")
      return { kind: "order", to: event.shiftKey ? "back" : "backward" };
    return null;
  }
  if (mod || event.altKey) return null;
  const step = event.shiftKey ? 10 : 1;
  if (event.key === "ArrowLeft") return { kind: "nudge", dx: -step, dy: 0 };
  if (event.key === "ArrowRight") return { kind: "nudge", dx: step, dy: 0 };
  if (event.key === "ArrowUp") return { kind: "nudge", dx: 0, dy: -step };
  if (event.key === "ArrowDown") return { kind: "nudge", dx: 0, dy: step };
  if (event.key === "Delete" || event.key === "Backspace")
    return { kind: "remove" };
  if (event.key === "Tab")
    return { kind: "cycle", direction: event.shiftKey ? -1 : 1 };
  if (event.key === "Escape") return { kind: "deselect" };
  return null;
}

/** Twelfths a focused divider moves for a key, or null when it ignores it. */
export function dividerStep(event: KeyLike): number | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.key === "ArrowLeft" || event.key === "ArrowDown") return -1;
  if (event.key === "ArrowRight" || event.key === "ArrowUp") return 1;
  return null;
}
