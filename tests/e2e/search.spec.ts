import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  giveLibrary,
  signIn,
} from "./fixtures/account";

async function openSearch(
  page: import("@playwright/test").Page,
  path = "/pt-BR/search",
) {
  await page.goto(path);
  await expect(
    page.locator('.catalog-search-page[data-hydrated="true"]'),
  ).toBeVisible({
    timeout: 12_000,
  });
}

/** The toolbar's "Filtros", with or without its count. */
const FILTERS = /^Filtros(\s*\d+)?$/;

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) =>
    console.error(`[browser error] ${error.stack}`),
  );
  page.on("console", (message) => {
    if (message.type() === "error")
      console.error(`[browser console] ${message.text()}`);
  });
  page.on("requestfailed", (request) => {
    if (request.resourceType() === "script")
      console.error(
        `[browser request] ${request.url()} ${request.failure()?.errorText}`,
      );
  });
});

test("the frame is immediate and the results hold a shape-matched place", async ({
  page,
}) => {
  // The page no longer searches on the server, so the frame arrives before the
  // route's own skeleton has a reason to show: the hero and the heading are
  // real from the first paint. What waits is the results, and while they do
  // they hold the same grid the route's skeleton draws, eighteen cards at the
  // real column width, so nothing jumps when the games land.
  await page.goto("/pt-BR/search", { waitUntil: "commit" });

  await expect(
    page.getByRole("heading", { name: "Explore o catálogo" }),
  ).toBeVisible();
  await expect(
    page.locator(
      ".catalog-results-grid:visible, .catalog-results-loading-grid:visible",
    ),
  ).toBeVisible();
  const placeholders = await page
    .locator(".catalog-result-loading:visible")
    .count();
  expect([0, 18]).toContain(placeholders);

  await expect(
    page.locator('.catalog-search-page[data-hydrated="true"]'),
  ).toBeVisible({ timeout: 12_000 });
  await expect(page.locator(".catalog-results-grid")).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator(".catalog-result-loading")).toHaveCount(0);
  await expect(page.locator(".catalog-search-loading")).toHaveCount(0);
});

test("persists combined filters and sorting in the URL", async ({ page }) => {
  await openSearch(page);

  await page.getByRole("button", { name: FILTERS }).click();
  await expect(
    page.getByRole("heading", { name: "Filtros", exact: true }),
  ).toBeVisible();
  await page.getByText("Gêneros", { exact: true }).click();
  await page
    .locator("[data-filter-options] > label")
    .filter({ hasText: "Adventure" })
    .click();
  await expect(page).not.toHaveURL(/genres=31/);
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page).toHaveURL(/genres=31/);
  await expect(
    page.getByText("31 encontrados · 24 nesta página"),
  ).toBeVisible();

  await page.getByRole("combobox", { name: "Ordenar resultados" }).click();
  await page.getByRole("option", { name: "Nome A–Z" }).click();
  await expect(page).toHaveURL(/sort=name/);
  await expect(
    page.locator("[data-active-filters]").getByText("Adventure", {
      exact: true,
    }),
  ).toBeVisible();
  // The drawer's button counts the genre it set.
  await expect(page.getByRole("button", { name: FILTERS })).toHaveText(
    /Filtros\s*1$/,
  );
});

test("a result's year, studio and platform are links, above the card's own", async ({
  page,
}) => {
  await openSearch(page, "/pt-BR/search?sort=name");
  const card = page.locator(".catalog-results-grid .quick-game-card").filter({
    has: page.getByRole("link", { name: "E2E Game 01", exact: true }),
  });
  const meta = card.locator(".quick-card-meta");
  await expect(
    meta.getByRole("link", { name: "Jogos lançados em 2025", exact: true }),
  ).toHaveAttribute("href", "/pt-BR/search?yearFrom=2025&yearTo=2025");
  await expect(meta.locator(".game-meta-company")).toHaveAttribute(
    "href",
    "/pt-BR/company/uloggd-e2e",
  );
  const platform = meta.getByRole("link", {
    name: "Jogos para Nintendo Switch",
    exact: true,
  });
  await expect(platform).toHaveText("Nintendo Switch");
  await expect(platform).toHaveAttribute("href", "/pt-BR/search?platforms=130");
  await expect(platform).toHaveCSS("text-decoration-line", "underline");
  // The platform has the second line to itself: the community's score and
  // its gold star left the cards (2026-10-23). This spec seeds no rating, and
  // the old card printed no score for a game without one either, so these
  // two hold the line's shape only; `catalog-result-meta.test.mts` is what
  // fails if the score comes back.
  await expect(meta.locator("[data-meta-line]")).toHaveCount(2);
  await expect(meta).not.toContainText(/Comunidade|\/100/);
  // Pressed, it searches that platform rather than opening the game.
  await platform.click();
  await expect(page).toHaveURL(/\/pt-BR\/search\?platforms=130$/);
  await expect(
    page.locator("[data-active-filters]").getByText("Nintendo Switch", {
      exact: true,
    }),
  ).toBeVisible();
});

test("keeps catalog credit in the global footer only", async ({ page }) => {
  await openSearch(page);

  await expect(page.locator(".catalog-search-hero")).not.toContainText("IGDB");
  await expect(page.getByRole("link", { name: "IGDB" })).toHaveAttribute(
    "href",
    "https://www.igdb.com/",
  );
});

test("uses current dates and deployment addresses across public pages", async ({
  page,
}) => {
  await openSearch(page);
  await expect(page.locator(".platform-footer strong")).toHaveText(
    `© ${new Date().getUTCFullYear()} uloggd`,
  );
  const domain = new URL(process.env.NEXT_PUBLIC_SITE_URL!).hostname.replace(
    /^www\./,
    "",
  );
  const contact = process.env.CONTACT_EMAIL?.trim() || `contact@${domain}`;
  // The footer's Contato is the contact page, which writes the deployment's
  // address for business.
  await expect(
    page
      .locator(".platform-footer")
      .getByRole("link", { name: "Contato", exact: true }),
  ).toHaveAttribute("href", "/pt-BR/contact");
  await page.getByRole("button", { name: FILTERS }).click();
  await expect(
    page.getByPlaceholder(String(new Date().getUTCFullYear()), { exact: true }),
  ).toBeVisible();
  await page.goto("/pt-BR/contact");
  await expect(
    page.getByRole("main").getByRole("link", { name: contact, exact: true }),
  ).toHaveAttribute("href", `mailto:${contact}`);
  await page.goto("/en/legal/privacy");
  const legal = page.locator(".legal-content:visible");
  await expect(legal).toHaveCount(1);
  await expect(legal).toContainText(`email ${contact}.`);
  await expect(legal).not.toContainText("{{contactEmail}}");
  await page.goto("/en/developers/docs/resources/screenshots");
  const example = page
    .locator(".docs-example:visible")
    .filter({ hasText: "curl" });
  await expect(example).toHaveCount(1);
  await expect(example).toContainText(
    `curl ${new URL(process.env.NEXT_PUBLIC_SITE_URL!).origin}/api/v1/screenshots`,
  );
});

test("keeps the route search directly below its title and description", async ({
  page,
}) => {
  await openSearch(page);

  const geometry = await page.evaluate(() => {
    const copy = document.querySelector(
      ".catalog-search-hero-copy",
    ) as HTMLElement;
    const form = document.querySelector(
      ".catalog-search-main-form",
    ) as HTMLElement;
    const copyBox = copy.getBoundingClientRect();
    const formBox = form.getBoundingClientRect();
    return {
      copyBottom: copyBox.bottom,
      formTop: formBox.top,
      copyLeft: copyBox.left,
      formLeft: formBox.left,
    };
  });

  expect(geometry.formTop).toBeGreaterThan(geometry.copyBottom);
  expect(Math.abs(geometry.formLeft - geometry.copyLeft)).toBeLessThanOrEqual(
    1,
  );
});

test("routes creation modes through game selection", async ({ page }) => {
  await openSearch(page, "/pt-BR/search?create=screenshot");
  await expect(
    page.getByRole("heading", { name: "De qual jogo são seus shots e clips?" }),
  ).toBeVisible();
  await expect(page.locator(".quick-game-link").first()).toHaveAttribute(
    "href",
    /\/pt-BR\/game\/e2e-game-\d+\?screenshot=1$/,
  );

  await openSearch(page, "/pt-BR/search?create=review");
  await expect(
    page.getByRole("heading", { name: "Qual jogo você quer avaliar?" }),
  ).toBeVisible();
  await expect(page.locator(".quick-game-link").first()).toHaveAttribute(
    "href",
    /\/pt-BR\/game\/e2e-game-\d+\?review=1$/,
  );
});

test("signed out, creating waits for an account", async ({
  page,
}, testInfo) => {
  await openSearch(page);
  if (testInfo.project.name.startsWith("mobile")) {
    // On a phone the create button in the top bar stays, locked.
    const trigger = page.locator(".quick-create-mobile button");
    await expect(trigger).toBeVisible();
    await expect(trigger).toBeDisabled();
    return;
  }
  // On a wider screen the header offers the account instead, once: the
  // sidebar no longer repeats the sign-in or the create menu.
  const header = page.locator(".content-header");
  await expect(header.getByRole("link", { name: "Entrar" })).toHaveAttribute(
    "href",
    "/pt-BR/login",
  );
  await expect(
    header.getByRole("link", { name: "Criar conta" }),
  ).toHaveAttribute("href", "/pt-BR/login?mode=signup");
  await expect(page.locator(".sidebar a[href='/pt-BR/login']")).toHaveCount(0);
});

test("opens the filters drawer and applies a complete draft once", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.startsWith("mobile"));
  await openSearch(page);

  await expect(
    page.getByRole("heading", { name: "Filtros", exact: true }),
  ).toBeHidden();
  await page.getByRole("button", { name: FILTERS }).click();
  const drawer = page.locator("[data-catalog-filters]");
  await expect(drawer).toBeVisible();
  await expect(
    drawer.getByRole("heading", { name: "Filtros", exact: true }),
  ).toBeVisible();
  // A panel down the right edge, the results still in sight beside it, not
  // a card in the middle of the window.
  await drawer.evaluate((element) =>
    Promise.all(element.getAnimations().map((one) => one.finished)),
  );
  const box = await drawer.boundingBox();
  // Against the edge every fixed layer reaches, the backdrop's: the window
  // less the scrollbar gutter `html` keeps. Not the root's clientWidth: a
  // headless browser draws no scrollbar, so that width counts the empty
  // gutter as well and lands 15px past the drawer.
  const backdrop = await page
    .locator("[data-catalog-filter-overlay]")
    .boundingBox();
  expect(
    Math.abs(box!.x + box!.width - (backdrop!.x + backdrop!.width)),
  ).toBeLessThanOrEqual(1);
  expect(box!.width).toBeLessThanOrEqual(440);
  expect(box!.y).toBeLessThanOrEqual(1);

  // The toolbar has a "Lançados" too, behind the drawer.
  await drawer.getByText("Lançados", { exact: true }).click();
  await drawer.getByText("Só com nota no uloggd", { exact: true }).click();
  await drawer.getByText("Perspectiva", { exact: true }).click();
  await drawer
    .locator("[data-filter-options] > label")
    .filter({ hasText: "First person" })
    .click();
  await expect(page).not.toHaveURL(/release=released/);

  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page).toHaveURL(/release=released/);
  await expect(page).toHaveURL(/rated=1/);
  await expect(page).toHaveURL(/perspectives=1/);
  // Released is a toggle on the toolbar as well, and shows itself on.
  await expect(
    page
      .locator("[data-quick-filters]")
      .getByRole("button", { name: "Lançados" }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("keeps the drawer's checks compact, accessible, and interactive", async ({
  page,
}) => {
  await openSearch(page);
  await page.getByRole("button", { name: FILTERS }).click();

  // The drawer's yes-or-no filters are checks, like its lists: the switches
  // they were could not be told on from off in the light theme.
  const ratedOnly = page.getByRole("checkbox", {
    name: "Só com nota no uloggd",
  });
  await expect(ratedOnly).toHaveAttribute("aria-checked", "false");
  const box = await ratedOnly.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(17);
  expect(box!.width).toBeLessThanOrEqual(18);
  expect(box!.height).toBeGreaterThanOrEqual(17);
  expect(box!.height).toBeLessThanOrEqual(18);
  await expect(page.getByRole("switch")).toHaveCount(0);

  // The row is the target, not only the box.
  await page
    .locator("[data-catalog-filters]")
    .getByText("Só com nota no uloggd", { exact: true })
    .click();
  await expect(ratedOnly).toHaveAttribute("aria-checked", "true");
});

test("an empty year steps from the year it shows, and no filter carries a where-known pill", async ({
  page,
}) => {
  await openSearch(page);
  await page.getByRole("button", { name: FILTERS }).click();
  const drawer = page.locator("[data-catalog-filters]");

  // "Até" shows this year; the step went to the minimum, 1950.
  const until = drawer.getByRole("spinbutton", { name: "Até", exact: true });
  const shown = Number(await until.first().getAttribute("placeholder"));
  expect(shown).toBe(new Date().getFullYear());
  await until.first().focus();
  await until.first().press("ArrowUp");
  await expect(until.first()).toHaveValue(String(shown + 1));
  await until.first().fill("");
  await until.first().press("ArrowDown");
  await expect(until.first()).toHaveValue(String(shown - 1));

  // The owner found the "onde informado" pills noise (2026-10-19).
  await expect(drawer.getByText("onde informado")).toHaveCount(0);
});

test("opens the company directory from its canonical index route", async ({
  page,
}) => {
  await page.goto("/pt-BR/company");
  await expect(page).toHaveURL("/pt-BR/search?scope=companies");
  await expect(
    page.getByRole("heading", { name: "Encontre empresas de jogos" }),
  ).toBeVisible();
});

test("searches every vocabulary and keeps engine names in the URL", async ({
  page,
}) => {
  await openSearch(page);
  await page.getByRole("button", { name: FILTERS }).click();

  // Platforms, genres, themes, modes, perspectives, content types,
  // languages, companies, engines, franchises and series, each searchable,
  // in the six groups a signed-out visitor has.
  const drawer = page.locator("[data-catalog-filters]");
  await expect(drawer.locator("[data-filter-section]")).toHaveCount(6);
  await expect(drawer.locator("[data-filter-list]")).toHaveCount(11);
  await expect(drawer.locator("[data-filter-search] input")).toHaveCount(11);
  for (const group of [
    "Plataforma e lançamento",
    "Gênero e estilo",
    "Idioma e classificação",
    "Empresas e séries",
    "Comunidade",
    "Avançado",
  ])
    await expect(
      drawer.getByRole("heading", { name: new RegExp(`^${group}`) }),
    ).toBeAttached();

  await drawer.getByText("Engine", { exact: true }).click();
  await page.getByPlaceholder("Pesquisar em engine").fill("PowerPoint");
  await drawer
    .locator("[data-filter-options] > label")
    .filter({ hasText: "PowerPoint" })
    .click();
  await page.getByRole("button", { name: "Aplicar filtros" }).click();

  await expect(page).toHaveURL(/engines=PowerPoint/);
  await expect(
    page.locator("[data-active-filters]").getByText("PowerPoint", {
      exact: true,
    }),
  ).toBeVisible();
});

test("navigates by page number, last page, and direct jump", async ({
  page,
}) => {
  await openSearch(page);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    const original = HTMLElement.prototype.scrollIntoView;
    const observed: { results: boolean; behavior?: string }[] = [];
    Object.assign(window, { paginationScrolls: observed });
    HTMLElement.prototype.scrollIntoView = function (options) {
      if (typeof options === "object")
        observed.push({
          results: this.hasAttribute("data-pagination-start"),
          behavior: options.behavior,
        });
      original.call(this, options);
    };
  });
  const assertDestination = async (behavior: string) => {
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document
              .querySelector("[data-pagination-start]")!
              .getBoundingClientRect().top,
        ),
      )
      .toBeGreaterThanOrEqual(90);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document
              .querySelector("[data-pagination-start]")!
              .getBoundingClientRect().top,
        ),
      )
      .toBeLessThanOrEqual(100);
    expect(
      await page.evaluate(() =>
        (
          window as unknown as { paginationScrolls: unknown[] }
        ).paginationScrolls.at(-1),
      ),
    ).toEqual({ results: true, behavior });
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  };
  await page.getByRole("button", { name: "2", exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await assertDestination("smooth");
  const pagination = page.getByRole("navigation", { name: "Paginação" });
  await expect(pagination.getByText("Página 2", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Última" }).click();
  await expect(page).toHaveURL(/page=3/);
  await assertDestination("smooth");
  await expect(pagination.getByText("Página 3", { exact: true })).toBeVisible();

  await page.getByLabel("Ir para").fill("1");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Ir", exact: true }).click();
  await expect(page).not.toHaveURL(/page=/);
  await assertDestination("instant");
  await expect(pagination.getByText("Página 1", { exact: true })).toBeVisible();
});

test("keeps the mobile explorer inside the viewport", async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("mobile"));
  await openSearch(page);

  await expect(page.getByRole("button", { name: FILTERS })).toBeVisible();
  const dimensions = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);

  // The toggles scroll inside their own row, and none of them is cut short:
  // each is as wide as its label, whatever is past the edge.
  const chips = page.locator("[data-quick-filters] button");
  await expect(chips).toHaveCount(3);
  for (const chip of await chips.all())
    expect(
      await chip.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);

  await expect(
    page.getByRole("heading", { name: "Filtros", exact: true }),
  ).toBeHidden();
  await page.getByRole("button", { name: FILTERS }).click();
  await expect(page.locator("[data-catalog-filters]")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Filtros", exact: true }),
  ).toBeVisible();

  const openDimensions = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(openDimensions.document).toBeLessThanOrEqual(openDimensions.viewport);
});

test("uses the contextual rail without squeezing the wide catalog", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.startsWith("mobile"));
  await page.setViewportSize({ width: 1500, height: 900 });
  await openSearch(page, "/pt-BR/search?genres=31&sort=name");

  const results = page.locator(".catalog-results-panel");
  const context = page.locator(".catalog-context-rail");
  await expect(context).toBeVisible();
  await expect(context.getByText("Sua busca", { exact: true })).toBeVisible();
  // A summary, not a copy of the chips and the pager under the results.
  await expect(context.getByRole("button")).toHaveCount(0);
  await expect(context.getByText("Gênero e estilo")).toBeVisible();
  await expect(page.getByRole("button", { name: FILTERS })).toBeVisible();

  const [resultBox, contextBox] = await Promise.all([
    results.boundingBox(),
    context.boundingBox(),
  ]);
  expect(resultBox).not.toBeNull();
  expect(contextBox).not.toBeNull();
  expect(resultBox!.x + resultBox!.width).toBeLessThan(contextBox!.x);

  const dimensions = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
});

/**
 * A search across everybody's lists says whose each one is, and the heart on a
 * card counts likes rather than claiming one.
 *
 * The card drew a filled red heart as soon as a list had any likes at all, in
 * the colour this site uses for a like of your own, so every popular list read
 * as one the viewer had liked. And a page of list names said nothing about who
 * had made any of them.
 */
test("list results name their author and never claim a like", async ({
  page,
}) => {
  // Not `openSearch`: the hydration flag it waits for belongs to the
  // catalogue's own workspace, and the other scopes are a different one.
  await page.goto("/pt-BR/search?scope=lists");
  const cards = page.locator(".list-preview");
  await expect(cards.first()).toBeVisible({ timeout: 20_000 });

  // Every card, because the owner comes from the same read as the list.
  const owners = await page.locator(".list-preview-owner").count();
  expect(owners).toBe(await cards.count());

  const filled = await page.evaluate(
    () =>
      [...document.querySelectorAll('[data-reaction="like"] svg')].filter(
        (heart) => (heart.getAttribute("fill") ?? "none") !== "none",
      ).length,
  );
  expect(filled).toBe(0);
});

/**
 * Every tab waits the way the catalogue does: in the shape of the card that
 * replaces it.
 *
 * Games have always waited as cover-and-two-lines placeholders. Every other
 * scope waited as a plain rectangle, so the same search looked like a
 * different page depending on the tab, and the results visibly rearranged
 * themselves when they landed.
 */
test("every scope waits in the shape of its own results", async ({ page }) => {
  // Held long enough for the skeleton to be what is on screen.
  await page.route("**/api/v1/search/**", async (route) => {
    await new Promise((done) => setTimeout(done, 4000));
    await route.continue();
  });

  for (const [scope, shape] of [
    ["people", "row"],
    ["companies", "row"],
    ["lists", "list"],
    ["tierlists", "list"],
  ] as const) {
    await page.goto(`/pt-BR/search?scope=${scope}`, { waitUntil: "commit" });
    const placeholder = page
      .locator(`.entity-result-loading[data-shape="${shape}"]`)
      .first();
    await expect(placeholder, `no shaped skeleton for ${scope}`).toBeVisible({
      timeout: 15_000,
    });
    // Shaped, not one flat block: the mark and the lines are separate pieces.
    expect(
      await placeholder.locator(".skeleton-block").count(),
      scope,
    ).toBeGreaterThan(2);

    // And the same line runs over the results while the read is in flight.
    // It is drawn from the page's own pending flag, which only the catalogue
    // used to set, so every other tab waited without one.
    await expect(
      page.locator(".catalog-search-page[data-pending]"),
      `no loading line for ${scope}`,
    ).toBeAttached();
  }
});

/**
 * Changing the kind of search is a change of address, not another render of
 * the page.
 *
 * The scope used to be read on the server, so every tab threw the whole page
 * away and built it again to change one word in the URL. Reviews, lists,
 * tierlists, people and companies need nothing from the server but who is
 * reading, so they swap in the browser; games carries filter lists read from
 * IGDB, so that one still goes and fetches.
 */
test("switching search tabs does not go back to the server", async ({
  page,
}) => {
  // Renders asked for by a click, not the router's own prefetching: the shell
  // warms its navigation links on every page, and those are not this page.
  const rsc: string[] = [];
  page.on("request", (request) => {
    if (
      request.url().includes("/search") &&
      request.url().includes("_rsc=") &&
      request.headers()["next-router-prefetch"] !== "1"
    )
      rsc.push(request.url());
  });
  const tabs = () => page.getByRole("navigation", { name: /tipo de busca/i });

  await page.goto("/pt-BR/search?scope=people");
  await expect(tabs()).toBeVisible({ timeout: 20_000 });

  rsc.length = 0;
  await tabs()
    .getByRole("link", { name: /^Listas(\s|$)/ })
    .click();
  await expect(page).toHaveURL(/scope=lists/);
  // The workspace really changed, rather than the address alone.
  await expect(page.locator("main h1")).toHaveText(/listas/i);
  await tabs()
    .getByRole("link", { name: /^Tierlists(\s|$)/ })
    .click();
  await expect(page).toHaveURL(/scope=tierlists/);
  await page.waitForTimeout(600);
  expect(rsc, "a tab asked the server for the page again").toEqual([]);

  // Games is the declared exception, and it arrives with its filters.
  await tabs()
    .getByRole("link", { name: /^Jogos(\s|$)/ })
    .click();
  await expect(page.locator(".catalog-results-panel")).toBeVisible({
    timeout: 20_000,
  });
  expect(rsc.length, "games should still be fetched").toBeGreaterThan(0);

  // And from games the other tabs are instant again.
  rsc.length = 0;
  await tabs()
    .getByRole("link", { name: /^Pessoas(\s|$)/ })
    .click();
  await expect(page).toHaveURL(/scope=people/);
  await page.waitForTimeout(600);
  expect(rsc).toEqual([]);
});

/**
 * The toolbar's first toggle is spawnd's: the games with a demo playable now,
 * with the logo and how many of the current results have one. One fixture
 * game, E2E Game 01, is playable on spawnd.
 */
test("the Demos toggle counts spawnd's playable demos and keeps to them", async ({
  page,
}) => {
  await openSearch(page);
  const demos = page
    .locator("[data-quick-filters]")
    .getByRole("button", { name: /Demos/ });
  await expect(demos).toHaveAttribute("aria-pressed", "false");
  await expect(demos.getByRole("img", { name: "spawnd" })).toBeVisible();
  await expect(demos).toHaveText(/Demos\s*1$/, { timeout: 15_000 });

  await demos.click();
  await expect(page).toHaveURL(/[?&]demo=1(&|$)/);
  await expect(demos).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("1 encontrados · 1 nesta página")).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator(".quick-game-link")).toHaveCount(1);
  // A toggle, not a chip to remove: it is undone where it was done, and the
  // drawer's button does not count it.
  await expect(page.locator("[data-active-filters]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: FILTERS })).toHaveText(
    /^Filtros$/,
  );

  await demos.click();
  await expect(page).not.toHaveURL(/demo=1/);
  await expect(page.getByText("61 encontrados · 24 nesta página")).toBeVisible({
    timeout: 15_000,
  });
});

/**
 * Somebody signed in can keep the search to their own games: played, in their
 * library, or not played yet. Signed out, the toggles are not offered, and a
 * link carrying them searches the whole catalogue instead of failing.
 */
test("the viewer's own toggles keep to their games, and only for them", async ({
  page,
  context,
}, testInfo) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.skip(testInfo.project.name.startsWith("mobile"));
  test.setTimeout(90_000);

  await openSearch(page, "/pt-BR/search?played=1");
  const toggles = page.locator("[data-quick-filters]");
  await expect(toggles.getByRole("button")).toHaveCount(3);
  await expect(toggles.getByRole("button", { name: "Jogados" })).toHaveCount(0);
  await expect(page.getByText("61 encontrados · 24 nesta página")).toBeVisible({
    timeout: 15_000,
  });

  const owner = await createAccount("srchshelf");
  try {
    await giveLibrary(owner, [
      { game: 1, status: "COMPLETED" },
      { game: 2, status: "PLAYING" },
      { game: 3, status: "BACKLOG" },
    ]);
    await signIn(context, owner);
    await openSearch(page);
    await expect(toggles.getByRole("button")).toHaveCount(6);

    const params = () => new URL(page.url()).searchParams;
    await toggles.getByRole("button", { name: "Na biblioteca" }).click();
    await expect.poll(() => params().get("library")).toBe("1");
    await expect(page.getByText("3 encontrados · 3 nesta página")).toBeVisible({
      timeout: 15_000,
    });

    // Exact: "Não jogados" holds the word too.
    await toggles.getByRole("button", { name: "Jogados", exact: true }).click();
    await expect.poll(() => params().get("played")).toBe("1");
    await expect(page.getByText("1 encontrados · 1 nesta página")).toBeVisible({
      timeout: 15_000,
    });

    // Not played turns played off: both at once could only find nothing.
    await toggles.getByRole("button", { name: "Não jogados" }).click();
    await expect.poll(() => params().get("unplayed")).toBe("1");
    expect(params().get("played")).toBeNull();
    await expect(
      toggles.getByRole("button", { name: "Jogados", exact: true }),
    ).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByText("2 encontrados · 2 nesta página")).toBeVisible({
      timeout: 15_000,
    });
  } finally {
    await destroyAccount(owner);
  }
});

/**
 * A series is found by typing its name, and keeps that name on its chip after
 * the drawer closes, although the page never listed it: the eight E2E Saga
 * games are a collection of the test catalogue.
 */
test("a series found by name filters the catalogue and keeps its name", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.startsWith("mobile"));
  await openSearch(page);
  await page.getByRole("button", { name: FILTERS }).click();
  const drawer = page.locator("[data-catalog-filters]");
  await drawer.getByText("Séries", { exact: true }).click();
  await drawer.getByPlaceholder("Pesquisar em séries").fill("E2E Saga");
  await drawer
    .locator("[data-filter-options] > label")
    .filter({ hasText: "E2E Saga" })
    .click();
  await page.getByRole("button", { name: "Aplicar filtros" }).click();

  await expect(page).toHaveURL(/[?&]series=90001(&|$)/);
  await expect(page.getByText("8 encontrados · 8 nesta página")).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    page.locator("[data-active-filters]").getByText("E2E Saga", {
      exact: true,
    }),
  ).toBeVisible();
});

/**
 * "Tem português" and the age rating of the reader's own board, which in
 * Portuguese is ClassInd. In the test catalogue every third game has a
 * Portuguese interface and every fourth a ClassInd L, so five of the 61
 * games have both.
 */
test("Portuguese and ClassInd up to 12 narrow the catalogue together", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.startsWith("mobile"));
  await openSearch(page);
  await page.getByRole("button", { name: FILTERS }).click();
  const drawer = page.locator("[data-catalog-filters]");
  await drawer
    .getByRole("checkbox", { name: "Interface", exact: true })
    .click();
  await expect(
    drawer.getByRole("combobox", { name: "Órgão de classificação" }),
  ).toHaveText(/ClassInd/);
  await drawer.getByRole("radio", { name: "ClassInd 12" }).click();
  await page.getByRole("button", { name: "Aplicar filtros" }).click();

  const params = () => new URL(page.url()).searchParams;
  await expect.poll(() => params().get("interface")).toBe("pt");
  expect(params().get("age")).toBe("class_ind-12");
  await expect(page.getByText("5 encontrados · 5 nesta página")).toBeVisible({
    timeout: 15_000,
  });
  const chips = page.locator("[data-active-filters]");
  await expect(chips.getByText("Interface: Português")).toBeVisible();
  await expect(
    chips.getByText("Classificação indicativa até ClassInd 12"),
  ).toBeVisible();
});
