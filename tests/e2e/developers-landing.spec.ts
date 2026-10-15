import { expect, test, type Page } from "@playwright/test";

/**
 * /developers, signed out: the page presents the public API and Arcade in
 * each language, its two product cards take the reader to their sections,
 * the Arcade docs button opens the Arcade guide, and the footer carries the
 * Arcade links beside it.
 */

const LANGS = [
  {
    lang: "pt-BR",
    consent: "Continuar com necessários",
    arcade: "Leve o seu jogo de navegador a quem joga no uloggd",
  },
  {
    lang: "en",
    consent: "Continue with necessary",
    arcade: "Bring your browser game to the people who play on uloggd",
  },
  {
    lang: "es",
    consent: "Continuar con los necesarios",
    arcade: "Lleva tu juego de navegador a quienes juegan en uloggd",
  },
] as const;

/** The banner comes up after hydration, over the foot of the page. */
async function dismissCookies(page: Page, name: string) {
  await page
    .getByRole("button", { name })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

for (const { lang, consent, arcade } of LANGS)
  test(`the landing presents Arcade in ${lang}`, async ({ page }) => {
    const response = await page.goto(`/${lang}/developers`);
    expect(response?.status()).toBe(200);
    await dismissCookies(page, consent);
    const heading = page.getByRole("heading", { level: 2, name: arcade });
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeVisible();
  });

test("the product cards take the reader to the API and to Arcade", async ({
  page,
}) => {
  await page.goto("/pt-BR/developers");
  await dismissCookies(page, "Continuar com necessários");

  await page.getByRole("link", { name: /Conhecer a API/ }).click();
  await expect(page).toHaveURL(/\/pt-BR\/developers#developers-ideas$/);
  await expect(page.locator("#developers-ideas")).toBeInViewport();

  await page.getByRole("link", { name: /Conhecer o Arcade/ }).click();
  await expect(page).toHaveURL(/\/pt-BR\/developers#developers-arcade$/);
  await expect(page.locator("#developers-arcade")).toBeInViewport();
});

test("the Arcade docs button opens the Arcade guide", async ({ page }) => {
  await page.goto("/pt-BR/developers");
  await dismissCookies(page, "Continuar com necessários");

  const guide = page.getByRole("link", {
    name: "Ler a documentação do Arcade",
  });
  await expect(guide).toHaveAttribute("href", "/pt-BR/developers/docs/arcade");
  // A 200 rather than a page that streamed a not-found body.
  const answer = await page.request.get("/pt-BR/developers/docs/arcade");
  expect(answer.status()).toBe(200);

  await guide.click();
  await expect(page).toHaveURL(/\/pt-BR\/developers\/docs\/arcade$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Arcade", exact: true }),
  ).toBeVisible();
});

test("the footer links Arcade, its docs and its developer terms", async ({
  page,
}) => {
  await page.goto("/pt-BR/developers");
  await dismissCookies(page, "Continuar com necessários");

  const footer = page.locator(".platform-footer");
  await footer.scrollIntoViewIfNeeded();
  for (const [name, href] of [
    ["Arcade", "/pt-BR/arcade"],
    ["Documentação do Arcade", "/pt-BR/developers/docs/arcade"],
    [
      "Termos do Arcade para Desenvolvedores",
      "/pt-BR/legal/arcade-developer-terms",
    ],
  ] as const)
    await expect(
      footer.getByRole("link", { name, exact: true }),
    ).toHaveAttribute("href", href);
});
