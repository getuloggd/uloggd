import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveLibrary,
  signIn,
} from "./fixtures/account";

/**
 * The owner (2026-12-05, from a friend): the tierlist's pool hides shelves
 * of the editor's library ("esconder coisa que ta no backlog ou no
 * pausados"), and a game nobody will rank leaves this board's pool for good
 * from the context menu ("tipo o chess.com"), until it is put back.
 */
test("the pool hides shelves and games taken out of it", async ({ page }) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const owner = await createAccount("poolfilter");
  try {
    await giveLibrary(owner, [
      { game: 1, status: "COMPLETED" },
      { game: 2, status: "BACKLOG" },
    ]);
    await fixtureQuery(
      owner,
      `insert into public.user_games (profile_id, igdb_id, game_slug, status)
       values ($1, 900003, 'e2e-game-3', 'ON_HOLD')`,
      [owner.id],
    );
    await signIn(page.context(), owner);
    const made = await page.request.post("/api/v1/lists", {
      data: { name: "Pool", kind: "TIERLIST" },
    });
    expect(made.status(), await made.text()).toBe(201);
    const list = (await made.json()).data as { id: string; public_id: string };
    await page.goto(`/pt-BR/lists/${list.public_id}?edit=1`);
    await page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});
    const pool = page.locator('[data-zone="pool"]');
    const covers = () =>
      pool
        .locator("[data-cover]")
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute("data-cover")).sort(),
        );
    await expect
      .poll(covers, { timeout: 25_000 })
      .toEqual(["900001", "900002", "900003"]);

    const filter = page.getByRole("button", { name: /^Filtrar/ });
    await filter.click();
    await page.getByRole("menuitemcheckbox", { name: "Backlog" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Pausados" }).click();
    await page.keyboard.press("Escape");
    await expect.poll(covers).toEqual(["900001"]);
    // Kept in the browser for the next visit.
    await page.reload();
    await expect.poll(covers, { timeout: 25_000 }).toEqual(["900001"]);

    // Out of this board's pool for good, from the context menu.
    await pool.locator('[data-cover="900001"]').click({ button: "right" });
    await page
      .getByRole("menu", { name: "Menu de contexto", exact: true })
      .getByRole("menuitem", { name: "Tirar da pool desta tierlist" })
      .click();
    await expect.poll(covers).toEqual([]);
    await page.reload();
    await expect(pool.locator("[data-cover]")).toHaveCount(0, {
      timeout: 25_000,
    });

    // Shown again from the filter, and put back with a click.
    await filter.click();
    await page
      .getByRole("menuitemcheckbox", { name: "Mostrar os tirados da pool (1)" })
      .click();
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: "Devolver E2E Game 01 à pool" })
      .click();
    await expect.poll(covers).toEqual(["900001"]);
    await page.reload();
    await expect.poll(covers, { timeout: 25_000 }).toEqual(["900001"]);
  } finally {
    await destroyAccount(owner);
  }
});
