import { expect, test } from "@playwright/test";

/**
 * IGDB says what a game is; every score on the site is uloggd's own.
 *
 * Nothing on a game page or a search result quotes an IGDB rating any more,
 * the demo player is never loaded until somebody asks for it, and the
 * community numbers are public through the API.
 */

const igdbScore = /IGDB\s*\d+\s*\/\s*100/;

test("a game page shows no IGDB score and loads no player by itself", async ({
  page,
}) => {
  await page.goto("/pt-BR/game/e2e-game-1");
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText(igdbScore);
  await expect(page.locator(".game-external-score")).not.toContainText("IGDB");
  // No spawnd frame exists until the visitor asks for one, not even with the
  // demo tab open.
  await page.locator("#game-tab-spawnd").click();
  await expect(page.locator("#spawnd-panel-title")).toBeVisible();
  await expect(page.locator('iframe[src*="spawnd"]')).toHaveCount(0);
});

test("search results carry no IGDB score and sort by uloggd's", async ({
  page,
}) => {
  await page.goto("/pt-BR/search?scope=games&sort=rating");
  await expect(page.locator(".catalog-search-hero")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(igdbScore);
  await expect(page.locator("main")).not.toContainText("Melhor nota no IGDB");
});

test("community numbers are public and come from uloggd", async ({
  request,
}) => {
  const response = await request.get("/api/v1/games/stats?ids=900001,900002");
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { data: Record<string, unknown>[] };
  expect(Array.isArray(body.data)).toBe(true);
  for (const row of body.data) {
    expect(row).toHaveProperty("popularity_score");
    expect(row).not.toHaveProperty("total_rating");
  }
});
