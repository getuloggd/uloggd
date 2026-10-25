import type { Editor } from "@tiptap/core";

/**
 * Text written at the caret as typing it would write it (an emoji from the
 * picker, an `@` that opens the people list), focus back in the text.
 */
export function typeText(editor: Editor, text: string) {
  return editor
    .chain()
    .focus()
    .command(({ tr }) => {
      tr.insertText(text);
      return true;
    })
    .run();
}
