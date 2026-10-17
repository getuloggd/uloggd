import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
  type TestAccount,
} from "./fixtures/account";

test.describe("drafts", () => {
  test.skip(!canSignIn, "needs a database fixture connection");
  test.setTimeout(120_000);
  let owner: TestAccount;
  test.beforeEach(async ({ context }) => {
    owner = await createAccount("drafts");
    await signIn(context, owner);
  });
  test.afterEach(async () => {
    if (owner) await destroyAccount(owner);
  });

  test("a review saved as a draft is listed, filtered, reopened filled in and deleted", async ({
    page,
  }) => {
    await page.goto("/pt-BR/game/e2e-game-1?review=1");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Escrever nova avaliação" }).click();
    const title = page.getByPlaceholder(
      "Dê um título à sua experiência (opcional)",
    );
    await title.fill("Unfinished thoughts");
    const saved = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/drafts") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Salvar rascunho" }).click();
    expect((await saved).ok()).toBe(true);

    await page.goto("/pt-BR/drafts");
    await page.waitForLoadState("networkidle");
    const row = page.locator(".drafts-list > li", {
      hasText: "Unfinished thoughts",
    });
    await expect(row).toBeVisible();

    // Another kind's tab has nothing; the review's own tab has it back.
    const filtered = page.waitForResponse((response) =>
      response.url().includes("/api/v1/drafts?"),
    );
    await page
      .getByRole("navigation", { name: "Tipos de rascunho" })
      .getByRole("button", { name: /Capturas/ })
      .click();
    await filtered;
    await expect(row).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Nenhum rascunho deste tipo" }),
    ).toBeVisible();
    await page
      .getByRole("navigation", { name: "Tipos de rascunho" })
      .getByRole("button", { name: /Avaliações/ })
      .click();
    await expect(row).toBeVisible();

    await row.locator(".drafts-row").click();
    await expect(page).toHaveURL(/\/game\/e2e-game-1\?review=1&draft=/, {
      timeout: 20_000,
    });
    await expect(
      page.getByPlaceholder("Dê um título à sua experiência (opcional)"),
    ).toHaveValue("Unfinished thoughts");

    await page.goto("/pt-BR/drafts");
    await page.waitForLoadState("networkidle");
    await row
      .getByRole("button", { name: "Excluir: Unfinished thoughts" })
      .click();
    const removed = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/drafts/") &&
        response.request().method() === "DELETE",
    );
    await row.getByRole("button", { name: "Excluir", exact: true }).click();
    expect((await removed).ok()).toBe(true);
    await expect(row).toHaveCount(0);
    // Back on every kind, so the page's own empty state, not a tab's.
    await expect(
      page.getByRole("heading", { name: "Nenhum rascunho", exact: true }),
    ).toBeVisible();
  });

  test("a list made as a draft is listed with lists and stays private", async ({
    baseURL,
    browser,
    context,
    page,
  }) => {
    const made = await context.request.post("/api/v1/lists", {
      data: { name: "Half a list", draft: true },
    });
    expect(made.ok(), await made.text()).toBe(true);
    const list = (await made.json()).data;

    await page.goto("/pt-BR/drafts");
    await page.waitForLoadState("networkidle");
    await page
      .getByRole("navigation", { name: "Tipos de rascunho" })
      .getByRole("button", { name: /Listas/ })
      .click();
    await expect(
      page.locator(".drafts-list > li", { hasText: "Half a list" }),
    ).toBeVisible();

    const stranger = await browser.newContext({ baseURL });
    try {
      const answer = await stranger.request.get(
        `/api/v1/lists/${list.public_id ?? list.id}`,
      );
      expect(answer.ok()).toBe(false);
    } finally {
      await stranger.close();
    }
  });
});
