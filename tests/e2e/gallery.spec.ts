import { expect, test, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveClip,
  giveScreenshot,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import { serveClipMedia } from "./fixtures/clip-media";

/**
 * The Galeria (`/gallery/<username>`), which the browser reads for itself:
 * its Shots and Clips tabs, its grid, its viewer, and the shot's and the
 * clip's own pages.
 *
 * The page used to read the gallery on the server, hydrate every game in it
 * from IGDB, and only then answer, so nothing was on screen until both had
 * finished. Now the hero goes out on the profile alone and the grid arrives
 * underneath it, which is worth a test of its own: the suite could otherwise
 * pass on a page that renders its frame and never fills it.
 *
 * Clips are rows with keys under `clips/` (`giveClip`) whose files the specs
 * answer from the fixture clips (`serveClipMedia`); the test environment has
 * no Blob to upload to.
 */
test.describe("the gallery", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    // One at a time: a viewer who liked the owner's shot shares rows with
    // the owner, and two accounts deleted at once deadlock over them.
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  /** The cookie banner arrives after hydration and covers the foot. */
  const dismissConsent = (page: Page) =>
    page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});

  /**
   * An item's page as it is drawn. Its loading skeleton is a `main` of the
   * same class and kind, and as the page streams in, React draws it in place
   * while the server's copy still waits in a hidden <div> (for about 150 ms
   * on the built server), so a strict locator for the page met two and
   * failed at once.
   */
  const itemPage = (page: Page, kind?: "shot" | "clip") =>
    page.locator(
      `main.screenshot-page${kind ? `[data-kind="${kind}"]` : ""}:not([aria-busy]):visible`,
    );

  const solidPicture = {
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#6655cc"/></svg>',
  };

  test("the frame arrives first and the grid fills in", async ({ page }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galgrid");
    accounts.push(owner);
    await giveScreenshot(owner, { game: 1, description: "a kept moment" });
    await giveScreenshot(owner, { game: 2, description: "another one" });

    await page.goto(`/pt-BR/gallery/${owner.username}`);
    // The heading does not wait on the gallery.
    await expect(page.locator("main h1").first()).toBeVisible();

    await expect(page.locator("[data-shelf-skeleton]")).toHaveCount(0, {
      timeout: 30_000,
    });

    // Both rows, drawn from the catalogue entries the same read returned.
    await expect(page.locator(".screenshot-gallery-grid > *")).toHaveCount(2);
    // The tabs and the hero's counts came from reads of their own, so a
    // frame that renders without them is a page that looks finished and is
    // not.
    const tabs = page
      .getByRole("navigation", { name: "Shots e clips" })
      .getByRole("link");
    await expect(tabs).toHaveCount(2);
    await expect(tabs.first()).toHaveAttribute("aria-current", "page");
    await expect(page.locator("[data-workspace-hero]")).toContainText("2");
  });

  test("Shots and Clips are tabs, each with its count", async ({ page }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galtabs");
    accounts.push(owner);
    await giveScreenshot(owner, { game: 1, description: "a still" });
    await giveScreenshot(owner, { game: 2, description: "another still" });
    const clip = await giveClip(owner, {
      game: 3,
      description: "a boss falls",
      durationMs: 3_000,
    });
    await serveClipMedia(page);

    await page.goto(`/pt-BR/gallery/${owner.username}`);
    const tabs = page.getByRole("navigation", { name: "Shots e clips" });
    const shots = tabs.getByRole("link", { name: /^Shots/ });
    const clips = tabs.getByRole("link", { name: /^Clips/ });
    // Shots first, by default, and each tab says how many it holds.
    await expect(shots).toHaveAttribute("aria-current", "page");
    await expect(shots).toContainText("2", { timeout: 30_000 });
    await expect(clips).toContainText("1");
    await expect(page.locator(".screenshot-gallery-slot")).toHaveCount(2);
    await expect(
      page.locator('.screenshot-gallery-slot[data-kind="clip"]'),
    ).toHaveCount(0);

    await clips.click();
    await expect(page).toHaveURL(/[?&]kind=clips\b/);
    await expect(clips).toHaveAttribute("aria-current", "page");
    const tile = page.locator('.screenshot-gallery-slot[data-kind="clip"]');
    await expect(tile).toHaveCount(1, { timeout: 30_000 });
    await expect(page.locator(".screenshot-gallery-slot")).toHaveCount(1);
    // Its poster with the play mark and its length, and its conversation
    // through the comment button under it.
    await expect(tile.locator("[data-clip-mark]")).toHaveCount(1);
    await expect(tile.locator("[data-clip-duration]")).toHaveText(
      "Duração 0:03",
    );
    await expect(tile.locator("img").first()).toHaveAttribute(
      "src",
      /\/clips\/[0-9a-f-]+\/[0-9a-f-]+\.webp$/,
    );
    await expect(
      tile.locator('.screenshot-gallery-meta [data-reaction="comment"]'),
    ).toHaveAttribute(
      "href",
      `/pt-BR/clip/${clip.public_id}#content-comments-title`,
    );
    await expect(page.locator("[data-pagination-start] h2")).toHaveText(
      "1 clip encontrado",
    );

    // The address is the tab: a reload lands on it.
    await page.reload();
    await expect(clips).toHaveAttribute("aria-current", "page");
  });

  test("a clip previews silently under the pointer, and stops when it leaves", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "a finger has no hover: the next case covers it");
    test.setTimeout(90_000);
    const owner = await createAccount("galpreview");
    accounts.push(owner);
    await giveClip(owner, { game: 1, description: "a preview" });
    const asked = await serveClipMedia(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });

    await page.goto(`/pt-BR/gallery/${owner.username}?kind=clips`);
    await dismissConsent(page);
    const tile = page.locator('.screenshot-gallery-slot[data-kind="clip"]');
    await expect(tile).toHaveCount(1, { timeout: 30_000 });
    const preview = tile.locator("video[data-clip-preview]");
    // Nothing is fetched for a clip until it is pointed at.
    await expect(preview).toHaveAttribute("preload", "none");
    await expect(preview).not.toHaveAttribute("src", /./);
    expect(asked).not.toContain("webm");

    // Its length is in its name: the label replaces the pill's own words.
    const button = tile.getByRole("button", {
      name: "Assistir ao clip de E2E Game 01, duração 0:03",
      exact: true,
    });
    await button.hover();
    await expect(preview).toHaveAttribute("data-clip-preview", "playing", {
      timeout: 10_000,
    });
    expect(
      await preview.evaluate((video: HTMLVideoElement) => video.muted),
    ).toBe(true);
    await expect(tile.locator("[data-clip-mark]")).toHaveCSS("opacity", "0");

    await page.mouse.move(0, 0);
    await expect(preview).toHaveAttribute("data-clip-preview", "idle");
    await expect(preview).not.toHaveAttribute("src", /./);
  });

  test("no preview for a finger, nor for a reader who asked for less motion", async ({
    page,
    isMobile,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galstill");
    accounts.push(owner);
    await giveClip(owner, { game: 1, description: "a still clip" });
    await serveClipMedia(page);
    if (!isMobile) await page.emulateMedia({ reducedMotion: "reduce" });

    await page.goto(`/pt-BR/gallery/${owner.username}?kind=clips`);
    const tile = page.locator('.screenshot-gallery-slot[data-kind="clip"]');
    await expect(tile).toHaveCount(1, { timeout: 30_000 });
    await expect(tile.locator("[data-clip-mark]")).toHaveCount(1);
    // No player in the tile at all: nothing to start by accident.
    await expect(tile.locator("video")).toHaveCount(0);
  });

  test("the viewer walks shots and clips in the grid's order and plays a clip", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const owner = await createAccount("galviewer");
    accounts.push(owner);
    await giveScreenshot(owner, { game: 1, description: "the first still" });
    const clip = await giveClip(owner, { game: 2, description: "the clip" });
    await serveClipMedia(page);
    await page.route("https://cdn.imgchest.com/files/e2e-*.png", (route) =>
      route.fulfill(solidPicture),
    );
    // One grid of both kinds: the shots tab's answer with the clips tab's
    // rows after it, the shape a gallery of both kinds has, so the viewer is
    // walked across a shot and a clip.
    await page.route(
      `**/api/v1/profiles/${owner.username}/screenshots?**`,
      async (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.get("kind") !== "shots") return route.continue();
        const response = await route.fetch();
        const body = await response.json();
        url.searchParams.set("kind", "clips");
        const clips = await (await route.fetch({ url: url.href })).json();
        body.data = [...body.data, ...clips.data];
        body.catalog = [...body.catalog, ...clips.catalog];
        await route.fulfill({ response, json: body });
      },
    );

    await page.goto(`/pt-BR/gallery/${owner.username}`);
    await dismissConsent(page);
    const tiles = page.locator(".screenshot-gallery-slot");
    await expect(tiles).toHaveCount(2, { timeout: 30_000 });
    await page
      .getByRole("button", { name: "Ver shot de E2E Game 01 em tela cheia" })
      .click();
    const viewer = page.getByRole("dialog", { name: "Shot de E2E Game 01" });
    await expect(viewer).toBeVisible();
    await expect(viewer.locator(".media-lightbox-caption")).toContainText(
      "1 / 2",
    );
    // The shot's own page, a press away.
    await expect(
      viewer.getByRole("link", { name: "Abrir a página do shot" }),
    ).toHaveAttribute("href", /\/pt-BR\/shot\/[^/]+$/);

    // The arrow steps to the clip: the site's player, on its poster with
    // its large play button, waiting to be played, and nothing to zoom.
    await page.keyboard.press("ArrowRight");
    const clipViewer = page.getByRole("dialog", {
      name: "Clip de E2E Game 02",
    });
    await expect(clipViewer).toBeVisible();
    const player = clipViewer.locator(
      ".media-lightbox-stage [data-video-player]",
    );
    const video = player.locator("video");
    await expect(video).toHaveAttribute("poster", /\/clips\/.+\.avif$/);
    await expect(video).toHaveAttribute("src", /\/clips\/.+\.webm$/);
    await expect(video).not.toHaveAttribute("controls");
    await expect(
      player.getByRole("button", { name: "Reproduzir" }),
    ).toBeVisible();
    await expect(video).toHaveAttribute("preload", "metadata");
    expect(await video.evaluate((node: HTMLVideoElement) => node.paused)).toBe(
      true,
    );
    await expect(
      clipViewer.getByRole("button", { name: "Ampliar imagem" }),
    ).toHaveCount(0);
    await expect(
      clipViewer.getByRole("link", { name: "Abrir a página do clip" }),
    ).toHaveAttribute("href", `/pt-BR/clip/${clip.public_id}`);
    // With the player focused the arrows are its own: they seek the clip
    // and leave the set where it is.
    await player.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(clipViewer).toBeVisible();
    await expect(clipViewer.locator(".media-lightbox-caption")).toContainText(
      "2 / 2",
    );

    // Played, then stepped away from: it stops, and the next step wraps to
    // the shot.
    await video.evaluate((node: HTMLVideoElement) => {
      node.muted = true;
      return node.play();
    });
    expect(await video.evaluate((node: HTMLVideoElement) => node.paused)).toBe(
      false,
    );
    await clipViewer.getByRole("button", { name: "Próxima mídia" }).click();
    await expect(viewer).toBeVisible();
    await expect(page.locator(".media-lightbox-stage video")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
  });

  test("a clip's page plays it from its poster, with the post under it", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galclippage");
    accounts.push(owner);
    const clip = await giveClip(owner, {
      game: 1,
      description: "the moment it clicked",
    });
    await serveClipMedia(page);

    await page.goto(`/pt-BR/clip/${clip.public_id}`);
    const main = itemPage(page, "clip");
    const video = main.locator("[data-clip-player] [data-video-player] video");
    await expect(video).toBeVisible({ timeout: 30_000 });
    expect(await video.getAttribute("poster")).toMatch(
      new RegExp(`/${clip.poster.replace(/[.]/g, "[.]")}$`),
    );
    // The site's player, not the browser's controls: the large play button
    // and the clip's length on the poster.
    await expect(video).not.toHaveAttribute("controls");
    await expect(
      main
        .locator("[data-clip-player]")
        .getByRole("button", { name: "Reproduzir" }),
    ).toBeVisible();
    await expect(
      main.locator("[data-clip-player] [data-clip-duration]"),
    ).toHaveText(/0:03$/);
    await expect(video).toHaveAttribute("preload", "metadata");
    expect(await video.getAttribute("autoplay")).toBeNull();
    expect(await video.evaluate((node: HTMLVideoElement) => node.paused)).toBe(
      true,
    );
    // The frame is 16:9 whatever the clip's own shape.
    const frame = await main.locator("[data-clip-player]").boundingBox();
    expect(Math.abs(frame!.width / frame!.height - 16 / 9)).toBeLessThan(0.02);
    // The post a shot's page has: the game, the words, the reactions.
    await expect(
      main.locator(".screenshot-game-title:visible"),
    ).toHaveAttribute("href", "/pt-BR/game/e2e-game-1");
    await expect(
      main.locator(".screenshot-game + [data-rich-text]"),
    ).toHaveText("the moment it clicked");
    await expect(main.locator(".content-like").first()).toBeVisible();
  });

  test("an id of the other kind is sent to its own page", async ({ page }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galkinds");
    accounts.push(owner);
    const shot = await giveScreenshot(owner, { game: 1, description: "still" });
    const clip = await giveClip(owner, { game: 2, description: "moving" });
    await serveClipMedia(page);

    // The page of the right kind, and nothing of the loading state left
    // beside it once it is there.
    const loading = page.locator('main[aria-busy="true"]');
    await page.goto(`/pt-BR/shot/${clip.public_id}`);
    await expect(page).toHaveURL(new RegExp(`/pt-BR/clip/${clip.public_id}$`));
    await expect(itemPage(page, "clip")).toBeVisible({ timeout: 30_000 });
    await expect(loading).toHaveCount(0);

    await page.goto(`/pt-BR/clip/${shot.public_id}`);
    await expect(page).toHaveURL(new RegExp(`/pt-BR/shot/${shot.public_id}$`));
    await expect(itemPage(page, "shot")).toBeVisible({ timeout: 30_000 });
    await expect(loading).toHaveCount(0);
  });

  test("the old addresses move to the gallery for good, with their query", async ({
    request,
  }) => {
    // The proxy answers before any page, so nobody has to exist.
    const u = "somebody";
    const answer = async (path: string) => {
      const response = await request.get(path, { maxRedirects: 0 });
      return {
        status: response.status(),
        location: response.headers().location ?? "",
      };
    };
    let moved = await answer(`/pt-BR/shots/${u}?sort=old&kind=clips`);
    expect(moved.status).toBe(308);
    expect(moved.location).toMatch(
      new RegExp(`/pt-BR/gallery/${u}[?]sort=old&kind=clips$`),
    );
    // The profile's old tab goes straight there, one hop.
    moved = await answer(`/pt-BR/u/${u}/shots`);
    expect(moved.status).toBe(308);
    expect(moved.location).toMatch(new RegExp(`/pt-BR/gallery/${u}$`));
    // The bare shortcut too, to the bare gallery (which then asks for a
    // session, as the shortcut did).
    moved = await answer("/en/shots");
    expect(moved.status).toBe(308);
    expect(moved.location).toMatch(/\/en\/gallery$/);
  });

  test("gallery pagination smoothly returns to results and preserves its filters", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galpages");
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
        body.total = body.safe_count = body.matching = body.shot_count = 49;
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
    await page.goto(`/pt-BR/gallery/${owner.username}?sort=old`);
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
    // A read still on its way when the page closes has no answer left to
    // rewrite (see the last test of the build before clips).
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("the gallery marks only the viewer's own like", async ({
    browser,
    page,
  }) => {
    test.setTimeout(120_000);
    const owner = await createAccount("gallikedowner");
    const viewer = await createAccount("gallikedviewer");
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

    await signedInPage.goto(`/pt-BR/gallery/${owner.username}`);
    const tile = signedInPage.locator(".screenshot-gallery-slot").first();
    await expect(tile.locator(".screenshot-gallery-game")).toHaveAttribute(
      "href",
      "/pt-BR/game/e2e-game-1",
    );
    // The tile's like is the site's button: pressed, in the liked colour,
    // its heart filled.
    const tileLike = tile.locator(
      '.screenshot-gallery-meta [data-reaction="like"]',
    );
    await expect(tileLike).toHaveAttribute("aria-pressed", "true");
    await expect(tileLike).toHaveAttribute("data-liked", "true");
    await expect(tileLike.locator("svg")).toHaveAttribute(
      "fill",
      "currentColor",
    );

    await page.goto(`/pt-BR/gallery/${owner.username}`);
    const publicTile = page.locator(".screenshot-gallery-slot").first();
    // Signed out, nobody's like: the way in to sign in, its heart empty.
    const publicLike = publicTile.locator(
      '.screenshot-gallery-meta [data-reaction="like"]',
    );
    await expect(publicLike).not.toHaveAttribute("data-liked", "true");
    await expect(publicLike).toHaveAttribute("href", /^\/pt-BR\/login\?next=/);
    await expect(publicLike.locator("svg")).toHaveAttribute("fill", "none");
    await context.close();
  });

  /**
   * Taking your own items down, from the two places they are listed.
   *
   * Both were dead ends: the gallery card was one big link to the item's
   * page, and the activity stream skipped screenshots when it drew the
   * owner's edit and remove controls, so the only way to delete one was to
   * open it and find the menu there, one at a time.
   */
  test("the owner can remove a shot or a clip where it is shown", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const owner = await createAccount("galdelete");
    accounts.push(owner);
    await giveScreenshot(owner, { game: 1, description: "taken down later" });
    const context = await browser.newContext();
    await signIn(context, owner);
    const page = await context.newPage();
    await serveClipMedia(page);

    // In the stream, beside the same controls a review of theirs carries.
    // The shot alone, so its card spans the row. Beside a second card it is
    // half as wide (439px of footer at 1280), and a footer under 30rem puts
    // these controls on a row of their own on purpose, as a phone does
    // (content-actions.css): the clip comes after, for the gallery's tab.
    await page.goto(`/pt-BR/u/${owner.username}`);
    // Visible only: while the page is still streaming, Next keeps the next
    // chunk in a hidden <div> at the end of the body before moving it in.
    const entry = page
      .locator('.activity-entry[data-kind="screenshot"]:visible')
      .filter({ hasText: "compartilhou um shot de" });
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

    // And on the gallery, over the tile, on each tab. Two presses, like
    // every other removal: the first one only arms it.
    await giveClip(owner, { game: 2, description: "a clip taken down" });
    for (const tab of ["", "?kind=clips"]) {
      await page.goto(`/pt-BR/gallery/${owner.username}${tab}`);
      const tile = page.locator(".screenshot-gallery-slot");
      await expect(tile).toHaveCount(1, { timeout: 30_000 });
      const remove = tile.locator(".screenshot-gallery-delete");
      await expect(remove).toHaveAccessibleName(
        tab ? "Remover clip" : "Remover shot",
      );
      await remove.click();
      await expect(remove).toHaveAttribute("data-armed", "true");
      await remove.click();
      await expect(page.locator(".screenshot-gallery-slot")).toHaveCount(0, {
        timeout: 30_000,
      });
    }
    await context.close();
  });

  test("a filter is a read rather than a page", async ({ page }) => {
    const owner = await createAccount("galfilter");
    accounts.push(owner);
    await giveScreenshot(owner, { game: 1, description: "kept" });

    await page.goto(`/pt-BR/gallery/${owner.username}?spoilers=spoilers`);
    await dismissConsent(page);
    await expect(page.locator("main h1").first()).toBeVisible();
    await expect(page.locator("[data-shelf-skeleton]")).toHaveCount(0, {
      timeout: 30_000,
    });
    // Nothing is marked as a spoiler, so this filter empties the grid without
    // emptying the page: the tabs, the filters and the way out stay put.
    await expect(page.locator(".screenshot-gallery-grid > *")).toHaveCount(0);
    await expect(
      page.getByRole("navigation", { name: "Shots e clips" }).getByRole("link"),
    ).toHaveCount(2);
    await expect(
      page.getByRole("heading", { name: "Nada com esse filtro" }),
    ).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: "Spoilers" }),
    ).toContainText("Com spoiler");
    await page.getByRole("link", { name: "Limpar filtros" }).click();
    await expect(page).not.toHaveURL(/spoilers=/);
    await expect(page.locator(".screenshot-gallery-slot")).toHaveCount(1);
  });

  /**
   * What a gallery may show of an item that has to be asked for. A
   * sensitive one was drawn in the clear (the gallery never read the mark),
   * and a spoiler's description sat under its covered tile and was its alt
   * text, which is the spoiler the cover was hiding.
   */
  test("covered items are veiled and keep their words to themselves", async ({
    page,
    isMobile,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galveils");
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
    await page.route("https://cdn.imgchest.com/files/e2e-*.png", (route) =>
      route.fulfill(solidPicture),
    );

    await page.goto(`/pt-BR/gallery/${owner.username}`);
    await dismissConsent(page);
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
    // By its mark rather than its veil, which goes when it is revealed.
    const marked = page.locator(
      '.screenshot-gallery-slot[data-spoilers="true"]',
    );
    // The spoiler's words are on its page only: not under the tile, not as
    // the picture's alt text.
    await expect(page.locator("main")).not.toContainText(
      "the final boss falls",
    );
    await expect(spoilerTile.locator("img")).not.toHaveAttribute(
      "alt",
      /final boss/,
    );
    // The first press reveals it where it is; only then does it open, and
    // its words still stay off the grid.
    await marked
      .getByRole("button", { name: "Revelar shot com spoiler" })
      .click();
    await expect(marked.locator("[data-veil]")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText(
      "the final boss falls",
    );
    await marked
      .getByRole("button", { name: "Ver shot de E2E Game 02 em tela cheia" })
      .click();
    const viewer = page.getByRole("dialog", { name: "Shot de E2E Game 02" });
    await expect(viewer).toBeVisible();
    // The sensitive one, still covered, is not in the viewer's set: one
    // item, so no strip and no steps.
    await expect(
      viewer.getByRole("button", { name: "Próxima imagem" }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Its page veils the picture where it stands, with the words for the
    // pointer in hand: revealing it moves nothing, the description comes
    // with it, and it covers again.
    await page.goto(`/pt-BR/shot/${spoiler.public_id}`);
    const main = itemPage(page);
    const veil = main.locator('[data-veil="spoiler"]');
    await expect(veil).toContainText("Este shot contém spoilers");
    await expect(
      veil.getByText(isMobile ? "Toque para revelar" : "Clique para revelar"),
    ).toBeVisible();
    await expect(main.locator('details[data-cover="spoiler"]')).toHaveCount(0);
    await expect(main).not.toContainText("the final boss falls");
    const reveal = page.getByRole("button", {
      name: "Revelar shot com spoiler",
    });
    await expect(reveal).toHaveAttribute("data-spoilers", "true");
    const before = await reveal.boundingBox();
    await reveal.click();
    await expect(veil).toHaveCount(0);
    const open = page.getByRole("button", {
      name: "Abrir shot em tela cheia",
    });
    expect(await open.boundingBox()).toEqual(before);
    // In the card under the game, where every plain item has it, not in a
    // box of its own under the picture.
    await expect(
      main.locator(".screenshot-game + [data-rich-text]"),
    ).toHaveText("the final boss falls");
    await expect(main.locator("article").first()).not.toContainText(
      "the final boss falls",
    );
    await page.getByRole("button", { name: "Ocultar spoilers" }).click();
    await expect(veil).toBeVisible();
    await expect(main).not.toContainText("the final boss falls");
    await expect(reveal).toBeFocused();
  });

  test("a covered clip is veiled on its tile and its page, and plays once revealed", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galclipveil");
    accounts.push(owner);
    const spoiler = await giveClip(owner, {
      game: 1,
      description: "the twist",
      spoilers: true,
    });
    const sensitive = await giveClip(owner, {
      game: 2,
      description: "not for everyone",
      sensitive: true,
    });
    await serveClipMedia(page);

    await page.goto(`/pt-BR/gallery/${owner.username}?kind=clips`);
    const tiles = page.locator('.screenshot-gallery-slot[data-kind="clip"]');
    await expect(tiles).toHaveCount(2, { timeout: 30_000 });
    for (const veil of ["spoiler", "sensitive"]) {
      const tile = tiles.filter({ has: page.locator(`[data-veil="${veil}"]`) });
      await expect(tile).toHaveCount(1);
      // No play mark and no preview under a veil.
      await expect(tile.locator("[data-clip-mark]")).toHaveCount(0);
      await expect(tile.locator("video")).toHaveCount(0);
    }
    await expect(page.locator("main")).not.toContainText("the twist");

    // The spoiler's page: the poster under the veil, the player once asked.
    await page.goto(`/pt-BR/clip/${spoiler.public_id}`);
    await dismissConsent(page);
    const player = itemPage(page, "clip").locator("[data-clip-player]");
    await expect(player.locator('[data-veil="spoiler"]')).toContainText(
      "Este clip contém spoilers",
      { timeout: 30_000 },
    );
    await expect(player.locator("video")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Revelar clip com spoiler" })
      .click();
    await expect(player.locator("[data-video-player] video")).toHaveAttribute(
      "preload",
      "metadata",
    );
    await expect(
      player.getByRole("button", { name: "Reproduzir" }),
    ).toBeVisible();
    await expect(
      page.locator(".screenshot-game + [data-rich-text]"),
    ).toHaveText("the twist");

    // The sensitive one's page: its cover, and no player until it opens.
    await page.goto(`/pt-BR/clip/${sensitive.public_id}`);
    const clipPage = itemPage(page, "clip");
    const cover = clipPage.locator('details[data-cover="sensitive"]');
    await expect(cover).toBeVisible({ timeout: 30_000 });
    await expect(clipPage.locator("[data-clip-player] video")).toHaveCount(0);
    await cover.locator("summary").click();
    await expect(clipPage.locator("[data-clip-player] video")).toBeVisible();
  });

  /**
   * An item whose file went missing from storage. The tile showed the
   * browser's broken-image glyph with the description spilling over it as
   * alt text, and the item's page an empty black frame.
   */
  test("a shot whose file is gone says so on its tile and its page", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galgone");
    accounts.push(owner);
    const shot = await giveScreenshot(owner, {
      game: 1,
      description: "a shot whose file is gone",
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

    await page.goto(`/pt-BR/gallery/${owner.username}`);
    const tile = page.locator(".screenshot-gallery-slot");
    await expect(tile).toHaveCount(1, { timeout: 30_000 });
    await expect(tile.getByText("Imagem indisponível")).toBeVisible();
    expect([...tried].sort()).toEqual(["picture", "thumbnail"]);
    await expect(tile.locator("img")).toHaveCount(0);
    // Still a way to the shot's page, its words and its thread.
    await expect(
      tile.getByRole("link", { name: "Abrir shot de E2E Game 01" }),
    ).toHaveAttribute("href", `/pt-BR/shot/${shot.public_id}`);

    await page.goto(`/pt-BR/shot/${shot.public_id}`);
    const main = itemPage(page);
    await expect(
      main.getByText("Esta imagem não está mais disponível."),
    ).toBeVisible();
    await expect(main.locator("article").first().locator("img")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Abrir shot em tela cheia" }),
    ).toHaveCount(0);
    await expect(
      main.locator(".screenshot-game + [data-rich-text]"),
    ).toHaveText("a shot whose file is gone");
  });

  /**
   * A clip whose video went missing from storage. Its page's player is in
   * the server's HTML and starts loading before the page hydrates, and React
   * does not replay a media error that fired before it was listening: the
   * page kept the browser's dead player on the poster. The scripts are held
   * back here so the 404 lands first, and the page must still say so.
   */
  test("a clip whose file is gone says so on its page, even before it hydrates", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galclipgone");
    accounts.push(owner);
    const clip = await giveClip(owner, {
      game: 1,
      description: "a clip whose file is gone",
    });
    const asked = await serveClipMedia(page, { missing: ["webm"] });
    // Whether the video's error came before React had the element.
    await page.addInitScript(() => {
      document.addEventListener(
        "error",
        (event) => {
          const node = event.target;
          const seen = window as unknown as { clipErrorEarly?: boolean };
          if (!(node instanceof HTMLVideoElement) || "clipErrorEarly" in seen)
            return;
          seen.clipErrorEarly = !Object.keys(node).some((key) =>
            key.startsWith("__reactFiber$"),
          );
        },
        true,
      );
    });
    await page.route("**/_next/static/chunks/**", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      await route.continue();
    });

    await page.goto(`/pt-BR/clip/${clip.public_id}`);
    const main = itemPage(page, "clip");
    const gone = main.getByText("Este clip não está mais disponível.");
    await expect(gone).toBeVisible({ timeout: 30_000 });
    expect(asked).toContain("webm");
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { clipErrorEarly?: boolean }).clipErrorEarly,
      ),
      "the video failed after hydration: the race was not reproduced",
    ).toBe(true);
    // The player's 16:9 frame, so the page moves nothing, and no player.
    const frame = await gone.locator("..").boundingBox();
    expect(Math.abs(frame!.width / frame!.height - 16 / 9)).toBeLessThan(0.02);
    await expect(main.locator("video")).toHaveCount(0);
    await expect(
      main.locator(".screenshot-game + [data-rich-text]"),
    ).toHaveText("a clip whose file is gone");
  });

  test("a clip whose file is gone says so in the viewer", async ({ page }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galviewgone");
    accounts.push(owner);
    const clip = await giveClip(owner, {
      game: 1,
      description: "gone from the viewer",
    });
    await serveClipMedia(page, { missing: ["webm"] });

    await page.goto(`/pt-BR/gallery/${owner.username}?kind=clips`);
    await dismissConsent(page);
    const tile = page.locator('.screenshot-gallery-slot[data-kind="clip"]');
    await expect(tile).toHaveCount(1, { timeout: 30_000 });
    await tile
      .getByRole("button", { name: "Assistir ao clip de E2E Game 01" })
      .click();
    const viewer = page.getByRole("dialog", { name: "Clip de E2E Game 01" });
    const stage = viewer.locator('.media-lightbox-stage[data-media="video"]');
    // In the clip page's words, rather than a dead player on the poster.
    await expect(stage).toContainText("Este clip não está mais disponível.", {
      timeout: 15_000,
    });
    await expect(stage.locator("video")).toHaveCount(0);
    // Its page is still a press away: the words and the thread are there.
    await expect(
      viewer.getByRole("link", { name: "Abrir a página do clip" }),
    ).toHaveAttribute("href", `/pt-BR/clip/${clip.public_id}`);
  });

  /**
   * While the replicas are replaced one at a time, a replica on the build
   * before clips drops `kind` from the query and answers every item, without
   * the per-kind counts: the Clips tab filled with all of them under "N
   * clips encontrados". Each tab keeps its own kind, and says no number it
   * does not have.
   */
  test("an answer from the build before clips keeps each tab to its kind", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galroll");
    accounts.push(owner);
    await giveScreenshot(owner, { game: 1, description: "a still" });
    await giveScreenshot(owner, { game: 2, description: "another still" });
    await giveClip(owner, { game: 3, description: "a clip" });
    await serveClipMedia(page);
    await page.route(
      `**/api/v1/profiles/${owner.username}/screenshots?**`,
      async (route) => {
        const url = new URL(route.request().url());
        url.searchParams.delete("kind");
        const response = await route.fetch({ url: url.href });
        const body = await response.json();
        delete body.shot_count;
        delete body.clip_count;
        await route.fulfill({ response, json: body });
      },
    );

    await page.goto(`/pt-BR/gallery/${owner.username}`);
    const tabs = page.getByRole("navigation", { name: "Shots e clips" });
    const heading = page.locator("[data-pagination-start] h2");
    const tiles = page.locator(".screenshot-gallery-slot");
    const clipTiles = page.locator(
      '.screenshot-gallery-slot[data-kind="clip"]',
    );
    await expect(tiles).toHaveCount(2, { timeout: 30_000 });
    await expect(clipTiles).toHaveCount(0);
    await expect(heading).toHaveText("Shots");
    await expect(tabs.getByRole("link", { name: /^Shots/ })).toHaveText(
      "Shots",
    );

    await tabs.getByRole("link", { name: /^Clips/ }).click();
    await expect(page).toHaveURL(/[?&]kind=clips\b/);
    await expect(clipTiles).toHaveCount(1, { timeout: 30_000 });
    await expect(tiles).toHaveCount(1);
    await expect(heading).toHaveText("Clips");
    await expect(tabs.getByRole("link", { name: /^Clips/ })).toHaveText(
      "Clips",
    );
    // The page may still be reading when the test ends, and the context
    // closing under a handler between its fetch and its rewrite disposed
    // the answer it was reading: "Response has been disposed", after every
    // assertion had passed.
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  /**
   * The shot's page opens its picture full screen, where it can be looked
   * into: there was no way to do that on the page at all, and on a phone no
   * way at all.
   */
  test("the shot's picture opens the viewer and zooms from the keyboard", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galzoom");
    accounts.push(owner);
    const shot = await giveScreenshot(owner, {
      game: 1,
      description: "a sunset on the first map",
    });
    await page.route("https://cdn.imgchest.com/files/e2e-*.png", (route) =>
      route.fulfill(solidPicture),
    );
    await page.goto(`/pt-BR/shot/${shot.public_id}`);
    const open = page.getByRole("button", {
      name: "Abrir shot em tela cheia",
    });
    await open.click();
    const viewer = page.getByRole("dialog", { name: "Shot de E2E Game 01" });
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

  test("the owner can publish from the gallery's hero and its empty tabs", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const owner = await createAccount("galpublish");
    accounts.push(owner);
    const context = await browser.newContext();
    await signIn(context, owner);
    const page = await context.newPage();
    for (const tab of ["", "?kind=clips"]) {
      await page.goto(`/pt-BR/gallery/${owner.username}${tab}`);
      const publish = page.getByRole("link", { name: "Publicar na galeria" });
      // One in the hero, one in the empty tab, both where the header's "+"
      // goes.
      await expect(publish).toHaveCount(2, { timeout: 30_000 });
      for (const link of await publish.all())
        await expect(link).toHaveAttribute(
          "href",
          "/pt-BR/search?create=screenshot",
        );
      await expect(
        page.getByRole("heading", {
          name: tab ? "Nenhum clip ainda" : "Nenhum shot ainda",
        }),
      ).toBeVisible();
    }
    await context.close();
  });
});
