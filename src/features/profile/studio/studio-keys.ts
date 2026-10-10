/**
 * The editor's keyboard, as a mapping from a key press to a command.
 *
 * Two scopes: the workspace (undo, redo, leaving the preview, letting go of
 * the selection), which listens on the window, and a focused block (select,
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

export type WorkspaceCommand = "undo" | "redo" | "escape";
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
  if (typing || event.altKey || !mod) return null;
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !event.shiftKey) return "redo";
  return null;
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

/** Twelfths a focused divider moves for a key, or null when it ignores it. */
export function dividerStep(event: KeyLike): number | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.key === "ArrowLeft" || event.key === "ArrowDown") return -1;
  if (event.key === "ArrowRight" || event.key === "ArrowUp") return 1;
  return null;
}
