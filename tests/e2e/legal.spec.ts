import { expect, test } from "@playwright/test";

/**
 * The legal documents, in the API reference's frame, and the way to them from
 * the cookie settings.
 */
test("the full policy opens as a page, and the cookie dialog closes", async ({
  page,
}) => {
  await page.goto("/pt-BR");
  await page
    .locator(".cookie-banner")
    .getByRole("button", { name: "Configurações" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Configurações de cookies" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("link", { name: "Ler política completa" }).click();
  await expect(page).toHaveURL(/\/pt-BR\/legal\/cookies$/);
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("heading", { level: 1, name: "Política de Cookies" }),
  ).toBeVisible();
});

test("a legal document lists the others and its own sections, with no way 'back'", async ({
  page,
}, testInfo) => {
  await page.goto("/pt-BR/legal/terms");
  await expect(
    page.getByRole("heading", { level: 1, name: "Termos de Uso" }),
  ).toBeVisible();
  // No "Voltar ao início": the site's own navigation is beside it.
  await expect(page.getByRole("link", { name: /Voltar/ })).toHaveCount(0);
  if (testInfo.project.name.startsWith("desktop")) {
    const documents = page.locator("#nd-sidebar");
    for (const name of [
      "Termos de Uso",
      "Política de Privacidade",
      "Política de Cookies",
      "Segurança Infantil",
    ])
      await expect(documents.getByRole("link", { name })).toBeVisible();
    // The index of this page's sections, as the reference has.
    await expect(page.locator("#nd-toc a").first()).toBeVisible();
  } else {
    // On a phone, the same page-list button the reference has.
    await expect(page.locator(".docs-mobile-pages-trigger")).toContainText(
      "Documentos legais",
    );
  }
  if (process.env.LEGAL_SHOT)
    await page.screenshot({
      path: `${process.env.LEGAL_SHOT}-${testInfo.project.name}.png`,
    });
});
