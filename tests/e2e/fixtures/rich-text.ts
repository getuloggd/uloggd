import { expect, type Locator } from "@playwright/test";

/**
 * Writes `text` into a rich text field (docs/architecture/rich-text.md): a
 * comment, and later a bio or a description. The server draws a textarea
 * that the editor replaces once its chunk arrives; this waits for the
 * editor, so a spec writes where a person would, then clears it and types
 * the text key by key (so the live formatting runs as it does for a
 * person), each line break as Shift+Enter, since Enter sends a comment on a
 * computer.
 *
 * `field` is the field's textbox found by its label,
 * `page.getByRole("textbox", { name: "Inicie uma conversa" })`, which names
 * the textarea and the editor alike.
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
