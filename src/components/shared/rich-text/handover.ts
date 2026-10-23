/** How the compact field's plain textarea has focus, when it has it. */
export type ShellFocus = {
  /** A person put it there (a tap, a click, Tab), not `autoFocus`. */
  touched: boolean;
  /** A finger can be the pointer here (`any-pointer: coarse`). */
  coarsePointer: boolean;
};

/**
 * Whether the plain field the server drew keeps its place when the
 * editor's chunk arrives (docs/architecture/rich-text.md, section 3), as a
 * pure function so each case can be tested:
 *
 * - someone who typed in it keeps it until they leave it: the editor never
 *   takes over in the middle of a word or an IME composition;
 * - under a finger, a person's focus alone keeps it: removing the focused
 *   field closes the soft keyboard (iOS Safari), and the editor's focus
 *   from script does not open it again, so they would have to tap twice;
 * - a field `autoFocus` focused and nobody touched since is handed over at
 *   once, finger or not: nothing would ever make it leave, and every reply
 *   form would stay a textarea;
 * - so is a field focused under a mouse, or not focused at all.
 */
export function keepsShell({
  typing,
  focus,
}: {
  typing: boolean;
  focus: ShellFocus | null;
}): boolean {
  if (typing) return true;
  return Boolean(focus && focus.touched && focus.coarsePointer);
}
