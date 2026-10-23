import { expect, test, type Page } from "@playwright/test";

/**
 * The game page's ratings dialog, walked with the keyboard (the owner,
 * 2026-10-23: "ser clicável e abrir um modal com infos"). The unit tests
 * render its markup; only a browser runs where focus starts, the arrows,
 * Home and End between the tabs, and where focus goes when it closes.
 *
 * E2E Game 04 has four ratings (`igdb-e2e.ts`). In pt-BR the rail lists
 * ClassInd L, ESRB E10+ and PEGI 3, and "Ver as 4 classificações" opens
 * the dialog on USK 6.
 */

async function walk(page: Page) {
  await page.goto("/pt-BR/game/e2e-game-4");
  // The banner comes with hydration and covers the foot of the page.
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
  const rail = page.locator('[data-game-rail="age"]');
  const esrb = rail.getByRole("button", { name: /ESRB E10\+/ });
  const dialog = page.getByRole("dialog", { name: "Faixa etária" });
  const tab = (name: string) => dialog.getByRole("tab", { name, exact: true });
  const shows = async (name: string) => {
    await expect(tab(name)).toHaveAttribute("aria-selected", "true");
    await expect(tab(name)).toBeFocused();
    await expect(
      dialog.getByRole("heading", { level: 3, name, exact: true }),
    ).toBeVisible();
  };

  // A press before hydration lands on the server's markup and does nothing.
  await expect(async () => {
    if (!(await dialog.isVisible())) await esrb.click({ timeout: 2_000 });
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await shows("ESRB E10+");
  // The dialog and its tab strip stay inside the screen, 320px included.
  const box = await dialog.boundingBox();
  expect(box, "the dialog's box").toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await expect(dialog.getByText("Fantasy Violence")).toBeVisible();
  await expect(dialog.getByText(/fixture kingdom/)).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await shows("PEGI 3");
  await page.keyboard.press("End");
  await shows("USK 6");
  await page.keyboard.press("Home");
  await shows("ClassInd L");
  await page.keyboard.press("ArrowLeft");
  await shows("USK 6");

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(esrb).toBeFocused();

  // The fourth rating is not in the rail: its button opens the dialog on it.
  const more = rail.getByRole("button", { name: "Ver as 4 classificações" });
  await expect(rail.getByRole("button", { name: /USK 6/ })).toHaveCount(0);
  await more.click();
  await expect(dialog).toBeVisible();
  await shows("USK 6");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(more).toBeFocused();
}

test("a rating opens the dialog on it, its tabs walk with the keyboard", async ({
  page,
}) => {
  await walk(page);
});

test("the ratings dialog works the same on a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await walk(page);
});
