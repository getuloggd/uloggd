import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * The developer portal, as somebody building an integration goes through
 * it: an app, its permissions, a key shown once, and the way out again.
 */
test.describe("developer portal", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });

  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    await Promise.all(accounts.map((account) => destroyAccount(account)));
    accounts.length = 0;
  });

  test("signed out, the portal asks for an account first", async ({ page }) => {
    await page.goto("/pt-BR/developers/applications");
    await expect(page).toHaveURL(/\/pt-BR\/login\?next=/);
  });

  test("an app, its permissions and a key, from creation to deletion", async ({
    page,
    context,
  }) => {
    const account = await createAccount("portal");
    accounts.push(account);
    await signIn(context, account);

    // The settings tab that held keys sends people to the portal now.
    await page.goto("/pt-BR/settings?tab=developer");
    await expect(page).toHaveURL(/\/pt-BR\/developers\/applications$/);
    await expect(
      page.getByRole("heading", { name: "Aplicativos", exact: true }),
    ).toBeVisible();
    // The cookie banner sits over the foot of the page, where the key list is.
    const consent = page.getByRole("button", {
      name: "Continuar com necessários",
    });
    if (await consent.isVisible()) await consent.click();

    // Creating needs a name and the terms.
    await page.getByRole("button", { name: "Novo aplicativo" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Nome").fill("Bot de teste");
    const create = dialog.getByRole("button", { name: "Criar" });
    await expect(create).toBeDisabled();
    await dialog.getByRole("checkbox").click();
    await create.click();
    await expect(page).toHaveURL(
      /\/pt-BR\/developers\/applications\/[0-9a-f-]{36}$/,
    );
    await expect(
      page.getByRole("heading", { name: "Bot de teste" }),
    ).toBeVisible();

    // Permissions, saved.
    await page.getByRole("link", { name: "Permissões" }).click();
    await page.getByRole("checkbox", { name: "Biblioteca: ler" }).click();
    await page.getByRole("button", { name: "Salvar permissões" }).click();
    await expect(page.getByRole("status")).toHaveText("Salvo");

    // A key, its expiry chosen in the site's own menu, its token shown once.
    await page.getByRole("link", { name: "Chaves" }).click();
    await expect(page.locator("select")).toHaveCount(0);
    await page.getByLabel("Nome").fill("Produção");
    await page.getByRole("button", { name: "Expira em" }).click();
    await page.getByRole("menuitem", { name: "Nunca" }).click();
    await expect(page.getByRole("button", { name: "Expira em" })).toContainText(
      "Nunca",
    );
    await page.getByRole("button", { name: "Criar chave" }).click();
    const token = page.locator("code", { hasText: /^ulg_live_[0-9a-f]{32}$/ });
    await expect(token).toBeVisible();
    const issued = (await token.textContent())!;

    // The key answers the API with the app's permission.
    const me = await page.request.get("/api/v1/me", {
      headers: { authorization: `Bearer ${issued}` },
    });
    expect(me.status()).toBe(200);
    expect((await me.json()).key.scopes).toEqual(["library.read"]);

    // Revoked, it stops at once.
    await page.reload();
    await expect(token).toHaveCount(0);
    // The cookie banner comes up after hydration, over the foot of the page
    // where the key list ends; it is accepted once it is there.
    await consent.click({ timeout: 5_000 }).catch(() => {});
    await page.getByRole("button", { name: "Revogar" }).click();
    await expect(page.getByText("Revogada")).toBeVisible();
    const after = await page.request.get("/api/v1/me", {
      headers: { authorization: `Bearer ${issued}` },
    });
    expect(after.status()).toBe(401);

    // Deleting asks for the name.
    await page.getByRole("link", { name: "Informações gerais" }).click();
    await page.getByRole("button", { name: "Excluir", exact: true }).click();
    const confirm = page.getByRole("dialog");
    const forGood = confirm.getByRole("button", {
      name: "Excluir para sempre",
    });
    await expect(forGood).toBeDisabled();
    await confirm.getByRole("textbox").fill("Bot de teste");
    await forGood.click();
    await expect(page).toHaveURL(/\/pt-BR\/developers\/applications$/);
    await expect(page.getByText("Nenhum aplicativo ainda")).toBeVisible();
  });

  test("another account's app is a 404", async ({ page, context, browser }) => {
    const owner = await createAccount("portalowner");
    const stranger = await createAccount("portalstranger");
    accounts.push(owner, stranger);

    await signIn(context, owner);
    const made = await page.request.post("/api/v1/account/apps", {
      data: { name: "Só meu" },
    });
    expect(made.status()).toBe(201);
    const { data } = await made.json();

    const strangerContext = await browser.newContext();
    await signIn(strangerContext, stranger);
    const strangerPage = await strangerContext.newPage();
    const response = await strangerPage.goto(
      `/pt-BR/developers/applications/${data.id}`,
    );
    expect(response?.status()).toBe(404);
    await strangerContext.close();
  });
});
