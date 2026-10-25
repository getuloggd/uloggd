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
      'input, textarea, select, [contenteditable=""], [contenteditable="true"]',
    ),
  );
}

export function workspaceCommand(
  event: KeyLike,
  typing: boolean,
): WorkspaceCommand | null {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  // Escape is the workspace's from a field too, the text block's long
  // editor included: it leaves a plain Escape uncancelled (`EscapeGoesOn`,
  // as CodeMirror's did), so the focus goes back to the block. The Escape
  // that closes its people or emoji list never gets here.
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

/** Twelfths a focused divider moves for a key, or null when it ignores it. */
export function dividerStep(event: KeyLike): number | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.key === "ArrowLeft" || event.key === "ArrowDown") return -1;
  if (event.key === "ArrowRight" || event.key === "ArrowUp") return 1;
  return null;
}
