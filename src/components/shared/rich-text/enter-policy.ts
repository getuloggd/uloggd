import type { EnterPolicy } from "@/shared/text/markdown/dialects";

/**
 * What one press of Enter does in a compact editor
 * (docs/architecture/rich-text.md, section 3, and the owner's decision of
 * 2026-10-22):
 *
 * - `default`: the editor's own Enter, which continues a list or a code
 *   block (and leaves the code block on the third Enter), or what a
 *   suggestion list does with it;
 * - `send`: the field's send, after the save check;
 * - `break`: a line break, written as `\n`;
 * - `newline`: a new line inside a code block;
 * - `none`: nothing.
 */
export type EnterAction = "default" | "send" | "break" | "newline" | "none";

export type EnterContext = {
  policy: EnterPolicy;
  shift: boolean;
  /** Ctrl, or Cmd on a Mac. */
  mod: boolean;
  alt?: boolean;
  /** An IME composition is open (`isComposing`, or `keyCode` 229). */
  composing: boolean;
  /** A suggestion list is open with people in it. */
  suggesting: boolean;
  inList: boolean;
  inCode: boolean;
  /** The main pointer is fine (a mouse or a trackpad), not a finger. */
  finePointer: boolean;
  /** The field has somewhere to send to. */
  canSend: boolean;
};

/**
 * The decision, as a pure function so every case can be tested:
 *
 * - while composing, Enter belongs to the IME, and nothing is ever sent;
 * - the full editors (`paragraph`) keep the editor's own Enter;
 * - Mod+Enter sends wherever the field can send, except while a suggestion
 *   list is open;
 * - in a code block Enter continues the code and Shift+Enter adds a line to
 *   it; in a list Enter continues the list;
 * - `submit` (one line): Enter sends, Shift+Enter does nothing;
 * - Shift+Enter breaks the line;
 * - `send`: Enter sends on a fine pointer and breaks the line under a
 *   finger, where the send button sends;
 * - `break`: Enter breaks the line.
 *
 * With a suggestion list open, Enter is the list's (it picks a person).
 */
export function enterAction(context: EnterContext): EnterAction {
  const { policy, shift, mod, alt, composing, suggesting } = context;
  if (composing || alt) return "default";
  if (policy === "paragraph") return "default";
  if (mod && !shift) {
    if (suggesting) return "none";
    return context.canSend ? "send" : "default";
  }
  if (mod) return "default";
  if (suggesting && !shift) return "default";
  if (context.inCode) return shift ? "newline" : "default";
  if (context.inList && !shift) return "default";
  if (policy === "submit") {
    if (shift) return "none";
    return context.canSend ? "send" : "none";
  }
  if (shift) return "break";
  if (policy === "send" && context.finePointer && context.canSend)
    return "send";
  return "break";
}

/**
 * Whether a key event belongs to an open composition: `isComposing`, or
 * the 229 a browser reports for a key an IME took (the pattern in
 * `settings-parts.tsx`).
 */
export function isComposingKey(event: {
  isComposing?: boolean;
  keyCode?: number;
}) {
  return Boolean(event.isComposing) || event.keyCode === 229;
}
