import { expect, test, type Page } from "@playwright/test";

/**
 * Tab in the source fields (the owner's request of 2026-10-24), on the
 * editors' test page (`/harness/rich-text`, which only the harness serves):
 * inside a fenced code block Tab writes a tab and Shift+Tab takes one
 * back; anywhere else Tab leaves the field for the next control, as a
 * keyboard expects. The comment section shows what its field sent, so this
 * reads the stored text rather than the editor's markup.
 */

const PAGE = "/pt-BR/harness/rich-text";

/** The harness's comment, once its editor has taken the plain field's place. */
async function commentEditor(page: Page) {
  await page.goto(PAGE);
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
  const comment = page.getByRole("region", { name: "Comentário", exact: true });
  const text = comment.locator('[contenteditable="true"][role="textbox"]');
  await expect(text).toBeVisible({ timeout: 15_000 });
  await expect(comment.locator("textarea, input[type=text]")).toHaveCount(0);
  return { comment, text };
}

test.describe("Tab in a comment", () => {
  // Keys from a keyboard: the desktop project.
  test.skip(({ isMobile }) => isMobile, "a keyboard's keys, on the desktop");

  test("writes a tab in a code block, and leaves the field anywhere else", async ({
    page,
  }) => {
    const { comment, text } = await commentEditor(page);
    await text.click();
    await page.keyboard.type("```");
    await page.keyboard.press("Shift+Enter");
    // Two levels in and one back out: the line of code starts with a tab.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.type("x");
    await expect(text).toBeFocused();
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("```");
    // Read as written: `toHaveText` would fold the tab away with the
    // other spaces.
    const lines = text.locator("[data-line]");
    await expect
      .poll(() => lines.allTextContents())
      .toEqual(["```", "\tx", "```"]);

    // What is sent holds the tab itself.
    await comment.getByRole("button", { name: "Enviar" }).click();
    const sent = comment.getByRole("status", { name: "Texto enviado" });
    await expect(sent).toHaveAttribute("data-count", "1");
    await expect(sent).toHaveAttribute("data-state", "sent");
    expect(await sent.textContent()).toBe("```\n\tx\n```");

    // Outside a code block Tab is the page's: the focus moves on to the
    // first button in the field's corner, the formatting guide's (the emoji
    // button after it), and nothing is written.
    await text.click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("fora");
    await page.keyboard.press("Tab");
    await expect(text).not.toBeFocused();
    await expect(
      comment.getByRole("button", { name: "Formatação aceita" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      comment.getByRole("button", { name: "Inserir emoji" }),
    ).toBeFocused();
    await expect.poll(() => lines.allTextContents()).toEqual(["fora"]);
  });
});
