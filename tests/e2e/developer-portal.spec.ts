import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { ARCADE_DEVELOPER_TERMS_VERSION } from "@/features/legal/legal-versions";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import {
  FIXTURE_LISTING,
  createPublisher,
  signInVerified,
} from "./fixtures/arcade";

/**
 * The developer portal, as somebody building an integration goes through
 * it: an app, its permissions, a key shown once, and the way out again.
 */
test.describe("developer portal", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });

  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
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
    // The cookie banner comes up after hydration, over the foot of the page
    // where the save buttons and the key list are; accepted once it is there.
    const consent = page.getByRole("button", {
      name: "Continuar com necessários",
    });
    await consent.click({ timeout: 5_000 }).catch(() => {});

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
    // The app is named in the sidebar's switcher, its page by its section.
    await expect(
      page.getByRole("button", { name: "Trocar de aplicativo" }),
    ).toContainText("Bot de teste");
    await expect(
      page.getByRole("heading", { name: "Informações gerais" }),
    ).toBeVisible();

    // Permissions, saved.
    await page.getByRole("link", { name: "Permissões" }).click();
    await page.getByRole("checkbox", { name: "Biblioteca: ler" }).click();
    await page.getByRole("button", { name: "Salvar permissões" }).click();
    // The form's own status: the shell keeps other, empty live regions (the
    // gallery's upload tray) on every signed-in page.
    await expect(
      page.getByRole("status").filter({ hasText: "Salvo" }),
    ).toHaveText("Salvo");

    // A key, its expiry chosen in the site's own select, its token shown
    // once.
    await page.getByRole("link", { name: "Chaves" }).click();
    await expect(page.locator("select")).toHaveCount(0);
    await page.getByLabel("Nome").fill("Produção");
    const expiry = page.getByRole("combobox", { name: "Expira em" });
    await expiry.click();
    await page.getByRole("option", { name: "Nunca" }).click();
    await expect(expiry).toContainText("Nunca");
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

  test("another account's app is not found", async ({
    page,
    context,
    browser,
  }) => {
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
    // The API refuses it as if it did not exist; the page says as much and
    // never shows the app's name.
    const read = await strangerPage.request.get(
      `/api/v1/account/apps/${data.id}`,
    );
    expect(read.status()).toBe(404);
    await strangerPage.goto(`/pt-BR/developers/applications/${data.id}`);
    await expect(
      strangerPage.getByRole("heading", { name: "Aplicativo não encontrado" }),
    ).toBeVisible();
    await expect(strangerPage.getByText("Só meu")).toHaveCount(0);
    await strangerContext.close();
  });
});

/**
 * Where an app's Arcade game stands, without opening the app: the home's
 * row with the next step, the grid's badge, and deleting an app whose game
 * is still on Arcade (refused, with the way to remove it first). Then a read
 * of the apps that fails, said as a failure with a retry.
 */
test.describe("developer portal and Arcade", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });

  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("the home and the grid say where the game stands and what to do next", async ({
    page,
    context,
  }) => {
    const publisher = await createPublisher("portalarc");
    accounts.push(publisher);
    // Arcade asks for the second factor, and so does the portal of an
    // account that has one.
    await signInVerified(context, publisher);

    const made = await page.request.post("/api/v1/account/apps", {
      data: { name: "Neon Portal" },
    });
    expect(made.status()).toBe(201);
    const { data: app } = await made.json();
    const enabled = await page.request.post(
      `/api/v1/account/apps/${app.id}/arcade`,
      {
        data: {
          slug: `portal-${randomBytes(3).toString("hex")}`,
          terms_version: ARCADE_DEVELOPER_TERMS_VERSION,
        },
      },
    );
    expect(enabled.status()).toBe(201);

    // Arcade on, nothing else: the store page comes first.
    await page.goto("/pt-BR/developers/home");
    await page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});
    const row = page.locator(`[data-arcade-row="${app.id}"]`);
    await expect(
      page.getByRole("heading", { name: "Seus jogos no Arcade" }),
    ).toBeVisible();
    await expect(row).toHaveAttribute("data-next-step", "no_listing");
    await expect(row).toContainText(
      "Próximo passo: preencher a página da loja.",
    );
    await expect(
      row.getByRole("link", { name: "Abrir a página da loja" }),
    ).toHaveAttribute(
      "href",
      `/pt-BR/developers/applications/${app.id}/arcade/listing`,
    );

    // A store page drafted and a draft release: check, test and send.
    const listing = await page.request.put(
      `/api/v1/account/apps/${app.id}/arcade/listing`,
      { data: FIXTURE_LISTING },
    );
    expect(listing.ok()).toBe(true);
    const release = await page.request.post(
      `/api/v1/account/apps/${app.id}/arcade/releases`,
      {
        data: {
          entry_url: `https://portal-${randomBytes(3).toString("hex")}.example.com/`,
          capabilities: [],
          scopes: [],
          orientation: "any",
          platforms: ["desktop"],
          third_parties: [],
          data_events_url: null,
          notes: "",
        },
      },
    );
    expect(release.ok()).toBe(true);
    await page.reload();
    await expect(row).toHaveAttribute("data-next-step", "draft_release");
    await expect(row).toContainText(
      "Próximo passo: verificar a URL, testar e enviar para revisão.",
    );
    await expect(
      row.getByRole("link", { name: "Ver lançamentos" }),
    ).toHaveAttribute(
      "href",
      `/pt-BR/developers/applications/${app.id}/arcade/releases`,
    );

    // A second Arcade app with a long name, for the width check below.
    const long = await page.request.post("/api/v1/account/apps", {
      data: {
        name: "Um aplicativo com um nome bem comprido para ver a quebra",
      },
    });
    expect(long.status()).toBe(201);
    const { data: longApp } = await long.json();
    const longEnabled = await page.request.post(
      `/api/v1/account/apps/${longApp.id}/arcade`,
      {
        data: {
          slug: `portal-${randomBytes(3).toString("hex")}`,
          terms_version: ARCADE_DEVELOPER_TERMS_VERSION,
        },
      },
    );
    expect(longEnabled.status()).toBe(201);

    // The grid: its header, the game pad on the Arcade app's tile, and the
    // size the reader chose, kept on this browser.
    await page.goto("/pt-BR/developers/applications");
    await expect(
      page.getByRole("heading", { name: "Aplicativos", exact: true }),
    ).toBeVisible();
    const tile = page.locator(`[data-app-tile="${app.id}"]`);
    await expect(tile.locator("[data-arcade-badge]")).toHaveAttribute(
      "data-arcade-badge",
      "draft",
    );
    await expect(tile).toContainText("Arcade: Ainda não publicado");
    // A long name is cut, and the screen-reader text after it never widens
    // the page (it once did, by 270px at 390).
    const viewport = page.viewportSize()!;
    for (const width of [390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        ),
      ).toBe(false);
    }
    await page.setViewportSize(viewport);
    const large = page.getByRole("button", { name: "Grande", exact: true });
    await large.click();
    await expect(large).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Grande", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");

    // The app's page: its switcher names it, and lists the account's apps.
    await tile.click();
    const switcher = page.getByRole("button", { name: "Trocar de aplicativo" });
    await expect(switcher).toContainText("Neon Portal");
    await switcher.click();
    await expect(
      page.getByRole("menuitem", { name: "Neon Portal" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // Deleting it is refused while the game is on Arcade, before the
    // attempt, with the way to remove the game first.
    await page.getByRole("button", { name: "Excluir", exact: true }).click();
    const confirm = page.getByRole("dialog");
    await expect(confirm).toContainText(
      "Remova o jogo do Arcade primeiro e depois exclua o aplicativo.",
    );
    await confirm.getByRole("textbox").fill("Neon Portal");
    await expect(
      confirm.getByRole("button", { name: "Excluir para sempre" }),
    ).toBeDisabled();
    await confirm.getByRole("link", { name: "Abrir o Arcade" }).click();
    await expect(page).toHaveURL(
      new RegExp(
        `/pt-BR/developers/applications/${app.id}/arcade#arcade-remove$`,
      ),
    );
    await expect(
      page.getByRole("heading", { name: "Remover do Arcade" }),
    ).toBeVisible();

    // The database refuses it too, as the conflict it is.
    const refused = await page.request.delete(`/api/v1/account/apps/${app.id}`);
    expect(refused.status()).toBe(409);
    expect((await refused.json()).error.reason).toBe(
      "remove_from_arcade_first",
    );
  });

  test("a failed read of the apps is said as a failure, with a retry", async ({
    page,
    context,
  }) => {
    const account = await createAccount("portalfail");
    accounts.push(account);
    await signIn(context, account);

    let failing = true;
    await page.route("**/api/v1/account/apps", async (route) => {
      if (!failing) return route.continue();
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "internal",
            message: "The request could not be completed.",
          },
        }),
      });
    });

    await page.goto("/pt-BR/developers/applications");
    const failure = page.locator(".load-error");
    await expect(failure).toContainText(
      "Não deu para carregar seus aplicativos.",
    );
    await expect(page.locator("[aria-busy=true]")).toHaveCount(0);

    await page.goto("/pt-BR/developers/home");
    await expect(failure).toContainText(
      "Não deu para carregar seus aplicativos.",
    );

    // Tentar de novo reads again, and the page is what the account has.
    failing = false;
    await page.getByRole("button", { name: "Tentar de novo" }).click();
    await expect(failure).toHaveCount(0);
    await expect(
      page.getByText("Você ainda não tem aplicativos."),
    ).toBeVisible();
  });
});
