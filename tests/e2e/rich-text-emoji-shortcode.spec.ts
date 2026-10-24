import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Emoji by `:` in the compact field (the owner's request of 2026-10-24,
 * docs/architecture/rich-text.md, section 5), on the harness's comment
 * (`/harness/rich-text`, which only the harness serves): `:` and two
 * letters list emoji by shortcode, Enter writes the one highlighted, a
 * whole `:shortcode:` becomes its emoji as it is typed, and the text sent
 * holds the emoji itself. Never after a word (`12:30`, `http:`). Runs on
 * the desktop and the phone projects.
 */

const PAGE = "/pt-BR/harness/rich-text";

async function openHarness(page: Page) {
  await page.goto(PAGE);
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

const region = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

const sentText = (section: Locator) =>
  section.getByRole("status", { name: "Texto enviado" });

/** The comment's editor, once it has taken the plain field's place. */
async function commentEditor(page: Page) {
  const comment = region(page, "Comentário");
  const text = comment.locator('[contenteditable="true"][role="textbox"]');
  await expect(text).toBeVisible({ timeout: 15_000 });
  await expect(comment.locator("textarea")).toHaveCount(0);
  return { comment, text };
}

async function expectSent(section: Locator, count: number, text: string) {
  const output = sentText(section);
  await expect(output).toHaveAttribute("data-count", String(count));
  await expect(output).toHaveAttribute("data-state", "sent");
  expect(await output.textContent()).toBe(text);
}

const emojiList = (page: Page) =>
  page.getByRole("listbox", { name: "Emojis para inserir" });

test("`:fi` lists 🔥 first among others, and Enter writes it into the comment", async ({
  page,
}) => {
  await openHarness(page);
  const { comment, text } = await commentEditor(page);
  await text.click();
  await page.keyboard.type("Oi :fi");

  const list = emojiList(page);
  await expect(list).toBeVisible();
  await expect(list).not.toHaveAttribute("aria-busy", "true");
  const options = list.getByRole("option");
  expect(await options.count()).toBeGreaterThan(1);
  await expect(options.first()).toHaveText(":fire:");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await expect(
    comment.getByRole("status").filter({ hasText: "emojis encontrados" }),
  ).toHaveText(`${await options.count()} emojis encontrados`);
  // The text says which emoji is highlighted, as a combobox's input does.
  await expect(text).toHaveAttribute("aria-autocomplete", "list");
  await expect(text).toHaveAttribute(
    "aria-activedescendant",
    (await options.first().getAttribute("id"))!,
  );
  // The list stays inside the window, on a phone too.
  const box = await list.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);

  // Enter picks the emoji, with a space after it; it does not send.
  await page.keyboard.press("Enter");
  await expect(list).toBeHidden();
  await page.keyboard.type("ok");
  await expect(text).toHaveText("Oi 🔥 ok");
  await expect(text).not.toHaveAttribute("aria-activedescendant");
  await expect(text.locator("[data-twemoji]")).toHaveCount(1);
  await expect(sentText(comment)).toHaveAttribute("data-count", "0");

  await comment.getByRole("button", { name: "Enviar" }).click();
  await expectSent(comment, 1, "Oi 🔥 ok");
});

test("a whole `:shortcode:` becomes its emoji as it is typed", async ({
  page,
}) => {
  await openHarness(page);
  const { comment, text } = await commentEditor(page);
  await text.click();
  // The emoji are downloaded with the first shortcode begun; the list
  // showing says they are here.
  await page.keyboard.type("Hoje :fi");
  await expect(emojiList(page)).toBeVisible();
  await page.keyboard.type("re: e :thumbsup: :notreal:");
  await expect(text).toHaveText("Hoje 🔥 e 👍 :notreal:");
  await expect(emojiList(page)).toBeHidden();
  await expect(text.locator("[data-twemoji]")).toHaveCount(2);

  await comment.getByRole("button", { name: "Enviar" }).click();
  await expectSent(comment, 1, "Hoje 🔥 e 👍 :notreal:");
});

test("after a word nothing is listed, and Escape closes the list for that `:`", async ({
  page,
}) => {
  await openHarness(page);
  const { comment, text } = await commentEditor(page);
  await text.click();
  await page.keyboard.type("Às :fi");
  const list = emojiList(page);
  await expect(list).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(text).toBeFocused();
  await page.keyboard.type("r");
  await expect(list).toBeHidden();

  // A time, an address: a colon after a letter or a digit lists nothing.
  await page.keyboard.type(" 12:30 http:ab");
  await expect(list).toBeHidden();
  await expect(text).toHaveText("Às :fir 12:30 http:ab");
  await expect(sentText(comment)).toHaveAttribute("data-count", "0");
});

test.describe("accessibility", () => {
  // Motion off, as in accessibility.spec.ts: axe reads colours mid-fade.
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("the emoji list has no serious accessibility failures", async ({
    page,
  }) => {
    await openHarness(page);
    const { text } = await commentEditor(page);
    await text.click();
    await page.keyboard.type(":sm");
    await expect(emojiList(page)).toBeVisible();

    // Base UI's focus guards are left out, as in rich-text-editor.spec.ts:
    // the library's own, the same on every popup of the site.
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .exclude("[data-base-ui-focus-guard]")
      .analyze();
    const serious = results.violations.filter(
      (violation) =>
        violation.impact === "serious" || violation.impact === "critical",
    );
    const summary = serious
      .map(
        (violation) =>
          `${violation.id} (${violation.impact}, ${violation.nodes.length}x): ${violation.help}\n    ${violation.nodes[0]?.target.join(" ")}`,
      )
      .join("\n  ");
    expect(serious, `\n  ${summary}`).toEqual([]);
  });
});
