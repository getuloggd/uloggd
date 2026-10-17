import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveScreenshot,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * The screenshot gallery, which the browser reads for itself.
 *
 * The page used to read the gallery on the server, hydrate every game in it
 * from IGDB, and only then answer, so nothing was on screen until both had
 * finished. Now the hero goes out on the profile alone and the grid arrives
 * underneath it, which is worth a test of its own: the suite could otherwise
 * pass on a page that renders its frame and never fills it.
 */
test.describe("screenshot gallery", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    // One at a time: a viewer who liked the owner's shot shares rows with
    // the owner, and two accounts deleted at once deadlock over them.
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("the frame arrives first and the grid fills in", async ({ page }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("shotsgrid");
    accounts.push(owner);
    await giveScreenshot(owner, { game: 1, description: "a kept moment" });
    await giveScreenshot(owner, { game: 2, description: "another one" });

    await page.goto(`/pt-BR/shots/${owner.username}`);
    // The heading does not wait on the gallery.
    await expect(page.locator("main h1").first()).toBeVisible();

    await expect(page.locator("[data-shelf-skeleton]")).toHaveCount(0, {
      timeout: 30_000,
    });

    // Both rows, drawn from the catalogue entries the same read returned.
    await expect(page.locator(".screenshot-gallery-grid > *")).toHaveCount(2);
    // The counts in the tabs and the hero came from that read too, so a frame
    // that renders without them is a page that looks finished and is not.
    await expect(
      page
        .getByRole("navigation", { name: "Filtrar capturas" })
        .getByRole("link"),
    ).toHaveCount(3);
    await expect(page.locator("[data-workspace-hero]")).toContainText("2");
  });

  test("gallery pagination smoothly returns to results and preserves its filters", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("shotspages");
    accounts.push(owner);
    await giveScreenshot(owner, { game: 1, description: "pagination fixture" });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    let firstPage: { data: Record<string, unknown>[]; catalog: unknown[] };
    await page.route(
      `**/api/v1/profiles/${owner.username}/screenshots?**`,
      async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        if (!firstPage) firstPage = body;
        const last =
          new URL(route.request().url()).searchParams.get("page") === "2";
        body.total = body.safe_count = body.matching = 49;
        body.catalog = firstPage.catalog;
        body.data = Array.from({ length: last ? 1 : 48 }, (_, index) => ({
          ...firstPage.data[0],
          id: `pagination-${last ? 48 : index}`,
          public_id: `pagination-${last ? 48 : index}`,
          description: last ? "last page result" : `first page result ${index}`,
        }));
        await route.fulfill({ response, json: body });
      },
    );
    await page.goto(`/pt-BR/shots/${owner.username}?sort=old`);
    await expect(page.locator(".screenshot-gallery-slot")).toHaveCount(48);
    const consent = page.getByRole("button", {
      name: "Continuar com necessários",
    });
    if (await consent.isVisible()) await consent.click();
    // The numbered pager the library uses, with the page in the address.
    const pager = page.getByRole("navigation", { name: "Paginação" });
    await pager.getByRole("button", { name: "2", exact: true }).click();
    await expect(page).toHaveURL(/sort=old.*page=2/);
    await expect(page.locator(".screenshot-gallery-slot")).toHaveCount(1);
    await expect(page.locator(".screenshot-gallery-grid")).toContainText(
      "last page result",
    );
    await expect
      .poll(() =>
        page.locator("[data-pagination-start]").evaluate((node) => {
          const top = node.getBoundingClientRect().top + window.scrollY;
          const destination = Math.min(
            top - 96,
            document.documentElement.scrollHeight - innerHeight,
          );
          return Math.abs(window.scrollY - Math.max(0, destination));
        }),
      )
      .toBeLessThanOrEqual(2);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(
      pager.getByRole("button", { name: "2", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await pager.getByRole("button", { name: "1", exact: true }).click();
    await expect(page).not.toHaveURL(/page=/);
    await expect(page).toHaveURL(/sort=old/);
    await expect(page.locator(".screenshot-gallery-slot")).toHaveCount(48);
  });

  test("the gallery marks only the viewer's own like", async ({
    browser,
    page,
  }) => {
    test.setTimeout(120_000);
    const owner = await createAccount("shotslikedowner");
    const viewer = await createAccount("shotslikedviewer");
    accounts.push(owner, viewer);
    const shot = await giveScreenshot(owner, {
      game: 1,
      description: "a liked moment",
    });

    const context = await browser.newContext();
    await signIn(context, viewer);
    const signedInPage = await context.newPage();
    const browserErrors: string[] = [];
    signedInPage.on("pageerror", (error) => browserErrors.push(error.message));
    await signedInPage.goto(`/pt-BR/shot/${shot.public_id}`);
    await expect(
      signedInPage.locator(".screenshot-game-title:visible"),
    ).toHaveAttribute("href", "/pt-BR/game/e2e-game-1");
    await expect(
      signedInPage.locator(".screenshot-game-cover:visible"),
    ).toHaveAttribute("href", "/pt-BR/game/e2e-game-1");
    await expect(
      signedInPage.locator(".screenshot-game .game-meta-company:visible"),
    ).toHaveCount(1);
    const like = signedInPage.locator(".screenshot-page .content-like").first();
    await like.click();
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await expect(like).toBeEnabled();
    expect(browserErrors).toEqual([]);

    await signedInPage.goto(`/pt-BR/shots/${owner.username}`);
    const tile = signedInPage.locator(".screenshot-gallery-slot").first();
    await expect(tile.locator(".screenshot-gallery-game")).toHaveAttribute(
      "href",
      "/pt-BR/game/e2e-game-1",
    );
    await expect(
      tile.locator(".screenshot-gallery-meta a").first(),
    ).toHaveAttribute("data-mine", "true");
    await expect(
      tile.locator(".screenshot-gallery-meta svg").first(),
    ).toHaveAttribute("fill", "currentColor");

    await page.goto(`/pt-BR/shots/${owner.username}`);
    const publicTile = page.locator(".screenshot-gallery-slot").first();
    await expect(
      publicTile.locator(".screenshot-gallery-meta a").first(),
    ).not.toHaveAttribute("data-mine", "true");
    await expect(
      publicTile.locator(".screenshot-gallery-meta svg").first(),
    ).toHaveAttribute("fill", "none");
    await context.close();
  });

  /**
   * Taking your own screenshots down, from the two places they are listed.
   *
   * Both were dead ends: the gallery card is one big link to the screenshot's
   * page, and the activity stream skipped screenshots when it drew the owner's
   * edit and remove controls, so the only way to delete one was to open it and
   * find the menu there, one at a time.
   */
  test("the owner can remove a screenshot where it is shown", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const owner = await createAccount("shotsdelete");
    accounts.push(owner);
    await giveScreenshot(owner, { game: 1, description: "taken down later" });
    const context = await browser.newContext();
    await signIn(context, owner);
    const page = await context.newPage();

    // In the stream, beside the same controls a review of theirs carries.
    await page.goto(`/pt-BR/u/${owner.username}`);
    // Visible only: while the page is still streaming, Next keeps the next
    // chunk in a hidden <div> at the end of the body before moving it in.
    const entry = page.locator(
      '.activity-entry[data-kind="screenshot"]:visible',
    );
    await expect(entry).toHaveCount(1, { timeout: 30_000 });
    await expect(
      entry.locator(".activity-entry-actions:visible").first(),
    ).toBeVisible();
    // On the same row as the reader's actions, after the divider, rather
    // than wrapped onto a row of their own under them.
    const rowOf = (selector: string) =>
      entry
        .locator(`${selector}:visible`)
        .first()
        .evaluate((node) => {
          const box = node.getBoundingClientRect();
          return Math.round(box.top + box.height / 2);
        });
    // A phone has no room for all of them, and wraps.
    if ((page.viewportSize()?.width ?? 0) >= 900) {
      expect(
        Math.abs(
          (await rowOf(".activity-entry-tools")) -
            (await rowOf(".content-like")),
        ),
      ).toBeLessThanOrEqual(4);
      // The divider closes the footer: from the line above it down to the
      // card's edge, not just as tall as the buttons.
      const reach = await entry.evaluate((card) => {
        const footer = card.querySelector(".activity-entry-footer")!;
        const tools = card.querySelector(".activity-entry-tools")!;
        const box = card.getBoundingClientRect();
        const line = tools.getBoundingClientRect();
        return {
          top: line.top - footer.getBoundingClientRect().top,
          bottom: box.bottom - line.bottom,
        };
      });
      expect(Math.abs(reach.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(reach.bottom)).toBeLessThanOrEqual(1);
    }

    // And on the gallery, over the tile. Two presses, like every other
    // removal: the first one only arms it.
    await page.goto(`/pt-BR/shots/${owner.username}`);
    const tile = page.locator(".screenshot-gallery-slot");
    await expect(tile).toHaveCount(1, { timeout: 30_000 });
    const remove = tile.locator(".screenshot-gallery-delete");
    await remove.click();
    await expect(remove).toHaveAttribute("data-armed", "true");
    await remove.click();
    await expect(page.locator(".screenshot-gallery-slot")).toHaveCount(0, {
      timeout: 30_000,
    });
    await context.close();
  });

  test("a filter is a read rather than a page", async ({ page }) => {
    const owner = await createAccount("shotsfilter");
    accounts.push(owner);
    await giveScreenshot(owner, { game: 1, description: "kept" });

    await page.goto(`/pt-BR/shots/${owner.username}?spoilers=spoilers`);
    await expect(page.locator("main h1").first()).toBeVisible();
    await expect(page.locator("[data-shelf-skeleton]")).toHaveCount(0, {
      timeout: 30_000,
    });
    // Nothing is marked as a spoiler, so this filter empties the grid without
    // emptying the page: the tabs and the way back stay put.
    await expect(page.locator(".screenshot-gallery-grid > *")).toHaveCount(0);
    await expect(
      page
        .getByRole("navigation", { name: "Filtrar capturas" })
        .getByRole("link"),
    ).toHaveCount(3);
  });
  /**
   * What a gallery may show of a capture that has to be asked for. A
   * sensitive capture was drawn in the clear (the gallery never read the
   * mark), and a spoiler's description sat under its covered tile and was
   * its alt text, which is the spoiler the cover was hiding.
   */
  test("covered captures are veiled and keep their words to themselves", async ({
    page,
    isMobile,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("shotsveils");
    accounts.push(owner);
    await giveScreenshot(owner, {
      game: 1,
      description: "who should see this",
      sensitive: true,
    });
    const spoiler = await giveScreenshot(owner, {
      game: 2,
      description: "the final boss falls",
    });
    await fixtureQuery(
      owner,
      "update public.screenshots set contains_spoilers = true where profile_id = $1 and id = $2",
      [owner.id, spoiler.id],
    );

    await page.goto(`/pt-BR/shots/${owner.username}`);
    const tiles = page.locator(".screenshot-gallery-slot");
    await expect(tiles).toHaveCount(2, { timeout: 30_000 });
    const sensitiveTile = tiles.filter({
      has: page.locator('[data-veil="sensitive"]'),
    });
    await expect(sensitiveTile).toHaveAttribute("data-sensitive", "true");
    const spoilerTile = tiles.filter({
      has: page.locator('[data-veil="spoiler"]'),
    });
    await expect(spoilerTile).toHaveAttribute("data-spoilers", "true");
    // The spoiler's words are on its page only: not under the tile, not as
    // the picture's alt text.
    await expect(page.locator("main")).not.toContainText(
      "the final boss falls",
    );
    await expect(spoilerTile.locator("img")).not.toHaveAttribute(
      "alt",
      /final boss/,
    );

    // Its page veils the picture where it stands, with the words for the
    // pointer in hand: revealing it moves nothing, the description comes
    // with it, and it covers again.
    await page.route("https://cdn.imgchest.com/files/e2e-*.png", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#6655cc"/></svg>',
      }),
    );
    await page.goto(`/pt-BR/shot/${spoiler.public_id}`);
    const main = page.locator("main.screenshot-page");
    const veil = main.locator('[data-veil="spoiler"]');
    await expect(veil).toContainText("Esta captura contém spoilers");
    await expect(
      veil.getByText(isMobile ? "Toque para revelar" : "Clique para revelar"),
    ).toBeVisible();
    await expect(main.locator('details[data-cover="spoiler"]')).toHaveCount(0);
    await expect(main).not.toContainText("the final boss falls");
    const reveal = page.getByRole("button", {
      name: "Revelar captura com spoiler",
    });
    await expect(reveal).toHaveAttribute("data-spoilers", "true");
    const before = await reveal.boundingBox();
    await reveal.click();
    await expect(veil).toHaveCount(0);
    const open = page.getByRole("button", {
      name: "Abrir captura em tela cheia",
    });
    expect(await open.boundingBox()).toEqual(before);
    // In the card under the game, where every plain capture has it, not in
    // a box of its own under the picture.
    await expect(main.locator(".screenshot-game + p")).toHaveText(
      "the final boss falls",
    );
    await expect(main.locator("article").first()).not.toContainText(
      "the final boss falls",
    );
    await page.getByRole("button", { name: "Ocultar spoilers" }).click();
    await expect(veil).toBeVisible();
    await expect(main).not.toContainText("the final boss falls");
    await expect(reveal).toBeFocused();
  });

  /**
   * A capture whose file went missing from storage. The tile showed the
   * browser's broken-image glyph with the description spilling over it as
   * alt text, and the capture's page an empty black frame.
   */
  test("a capture whose file is gone says so on its tile and its page", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("shotsgone");
    accounts.push(owner);
    const shot = await giveScreenshot(owner, {
      game: 1,
      description: "a capture whose file is gone",
    });
    // With a small WebP too, so the tile tries both before it gives up.
    await fixtureQuery(
      owner,
      `update public.screenshots
          set thumbnail_url = 'screenshots/' || profile_id || '/' || gen_random_uuid() || '.webp',
              thumbnail_width = 640, thumbnail_height = 480
        where profile_id = $1 and id = $2`,
      [owner.id, shot.id],
    );
    const tried = new Set<string>();
    await page.route("**/screenshots/*/*.webp", (route) => {
      tried.add("thumbnail");
      return route.fulfill({ status: 404, body: "" });
    });
    await page.route("https://cdn.imgchest.com/files/e2e-*.png", (route) => {
      tried.add("picture");
      return route.fulfill({ status: 404, body: "" });
    });

    await page.goto(`/pt-BR/shots/${owner.username}`);
    const tile = page.locator(".screenshot-gallery-slot");
    await expect(tile).toHaveCount(1, { timeout: 30_000 });
    await expect(tile.getByText("Imagem indisponível")).toBeVisible();
    expect([...tried].sort()).toEqual(["picture", "thumbnail"]);
    await expect(tile.locator("img")).toHaveCount(0);
    // Still a way to the capture's page, its words and its thread.
    await expect(
      tile.getByRole("link", { name: "Abrir captura de E2E Game 01" }),
    ).toBeVisible();

    await page.goto(`/pt-BR/shot/${shot.public_id}`);
    const main = page.locator("main.screenshot-page");
    await expect(
      main.getByText("Esta imagem não está mais disponível."),
    ).toBeVisible();
    await expect(main.locator("article").first().locator("img")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Abrir captura em tela cheia" }),
    ).toHaveCount(0);
    await expect(main.locator(".screenshot-game + p")).toHaveText(
      "a capture whose file is gone",
    );
  });

  /**
   * The capture's page opens its picture full screen, where it can be looked
   * into: there was no way to do that on the page at all, and on a phone no
   * way at all.
   */
  test("the capture's picture opens the viewer and zooms from the keyboard", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("shotsviewer");
    accounts.push(owner);
    const shot = await giveScreenshot(owner, {
      game: 1,
      description: "a sunset on the first map",
    });
    await page.route("https://cdn.imgchest.com/files/e2e-*.png", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#6655cc"/></svg>',
      }),
    );
    await page.goto(`/pt-BR/shot/${shot.public_id}`);
    const open = page.getByRole("button", {
      name: "Abrir captura em tela cheia",
    });
    await open.click();
    const viewer = page.getByRole("dialog", { name: "Captura de E2E Game 01" });
    await expect(viewer).toBeVisible();
    const stage = viewer.locator(".media-lightbox-stage");
    await expect(stage).not.toHaveAttribute("data-zoomed", "true");
    await page.keyboard.press("+");
    await expect(stage).toHaveAttribute("data-zoomed", "true");
    await expect(
      viewer.getByRole("button", { name: "Reduzir imagem" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("0");
    await expect(stage).not.toHaveAttribute("data-zoomed", "true");
    // A click zooms in where it lands; a second one comes back out.
    await stage.click({ position: { x: 40, y: 40 } });
    await expect(stage).toHaveAttribute("data-zoomed", "true");
    await stage.click({ position: { x: 40, y: 40 } });
    await expect(stage).not.toHaveAttribute("data-zoomed", "true");
    // The caption is the description, said once under the picture rather
    // than repeated from the title.
    await expect(viewer.locator(".media-lightbox-caption")).toHaveText(
      "a sunset on the first map",
    );
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
    await expect(open).toBeFocused();
  });

  test("the owner can publish from the gallery's hero and its empty state", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("shotspublish");
    accounts.push(owner);
    const context = await browser.newContext();
    await signIn(context, owner);
    const page = await context.newPage();
    await page.goto(`/pt-BR/shots/${owner.username}`);
    const publish = page.getByRole("link", { name: "Publicar captura" });
    // One in the hero, one in the empty gallery, both where the header's
    // "+" goes.
    await expect(publish).toHaveCount(2, { timeout: 30_000 });
    for (const link of await publish.all())
      await expect(link).toHaveAttribute(
        "href",
        "/pt-BR/search?create=screenshot",
      );
    await context.close();
  });
});
