import { expect, test, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { ARCADE_DEVELOPER_TERMS_VERSION } from "@/features/legal/legal-versions";
import {
  canSignIn,
  destroyAccount,
  fixtureQuery,
  type TestAccount,
} from "./fixtures/account";
import {
  FIXTURE_LISTING,
  createPublisher,
  creditWait,
  dismissCookies,
  signInVerified,
  withArcadeSettings,
} from "./fixtures/arcade";

/**
 * Who may publish on Arcade, as the portal's overview says it (0130): with
 * open publishing on, an account nobody invited enables Arcade up to the
 * limit of games, and an invited one is told it is invited; an account staff
 * blocked reads why first and cannot enable; and terms that changed since the
 * account accepted them are accepted again from the overview, in a dialog,
 * or from the store page that a submission refused for them, under the
 * refusal.
 *
 * The settings are one row every spec shares, so the specs that change them
 * do it through `withArcadeSettings`, which takes turns with every other
 * worker and project and puts the old values back.
 */

const LANG = "pt-BR";

const overviewPath = (appId: string) =>
  `/${LANG}/developers/applications/${appId}/arcade`;

const newSlug = () => `open-${randomBytes(4).toString("hex")}`;

/** A developer app of the signed-in account, made through the API. */
async function makeApp(page: Page, name: string) {
  const made = await page.request.post("/api/v1/account/apps", {
    data: { name },
  });
  expect(made.status()).toBe(201);
  return ((await made.json()) as { data: { id: string } }).data;
}

/** Turns Arcade on for an app through the API, accepting this build's terms. */
async function enableArcade(page: Page, appId: string) {
  return page.request.post(`/api/v1/account/apps/${appId}/arcade`, {
    data: { slug: newSlug(), terms_version: ARCADE_DEVELOPER_TERMS_VERSION },
  });
}

test.describe("Arcade open publishing", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  const accounts: TestAccount[] = [];
  test.afterEach(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("with open publishing on, an account nobody invited enables Arcade up to the limit, and an invited one is told so", async ({
    page,
    context,
    browser,
  }) => {
    test.setTimeout(120_000);
    const developer = await createPublisher("arcopen", { invited: false });
    accounts.push(developer);
    const invited = await createPublisher("arcinvited");
    accounts.push(invited);
    await signInVerified(context, developer);
    const first = await makeApp(page, "Jogo aberto");
    const second = await makeApp(page, "Outro jogo aberto");

    await withArcadeSettings(
      {
        open_publishing: true,
        open_publishing_min_terms: ARCADE_DEVELOPER_TERMS_VERSION,
        open_publisher_app_limit: 1,
        terms_version: ARCADE_DEVELOPER_TERMS_VERSION,
      },
      async (waited) => {
        creditWait(waited);
        await page.goto(overviewPath(first.id));
        await dismissCookies(page);
        await expect(
          page.getByRole("heading", { name: "Requisitos", exact: true }),
        ).toBeVisible();
        // No invitation is asked for; the games the account holds are.
        await expect(
          page.locator('[data-criterion="allowlisted"]'),
        ).toHaveCount(0);
        await expect(page.locator("[data-arcade-invited]")).toHaveCount(0);
        const count = page.locator('[data-criterion="arcade_apps"]');
        await expect(count).toHaveAttribute("data-ok", "true");
        await expect(count).toContainText("Jogos no Arcade: 0 de 1");

        await page.getByLabel("Endereço na loja").fill(newSlug());
        await page.getByRole("checkbox").click();
        await page.getByRole("button", { name: "Ativar o Arcade" }).click();
        await expect(page.locator("[data-arcade-status]")).toHaveAttribute(
          "data-arcade-status",
          "draft",
        );

        // The second game is over the limit: said, and refused.
        await page.goto(overviewPath(second.id));
        const full = page.locator('[data-criterion="arcade_apps"]');
        await expect(full).toContainText("Jogos no Arcade: 1 de 1");
        await expect(full).not.toHaveAttribute("data-ok");
        await expect(full).toContainText(
          "Você chegou ao limite de jogos no Arcade.",
        );
        await page.getByLabel("Endereço na loja").fill(newSlug());
        await page.getByRole("checkbox").click();
        await expect(
          page.getByRole("button", { name: "Ativar o Arcade" }),
        ).toBeDisabled();
        const refused = await enableArcade(page, second.id);
        expect(refused.status()).toBe(409);
        expect((await refused.json()).error.reason).toBe("arcade_app_limit");

        // An invited account needs no count, and is told it is invited.
        const invitedContext = await browser.newContext();
        try {
          await signInVerified(invitedContext, invited);
          const invitedPage = await invitedContext.newPage();
          const own = await makeApp(invitedPage, "Jogo convidado");
          await invitedPage.goto(overviewPath(own.id));
          await dismissCookies(invitedPage);
          await expect(invitedPage.locator("[data-arcade-invited]")).toHaveText(
            "Convidado",
          );
          await expect(
            invitedPage.locator('[data-criterion="arcade_apps"]'),
          ).toHaveCount(0);
          await expect(
            invitedPage.locator('[data-criterion="allowlisted"]'),
          ).toHaveCount(0);
        } finally {
          await invitedContext.close();
        }
      },
    );
  });

  test("a blocked account reads why first, before and after enabling, and cannot enable", async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    const developer = await createPublisher("arcblocked");
    accounts.push(developer);
    await signInVerified(context, developer);
    const live = await makeApp(page, "Jogo antes do bloqueio");
    const later = await makeApp(page, "Jogo depois do bloqueio");
    expect((await enableArcade(page, live.id)).status()).toBe(201);

    await fixtureQuery(
      developer,
      "insert into private.arcade_publisher_blocks(profile_id, reason) values ($1, $2)",
      [developer.id, "E2E: bloqueio de teste"],
    );
    const words =
      "Sua conta não pode publicar no Arcade. Fale com a equipe pelo contato da página Sobre.";

    // With a game on Arcade: the notice comes before everything else.
    await page.goto(overviewPath(live.id));
    await dismissCookies(page);
    const notice = page.locator("[data-arcade-blocked]");
    await expect(notice).toHaveText(words);
    await expect(
      page.getByRole("heading", { name: "Estado", exact: true }),
    ).toBeVisible();
    // The reason staff wrote is a staff note, never shown to the developer.
    await expect(page.getByText("E2E: bloqueio de teste")).toHaveCount(0);

    // Without one: every requirement is met, and enabling still waits.
    await page.goto(overviewPath(later.id));
    await expect(notice).toHaveText(words);
    await expect(
      page.getByText("Resolva os requisitos acima para ativar."),
    ).toHaveCount(0);
    await page.getByLabel("Endereço na loja").fill(newSlug());
    await page.getByRole("checkbox").click();
    await expect(
      page.getByRole("button", { name: "Ativar o Arcade" }),
    ).toBeDisabled();
    const refused = await enableArcade(page, later.id);
    expect(refused.status()).toBe(403);
    expect((await refused.json()).error.reason).toBe("publisher_blocked");
  });

  test("terms that changed since the account accepted them are accepted again from the overview", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    const developer = await createPublisher("arcterms");
    accounts.push(developer);
    await signInVerified(context, developer);
    const app = await makeApp(page, "Jogo dos termos");

    // The terms the build accepts are the current ones while this runs.
    await withArcadeSettings(
      { terms_version: ARCADE_DEVELOPER_TERMS_VERSION },
      async (waited) => {
        creditWait(waited);
        expect((await enableArcade(page, app.id)).status()).toBe(201);
        // As if the terms changed after the account accepted them: what it
        // accepted is an older version.
        await fixtureQuery(
          developer,
          "update private.arcade_developer_terms set version = '2026-01-01' where profile_id = $1",
          [developer.id],
        );

        await page.goto(overviewPath(app.id));
        await dismissCookies(page);
        const banner = page.locator("[data-arcade-terms-changed]");
        await expect(banner).toContainText(
          "Os termos do Arcade mudaram. Aceite a nova versão para enviar lançamentos e páginas da loja.",
        );
        // Nothing on a phone scrolls sideways because of it.
        const viewport = page.viewportSize()!;
        await page.setViewportSize({ width: 390, height: 844 });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth,
          ),
        ).toBe(false);
        await page.setViewportSize(viewport);

        await banner.getByRole("button", { name: "Ler e aceitar" }).click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toContainText(
          `Você aceitou a versão 2026-01-01. Leia a versão ${ARCADE_DEVELOPER_TERMS_VERSION} antes de aceitar.`,
        );
        await expect(
          dialog.getByRole("link", {
            name: "Termos do Arcade para desenvolvedores",
          }),
        ).toHaveAttribute("href", `/${LANG}/legal/arcade-developer-terms`);
        // Cancelar first, then the action, which waits for the box.
        const buttons = dialog.getByRole("button");
        await expect(buttons).toHaveText(["Cancelar", "Aceitar os termos"]);
        const accept = dialog.getByRole("button", {
          name: "Aceitar os termos",
        });
        await expect(accept).toBeDisabled();
        await dialog.getByRole("checkbox").click();
        await accept.click();
        await expect(dialog).toBeHidden();
        await expect(banner).toHaveCount(0);

        // The database has it: the state read again says so.
        await page.reload();
        await expect(
          page.getByRole("heading", { name: "Estado", exact: true }),
        ).toBeVisible();
        await expect(page.locator("[data-arcade-terms-changed]")).toHaveCount(
          0,
        );
        const state = await page.request.get(
          `/api/v1/account/apps/${app.id}/arcade`,
        );
        expect(state.ok()).toBe(true);
        expect((await state.json()).data.eligibility.terms).toEqual({
          current: ARCADE_DEVELOPER_TERMS_VERSION,
          accepted: ARCADE_DEVELOPER_TERMS_VERSION,
        });
      },
    );
  });

  test("a store page refused for changed terms offers the dialog under the refusal, and goes through once they are accepted", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    const developer = await createPublisher("arctermsl");
    accounts.push(developer);
    await signInVerified(context, developer);
    const app = await makeApp(page, "Jogo da página");

    await withArcadeSettings(
      { terms_version: ARCADE_DEVELOPER_TERMS_VERSION },
      async (waited) => {
        creditWait(waited);
        expect((await enableArcade(page, app.id)).status()).toBe(201);
        // A saved store page, and terms that changed after the account
        // accepted them, which saving never asks about and sending does.
        const saved = await page.request.put(
          `/api/v1/account/apps/${app.id}/arcade/listing`,
          { data: FIXTURE_LISTING },
        );
        expect(saved.ok(), await saved.text()).toBe(true);
        await fixtureQuery(
          developer,
          "update private.arcade_developer_terms set version = '2026-01-01' where profile_id = $1",
          [developer.id],
        );

        await page.goto(`${overviewPath(app.id)}/listing`);
        await dismissCookies(page);
        const send = page.getByRole("button", { name: "Enviar para revisão" });
        await send.click();
        await expect(
          page.getByText(
            "Aceite os termos do Arcade para desenvolvedores antes de continuar.",
          ),
        ).toBeVisible();
        // The way to accept them is here, not a page away on the overview.
        const step = page.locator("[data-arcade-terms-again]");
        await expect(step).toContainText(
          "Os termos do Arcade para desenvolvedores mudaram desde que você os aceitou.",
        );
        const read = step.getByRole("button", { name: "Ler e aceitar" });
        await expect(read).toBeFocused();
        await read.click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toContainText(
          `Você aceitou a versão 2026-01-01. Leia a versão ${ARCADE_DEVELOPER_TERMS_VERSION} antes de aceitar.`,
        );
        await dialog.getByRole("checkbox").click();
        await dialog.getByRole("button", { name: "Aceitar os termos" }).click();
        await expect(dialog).toBeHidden();
        // The refusal goes with its step, and the dialog's own submit did
        // not also save the store page's form it was opened from.
        await expect(step).toHaveCount(0);
        await expect(page.getByText("Rascunho salvo.")).toHaveCount(0);

        await send.click();
        await expect(
          page.getByText("Enviada para revisão.", { exact: false }),
        ).toBeVisible();
      },
    );
  });
});
