import { expect, test, type Page } from "@playwright/test";

/**
 * An add-on says what it is and leads back to its game, on its page and on
 * its search card. E2E Game 45 is the fixtures' expansion of E2E Game 01
 * (src/integrations/igdb/igdb-e2e.ts); every other fixture is a main game.
 */

async function openSearch(page: Page, path: string) {
  await page.goto(path);
  await expect(
    page.locator('.catalog-search-page[data-hydrated="true"]'),
  ).toBeVisible({ timeout: 12_000 });
}

test("an expansion's details start with its base game and its category", async ({
  page,
}) => {
  await page.goto("/pt-BR/game/e2e-game-45");
  const rows = page.locator("dl.game-details > div");
  await expect(rows.nth(0).locator("dt")).toHaveText("Jogo base");
  await expect(
    rows.nth(0).getByRole("link", { name: "E2E Game 01" }),
  ).toHaveAttribute("href", "/pt-BR/game/e2e-game-1");
  await expect(rows.nth(1).locator("dt")).toHaveText("Categoria");
  await expect(
    rows.nth(1).getByRole("link", { name: "Expansão" }),
  ).toHaveAttribute("href", "/pt-BR/search?types=2");
});

test("a main game's details have no lineage rows", async ({ page }) => {
  await page.goto("/pt-BR/game/e2e-game-1");
  const details = page.locator("dl.game-details");
  await expect(details.locator("dt").first()).toHaveText("Lançamento");
  await expect(details).not.toContainText("Jogo base");
  await expect(details).not.toContainText("Categoria");
});

test("search cards tag what is not a main game", async ({ page }) => {
  await openSearch(page, "/pt-BR/search?q=E2E%20Game%204");
  const card = (slug: string) =>
    page.locator(".quick-game-card", {
      has: page.locator(`a[href="/pt-BR/game/${slug}"]`),
    });
  await expect(card("e2e-game-45").getByText("Expansão")).toBeVisible();
  await expect(card("e2e-game-44")).toBeVisible();
  await expect(card("e2e-game-44").getByText("Expansão")).toHaveCount(0);
  // The category link on the game page lands on the expansion alone.
  await openSearch(page, "/pt-BR/search?types=2");
  await expect(page.locator(".quick-game-card")).toHaveCount(1);
  await expect(card("e2e-game-45")).toBeVisible();
});

for (const [lang, name, long] of [
  ["pt-BR", "Buscar jogos", "Nome do jogo, edição ou expansão…"],
  ["en", "Search games", "Game, edition, or expansion name…"],
  ["es", "Buscar juegos", "Nombre del juego, edición o expansión…"],
] as const) {
  test(`the hero search's placeholder fits a 320px phone (${lang})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openSearch(page, `/${lang}/search`);
    const input = page.getByRole("textbox", { name, exact: true });
    const fit = () =>
      input.evaluate((node: HTMLInputElement) => {
        const style = getComputedStyle(node);
        const context = document.createElement("canvas").getContext("2d")!;
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const room =
          node.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight);
        return {
          text: node.placeholder,
          fits: context.measureText(node.placeholder).width <= room,
        };
      });
    const narrowest = await fit();
    expect(narrowest.fits, narrowest.text).toBe(true);
    await page.setViewportSize({ width: 390, height: 780 });
    const phone = await fit();
    expect(phone.fits, phone.text).toBe(true);
    // Wide enough for the whole sentence from the phone breakpoint up.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(input).toHaveAttribute("placeholder", long);
    expect((await fit()).fits, long).toBe(true);
  });
}
