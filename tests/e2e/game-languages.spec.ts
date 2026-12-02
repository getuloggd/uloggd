import { expect, test, type Page } from "@playwright/test";

/**
 * The game page's language table and the dialog each row opens (the owner,
 * 2026-12-01: "assim como na faixa etária que é possível clicar e ver mais
 * infos"). The unit tests cover the names; only a browser runs the press
 * before hydration, the keyboard, where focus goes when the dialog closes,
 * and whether four columns fit a phone.
 *
 * E2E Game 06 supports English, Japanese, Portuguese (Brazil) and Spanish
 * (Mexico) (`igdb-e2e.ts`). In pt-BR the table names them in Portuguese and
 * lists Portuguese first.
 */

async function open(page: Page) {
  await page.goto("/pt-BR/game/e2e-game-6");
  // The banner comes with hydration and covers the foot of the page.
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
  return languageTable(page);
}

function languageTable(page: Page) {
  return page
    .getByRole("table")
    .filter({ has: page.getByRole("columnheader", { name: "Legendas" }) });
}

async function walk(page: Page) {
  const table = await open(page);
  const dialog = page.getByRole("dialog", { name: "Idioma" });
  const support = (name: string) =>
    dialog.getByRole("listitem").filter({ hasText: name });

  // The reader's language first, in the reader's language, not IGDB's
  // English name; its native name says the same and is not repeated.
  await expect(table.getByRole("rowheader").first()).toHaveText(
    // After the flag, which may be drawn as text.
    /Português \(Brasil\)$/,
  );
  await expect(table).not.toContainText("Portuguese (Brazil)");
  await expect(table.getByRole("rowheader").nth(1)).toHaveText(
    /Inglês\s*English \(US\)$/,
  );
  await expect(table).toContainText("Espanhol (México)");

  // A press before hydration lands on the server's markup and does nothing.
  const portuguese = table.getByRole("button", {
    name: "Português (Brasil)",
    exact: true,
  });
  await expect(async () => {
    if (!(await dialog.isVisible())) await portuguese.click({ timeout: 2_000 });
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await expect(
    dialog.getByRole("heading", { level: 3, name: "Português (Brasil)" }),
  ).toBeVisible();
  await expect(dialog).toContainText("pt-BR");
  await expect(dialog).toContainText("informado pela IGDB");
  await expect(support("Interface")).toContainText("Disponível");
  await expect(support("Áudio")).toContainText("Não informado");
  await expect(support("Legendas")).toContainText("Disponível");
  await expect(
    dialog.getByRole("link", { name: "Ver jogos neste idioma" }),
  ).toHaveAttribute("href", "/pt-BR/search?language=pt-BR");
  // The dialog stays inside the screen, a phone's included.
  const box = await dialog.boundingBox();
  expect(box, "the dialog's box").toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(portuguese).toBeFocused();

  // From the keyboard, on a language heard but not read.
  const japanese = table.getByRole("button", { name: /^Japonês/ });
  await japanese.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("heading", { level: 3, name: "Japonês" }),
  ).toBeVisible();
  await expect(dialog).toContainText("日本語");
  await expect(support("Interface")).toContainText("Não informado");
  await expect(support("Áudio")).toContainText("Disponível");
  await expect(support("Legendas")).toContainText("Não informado");
  await expect(
    dialog.getByRole("link", { name: "Ver jogos neste idioma" }),
  ).toHaveAttribute("href", "/pt-BR/search?language=ja-JP");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(japanese).toBeFocused();

  // A press anywhere on a row opens it too, the ticks included.
  await table
    .getByRole("row")
    .filter({ hasText: "Espanhol (México)" })
    .getByRole("cell")
    .first()
    .click();
  await expect(
    dialog.getByRole("heading", { level: 3, name: "Espanhol (México)" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}

test("a language row opens its dialog, by press and by keyboard", async ({
  page,
}) => {
  await walk(page);
});

test("the language table and its dialog fit a 390px phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await walk(page);
  const table = languageTable(page);
  const fits = await table.evaluate((node) => {
    const wrap = node.parentElement!;
    return {
      table: node.scrollWidth <= wrap.clientWidth + 1,
      page:
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    };
  });
  expect(fits, "four columns inside the panel, and no sideways page").toEqual({
    table: true,
    page: true,
  });
});
