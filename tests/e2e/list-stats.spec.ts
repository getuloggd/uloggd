import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveLibrary,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * A list's statistics (`features/lists/list-stats.ts`): on a tierlist, the
 * tiers against the community's scores ("Você vs. a comunidade") and what
 * the games are made of, under the board.
 *
 * Twelve fixture games in four tiers, each rated by a second account, so
 * every game has a community score. Other specs may rate the same fixture
 * games, so nothing here depends on a score's exact value: the section is
 * there, every game is a dot, the dots are one tab stop whose arrows move
 * and whose focus shows the game, the numbers are also a table, and a phone
 * never scrolls sideways.
 */
const GAMES = Array.from({ length: 12 }, (_, index) => index + 1);

async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

test.describe("a list's statistics", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(120_000);
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("a tierlist draws its tiers against the community, by pointer, keyboard and table, within a phone's width", async ({
    browser,
    baseURL,
  }) => {
    const owner = await createAccount("tierstat");
    accounts.push(owner);
    const rater = await createAccount("tierrate");
    accounts.push(rater);
    const entries = GAMES.map((game) => ({
      game,
      status: "COMPLETED" as const,
    }));
    await giveLibrary(owner, entries);
    await giveLibrary(rater, entries);
    for (const game of GAMES)
      await fixtureQuery(
        rater,
        "update public.user_games set quick_rating=$2 where profile_id=$1 and igdb_id=$3",
        [rater.id, 40 + game * 4, 900_000 + game],
      );

    const context = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
    });
    try {
      await signIn(context, owner);
      const created = await context.request.post("/api/v1/lists", {
        data: { name: "Uma tierlist com estatísticas", kind: "TIERLIST" },
      });
      expect(created.status(), await created.text()).toBe(201);
      const list = (await created.json()).data;
      const initial = (
        await (
          await context.request.get(`/api/v1/lists/${list.id}/tiers`)
        ).json()
      ).data;
      const tiers = initial.tiers.slice(0, 4);
      expect(tiers.length).toBeGreaterThanOrEqual(2);
      const saved = await context.request.put(
        `/api/v1/lists/${list.id}/tiers`,
        {
          data: {
            tiers: initial.tiers,
            items: GAMES.map((game, index) => ({
              tier_id: tiers[index % tiers.length].id,
              igdb_id: 900_000 + game,
              game_slug: `e2e-game-${game}`,
              position: Math.floor(index / tiers.length),
            })),
          },
        },
      );
      expect(saved.status(), await saved.text()).toBe(200);

      const page = await context.newPage();
      await page.goto(`/pt-BR/lists/${list.public_id}`);
      await dismissCookies(page);
      const section = page.locator("[data-list-stats]");
      await expect(section).toBeVisible({ timeout: 25_000 });
      await expect(
        section.getByRole("heading", { name: "Estatísticas" }),
      ).toBeVisible();
      await expect(section.locator('[data-stat="average"]')).toContainText(
        "/100",
      );
      await expect(section.locator('[data-breakdown="genres"]')).toContainText(
        "Adventure",
      );

      const plot = section.locator("[data-tier-plot]");
      await expect(
        plot.getByRole("heading", { name: "Você vs. a comunidade" }),
      ).toBeVisible();
      const dots = plot.locator("[data-plot-dot]");
      await expect(dots).toHaveCount(GAMES.length);
      await expect(plot.locator("[data-plot-row]")).toHaveCount(tiers.length);
      // One tab stop for the whole plot; the arrows walk it.
      const entry = plot.locator("[data-plot-dot][tabindex='0']");
      await expect(entry).toHaveCount(1);
      await entry.focus();
      await page.keyboard.press("ArrowRight");
      const focused = page.locator("[data-plot-dot]:focus");
      await expect(focused).toHaveAttribute(
        "aria-label",
        /^E2E Game \d+: nota \d+ na comunidade, tier .+$/,
      );
      await expect(focused).toHaveAttribute("tabindex", "0");
      const tooltip = page.locator(".app-tooltip[data-open]");
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toContainText("E2E Game");
      await expect(tooltip).toContainText("na comunidade");
      await expect(plot.locator("[title]")).toHaveCount(0);

      await plot.getByText("Ver como tabela").click();
      await expect(plot.locator("table tbody tr")).toHaveCount(GAMES.length);

      const sideways = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(sideways).toBeLessThanOrEqual(0);

      // Editing the board puts the statistics away until it is read again:
      // the server leaves them out of a page drawn for editing...
      await page.goto(`/pt-BR/lists/${list.public_id}?edit=1`);
      await expect(page.locator(".tierlist-editor:visible")).toBeVisible({
        timeout: 25_000,
      });
      await expect(page.locator("[data-list-stats]")).toHaveCount(0);
      // ...and going back to the board asks for the page once, with them.
      await page
        .locator(".list-view-mode:visible")
        .getByRole("link", { name: "Visualizar", exact: true })
        .click();
      await expect(page.locator("[data-tierlist-board]:visible")).toBeVisible();
      await expect(page.locator("[data-list-stats]")).toBeVisible({
        timeout: 25_000,
      });
    } finally {
      await context.close();
    }
  });

  /**
   * A tierlist of the twelve games over four tiers, rated by a second
   * account, for the owner signed in on `context`.
   */
  async function ratedTierlist(context: BrowserContext, label: string) {
    const owner = await createAccount(`${label}own`);
    accounts.push(owner);
    const rater = await createAccount(`${label}rate`);
    accounts.push(rater);
    const entries = GAMES.map((game) => ({
      game,
      status: "COMPLETED" as const,
    }));
    await giveLibrary(owner, entries);
    await giveLibrary(rater, entries);
    for (const game of GAMES)
      await fixtureQuery(
        rater,
        "update public.user_games set quick_rating=$2 where profile_id=$1 and igdb_id=$3",
        [rater.id, 40 + game * 4, 900_000 + game],
      );
    await signIn(context, owner);
    const created = await context.request.post("/api/v1/lists", {
      data: { name: `Tierlist ${label}`, kind: "TIERLIST" },
    });
    expect(created.status(), await created.text()).toBe(201);
    const list = (await created.json()).data;
    const initial = (
      await (await context.request.get(`/api/v1/lists/${list.id}/tiers`)).json()
    ).data;
    const tiers = initial.tiers.slice(0, 4);
    const saved = await context.request.put(`/api/v1/lists/${list.id}/tiers`, {
      data: {
        tiers: initial.tiers,
        items: GAMES.map((game, index) => ({
          tier_id: tiers[index % tiers.length].id,
          igdb_id: 900_000 + game,
          game_slug: `e2e-game-${game}`,
          position: Math.floor(index / tiers.length),
        })),
      },
    });
    expect(saved.status(), await saved.text()).toBe(200);
    return list as { id: string; public_id: string };
  }

  /** Renames the first tier through its dialog, as the owner would. */
  async function renameFirstTier(page: Page, label: string) {
    await page
      .locator("[data-tier-row]")
      .first()
      .getByRole("button", { name: "Editar tier", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    const field = dialog.getByLabel("Rótulo");
    await field.fill(label);
    // Taken whole: the field stopped at 24 of the 30 the save keeps.
    await expect(field).toHaveValue(label);
    await dialog.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(dialog).toBeHidden();
    // The veil leaves with the dialog. It used to stay over the whole page
    // once the popup had gone, taking every click after Salvar, Cancelar or
    // Escape (dialog-popup-mounted.test.mts).
    await expect(page.locator(".tierlist-dialog-overlay")).toHaveCount(0);
  }

  const viewLink = (page: Page) =>
    page
      .locator(".list-view-mode:visible")
      .getByRole("link", { name: "Visualizar", exact: true });

  test("going back to the board while a save's refresh is on its way still brings the statistics, as saved", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ baseURL });
    try {
      const list = await ratedTierlist(context, "tierrace");
      const page = await context.newPage();
      await page.goto(`/pt-BR/lists/${list.public_id}`);
      await dismissCookies(page);
      await expect(page.locator("[data-list-stats]")).toBeVisible({
        timeout: 25_000,
      });
      await page
        .locator(".list-view-mode:visible")
        .getByRole("link", { name: "Editar", exact: true })
        .click();
      await expect(page.locator(".tierlist-editor:visible")).toBeVisible({
        timeout: 25_000,
      });
      // The page the autosave asks for, drawn for editing, is held back, so
      // it is still on its way when the owner goes back to the board.
      await page.route(
        (url) =>
          url.pathname.endsWith(`/lists/${list.public_id}`) &&
          url.searchParams.get("edit") === "1",
        async (route) => {
          if (route.request().headers()["rsc"] === "1")
            await new Promise((resolve) => setTimeout(resolve, 3_000));
          await route.continue().catch(() => {});
        },
      );
      await renameFirstTier(page, "Renomeada");
      await expect(page.getByText("Tudo salvo", { exact: true })).toBeVisible({
        timeout: 15_000,
      });
      await viewLink(page).click();
      const section = page.locator("[data-list-stats]");
      await expect(section).toBeVisible({ timeout: 25_000 });
      await expect(
        section.locator("[data-tier-plot] [data-plot-row]").first(),
      ).toContainText("Renomeada", { timeout: 25_000 });
      // Once the held answer has landed too, the section is still there.
      await page.waitForTimeout(3_500);
      await expect(section).toBeVisible();
      await expect(
        section.locator("[data-tier-plot] [data-plot-row]").first(),
      ).toContainText("Renomeada");
      await page.unrouteAll({ behavior: "ignoreErrors" });
    } finally {
      await context.close();
    }
  });

  test("a change made just before going back to the board is saved", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ baseURL });
    try {
      const list = await ratedTierlist(context, "tierflush");
      const page = await context.newPage();
      await page.goto(`/pt-BR/lists/${list.public_id}?edit=1`);
      await dismissCookies(page);
      await expect(page.locator(".tierlist-editor:visible")).toBeVisible({
        timeout: 25_000,
      });
      // The board's saves, which must be one: the autosave's or, inside its
      // 700ms, the one leaving the editor sends, never both.
      const saves: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "PUT" && request.url().includes("/tiers"))
          saves.push(request.url());
      });
      // Inside the autosave's 700ms: leaving the editor sends it. The name
      // is as long as a tier's may be, 30 characters.
      const name = "Zerei e ainda quero jogar mais";
      await renameFirstTier(page, name);
      await viewLink(page).click();
      const board = page.locator(
        "[data-tierlist-board]:not([aria-busy]):visible",
      );
      // The board's first read and the save go together, and the save often
      // lands first: the read after it is a request of its own
      // (`boardTiersPath`), or the board kept the name from before.
      await expect(board.locator("[data-tier-name]").first()).toHaveText(name, {
        timeout: 15_000,
      });
      expect(saves).toHaveLength(1);
      await page.reload();
      await expect(board.locator("[data-tier-name]").first()).toHaveText(name, {
        timeout: 25_000,
      });
      const stored = (
        await (
          await context.request.get(`/api/v1/lists/${list.id}/tiers`)
        ).json()
      ).data;
      expect(stored.tiers[0].label).toBe(name);
    } finally {
      await context.close();
    }
  });
});
