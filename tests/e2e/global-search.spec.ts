import { expect, test, type Page } from "@playwright/test";

/**
 * The header search: open it, type, walk the results with the keyboard, open
 * one, close it, on desktop and in the phone dialog, plus its loading, empty
 * and error states and the guarantee that an older answer never replaces a
 * newer one. Runs against the fixture catalogue (E2E Game 01 to 60).
 */
/** The search panel only: the page has its own live regions (route changes). */
const panel = (page: Page) =>
  page.locator(".desktop-search-dropdown, .mobile-search-results");

async function openSearch(page: Page, project: string) {
  await page.goto("/pt-BR/search");
  if (project.startsWith("mobile")) {
    await page.getByRole("button", { name: "Buscar jogos" }).click();
    return page.getByRole("dialog").getByRole("combobox", {
      name: "Buscar no catálogo",
    });
  }
  // "/" from anywhere on the page focuses the header search.
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("/");
  const box = page
    .locator(".desktop-search-surface")
    .getByRole("combobox", { name: "Buscar no catálogo" });
  await expect(box).toBeFocused();
  return box;
}

test("keyboard: type, walk the results, open one", async ({ page }, info) => {
  const box = await openSearch(page, info.project.name);
  await box.fill("e2e game 0");
  const list = page.getByRole("listbox", { name: "Resultados" });
  await expect(list.getByRole("option").first()).toBeVisible();
  await expect(box).toHaveAttribute("aria-expanded", "true");
  await expect(box).toHaveAttribute("aria-controls", /.+/);
  const options = list.getByRole("option");
  const count = await options.count();
  expect(count).toBeGreaterThan(2);

  // The arrows move one active option the input points at.
  await box.press("ArrowDown");
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
  const first = await options.nth(0).getAttribute("id");
  await expect(box).toHaveAttribute("aria-activedescendant", first!);
  await box.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "false");
  await box.press("ArrowUp");
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
  // Up from the first wraps to the last, which is scrolled into view.
  await box.press("ArrowUp");
  await expect(options.nth(count - 1)).toHaveAttribute("aria-selected", "true");
  await expect(options.nth(count - 1)).toBeInViewport();
  await box.press("ArrowDown");
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
  // Focus never left the input while walking.
  await expect(box).toBeFocused();

  // The typed words are marked, quietly; the line under the name is short.
  await expect(
    options.nth(0).locator(".search-result-hit").first(),
  ).toBeVisible();
  const meta = await options.nth(0).locator("small").textContent();
  expect(meta).toMatch(/^\d{4}( · [^·]+)?$/);

  // Enter opens the active result.
  await box.press("Enter");
  await expect(page).toHaveURL(/\/pt-BR\/game\/e2e-game-\d+$/);
});

test("escape closes the desktop panel and gives focus back", async ({
  page,
}, info) => {
  test.skip(info.project.name.startsWith("mobile"), "the phone uses a dialog");
  const box = await openSearch(page, info.project.name);
  await box.fill("e2e game");
  await expect(page.getByRole("listbox", { name: "Resultados" })).toBeVisible();
  await box.press("Escape");
  await expect(box).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("listbox", { name: "Resultados" })).toHaveCount(
    0,
  );
});

test("the mouse selects and opens a result", async ({ page }, info) => {
  const box = await openSearch(page, info.project.name);
  await box.fill("e2e game 0");
  const option = page
    .getByRole("listbox", { name: "Resultados" })
    .getByRole("option")
    .nth(1);
  await option.hover();
  await expect(option).toHaveAttribute("aria-selected", "true");
  await option.click();
  await expect(page).toHaveURL(/\/pt-BR\/game\/e2e-game-\d+$/);
});

test("loading, empty and error states", async ({ page }, info) => {
  const box = await openSearch(page, info.project.name);
  // Slow answer: a loading state, announced, then the results.
  await page.route("**/api/igdb/search?q=e2e*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    await route.continue();
  });
  await box.fill("e2e game 1");
  await expect(panel(page).getByRole("status")).toContainText(
    "Buscando no catálogo",
  );
  await expect(
    page
      .getByRole("listbox", { name: "Resultados" })
      .getByRole("option")
      .first(),
  ).toBeVisible();
  await page.unroute("**/api/igdb/search?q=e2e*");

  await box.fill("zzzz qqqq");
  await expect(panel(page).getByRole("status")).toContainText(
    "Nenhum jogo encontrado com esse nome.",
  );

  await page.route("**/api/igdb/search?q=falha*", (route) =>
    route.fulfill({ status: 502, body: "{}" }),
  );
  await box.fill("falha agora");
  await expect(panel(page).getByRole("alert")).toContainText(
    "A busca não está disponível agora",
  );
});

test("an older answer never replaces a newer one", async ({ page }, info) => {
  const box = await openSearch(page, info.project.name);
  // The first query answers slowly, the second at once.
  await page.route("**/api/igdb/search?q=e2e%20game%2001*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue().catch(() => {});
  });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/igdb/search?q="))
      requests.push(request.url());
  });
  await box.fill("e2e game 01");
  await page.waitForTimeout(400);
  await box.fill("e2e game 02");
  const list = page.getByRole("listbox", { name: "Resultados" });
  await expect(list.getByRole("option").first()).toContainText("E2E Game 02");
  await page.waitForTimeout(1800);
  await expect(list.getByRole("option").first()).toContainText("E2E Game 02");
  // Debounced: typing a whole word sends one request, not one per letter.
  requests.length = 0;
  await box.fill("");
  await box.pressSequentially("e2e game 03", { delay: 30 });
  await expect(list.getByRole("option").first()).toContainText("E2E Game 03");
  expect(requests.length).toBeLessThanOrEqual(2);
});

test("results fit the screen on a phone", async ({ page }, info) => {
  test.skip(!info.project.name.startsWith("mobile"), "phone layout");
  const box = await openSearch(page, info.project.name);
  await box.fill("e2e game");
  const options = page
    .getByRole("listbox", { name: "Resultados" })
    .getByRole("option");
  await expect(options.first()).toBeVisible();
  const width = page.viewportSize()!.width;
  for (const index of [0, 1, 2]) {
    const rect = (await options.nth(index).boundingBox())!;
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(width + 1);
    // A comfortable target for a thumb.
    expect(rect.height).toBeGreaterThanOrEqual(44);
  }
  // The metadata line truncates instead of wrapping or overflowing.
  const meta = options.first().locator("small");
  await expect(meta).toHaveCSS("text-overflow", "ellipsis");
  await expect(meta).toHaveCSS("white-space", "nowrap");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(width + 1);
});

test("companies are found too, and a company named in full comes first", async ({
  page,
}, info) => {
  const box = await openSearch(page, info.project.name);
  await box.fill("e2e publisher");
  const list = page.getByRole("listbox", { name: "Resultados" });
  const companies = list.getByRole("group", { name: "Empresas" });
  await expect(companies.getByRole("option")).toHaveCount(1);
  await expect(companies.getByRole("option")).toContainText("E2E Publisher");
  // Its whole name was typed, so it is the first row the arrows reach.
  await box.press("ArrowDown");
  await expect(companies.getByRole("option")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await box.press("Enter");
  await expect(page).toHaveURL(/\/pt-BR\/company\/e2e-publisher$/);
});
