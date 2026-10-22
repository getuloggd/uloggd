/**
 * Writes `text` at the caret of a text field, over its selection if it has
 * one, as typing it would, and leaves focus there with the caret after it:
 * how `EmojiButton`'s emoji reaches a plain textarea or input.
 *
 * The browser's own insertion goes first, so undo takes the emoji back and
 * the field hears an `input` event (React's `onChange`). Where a browser has
 * none, the text is set in place and the event sent by hand.
 */
export function insertAtCaret(
  field: HTMLTextAreaElement | HTMLInputElement,
  text: string,
) {
  field.focus();
  // Deprecated in name only: it is still the one insertion every browser
  // keeps in the field's undo history.
  if (document.execCommand("insertText", false, text)) return;
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? start;
  field.setRangeText(text, start, end, "end");
  field.dispatchEvent(new Event("input", { bubbles: true }));
}
