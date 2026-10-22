import { expect, test } from "@playwright/test";

/**
 * The sign-in pages are only their card (the owner's decision of
 * 2026-10-21): no sidebar, header or footer, one way out to the home page,
 * and the other way in on the line under the title.
 */

const noSideways = () =>
  document.documentElement.scrollWidth <= window.innerWidth;

test("the sign-in page draws no shell and has one way out", async ({
  page,
}) => {
  await page.goto("/pt-BR/login");
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("Entrar");
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(page.locator(".content-header")).toHaveCount(0);
  await expect(page.locator("footer")).toHaveCount(0);
  // A plain link to the home page: the owner's exception to "no back
  // buttons", for pages with no other way out.
  const exit = page.getByRole("link", { name: "Voltar ao site" });
  await expect(exit).toHaveAttribute("href", "/pt-BR");
  await expect(page.getByRole("link", { name: /Voltar/ })).toHaveCount(1);
  expect(await page.evaluate(noSideways)).toBe(true);

  // The other way in, under the title, both ways.
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(title).toHaveText("Criar conta");
  await expect(page.getByLabel("Confirmar senha")).toBeVisible();
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(title).toHaveText("Entrar");

  // A forgotten password keeps the frame and the way back to signing in.
  await page.getByRole("button", { name: "Esqueceu a senha?" }).click();
  await expect(title).toHaveText("Esqueci a senha");
  await expect(
    page.getByRole("button", { name: "Entrar", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(noSideways)).toBe(true);
});

test("a new password is set in the same frame", async ({ page }) => {
  await page.goto("/pt-BR/auth/reset-password");
  await expect(
    page.getByRole("heading", { level: 1, name: "Defina uma nova senha" }),
  ).toBeVisible();
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Voltar ao site" }),
  ).toHaveAttribute("href", "/pt-BR");
});
