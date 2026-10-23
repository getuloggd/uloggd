import type { Editor, JSONContent } from "@tiptap/core";

/**
 * Text written at the caret as typing it would write it, with the marks
 * there (an emoji from the picker, an `@` that opens the people list),
 * focus back in the text.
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

/**
 * Blocks put after the block the caret is in, at the top of the document:
 * a table or a wrapper is never put inside a list or a quote, where the
 * codec could not write a source block back.
 */
export function insertBlocks(editor: Editor, blocks: JSONContent[]) {
  const { $from } = editor.state.selection;
  const at = $from.depth > 0 ? $from.after(1) : $from.pos;
  return editor.chain().focus().insertContentAt(at, blocks).run();
}
