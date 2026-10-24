import { expect, type Locator } from "@playwright/test";

/**
 * Writes `text` into a rich text field (docs/architecture/rich-text.md): a
 * comment, a bio, a thought, a description or a note. The server draws a
 * textarea (an input for the one-line thought) that the editor replaces
 * once its chunk arrives; this waits for the editor, so a spec writes where
 * a person would, then clears it and types the text key by key (so the
 * live formatting runs as it does for a person), each line break as
 * Shift+Enter, which breaks the line in every dialect that has lines, since
 * Enter sends a comment on a computer. A thought takes one line.
 *
 * `field` is the field's textbox found by its label,
 * `page.getByRole("textbox", { name: "Inicie uma conversa" })`, which names
 * the textarea and the editor alike. The field's whole box (label, frame,
 * counter) is the `[data-compact-field]` around it.
 */
export async function fillRichText(field: Locator, text: string) {
  await expect(field).toHaveAttribute("contenteditable", "true", {
    timeout: 15_000,
  });
  const page = field.page();
  await field.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  for (const [index, line] of text.split("\n").entries()) {
    if (index > 0) await page.keyboard.press("Shift+Enter");
    await page.keyboard.type(line);
  }
}
