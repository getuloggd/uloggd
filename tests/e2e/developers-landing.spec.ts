import { expect, test, type Page } from "@playwright/test";

/**
 * /developers, signed out: the page presents the public API in each
 * language, and its docs button opens the documentation.
 */

const LANGS = [
  {
    lang: "pt-BR",
    consent: "Continuar com necessários",
    ideas: "Do bot da sua comunidade ao seu próprio app",
  },
  {
    lang: "en",
    consent: "Continue with necessary",
    ideas: "From your community's bot to your own app",
  },
  {
    lang: "es",
    consent: "Continuar con los necesarios",
    ideas: "Del bot de tu comunidad a tu propia app",
  },
] as const;

/** The banner comes up after hydration, over the foot of the page. */
async function dismissCookies(page: Page, name: string) {
  await page
    .getByRole("button", { name })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

for (const { lang, consent, ideas } of LANGS)
  test(`the landing presents the API in ${lang}`, async ({ page }) => {
    const response = await page.goto(`/${lang}/developers`);
    expect(response?.status()).toBe(200);
    await dismissCookies(page, consent);
    const heading = page.getByRole("heading", { level: 2, name: ideas });
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeVisible();
  });

test("the docs button opens the documentation", async ({ page }) => {
  await page.goto("/pt-BR/developers");
  await dismissCookies(page, "Continuar com necessários");

  const guide = page.getByRole("link", {
    name: "Ler a documentação",
    exact: true,
  });
  await expect(guide).toHaveAttribute("href", "/pt-BR/developers/docs");
  // A 200 rather than a page that streamed a not-found body.
  const answer = await page.request.get("/pt-BR/developers/docs");
  expect(answer.status()).toBe(200);

  await guide.click();
  await expect(page).toHaveURL(/\/pt-BR\/developers\/docs$/);
});
