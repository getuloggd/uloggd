import { expect, test } from "@playwright/test";
import { dialogHeaderBarClass } from "@/components/ui/dialog-skin";
import {
  compactFrameClass,
  fullFootClass,
  fullFrameClass,
  fullSourceEditableClass,
  fullTabsRowClass,
  fullToolbarClass,
  fullToolbarRowClass,
  toolbarButtonClass,
} from "@/components/shared/rich-text/editor-classes";
import {
  reviewStudioDialogClass,
  reviewStudioHeaderClass,
} from "@/features/reviews/review-studio-dialog";

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) =>
    console.error(`[browser error] ${error.stack}`),
  );
});

test("uses Home as the community destination without a separate Feed", async ({
  page,
}, testInfo) => {
  await page.goto("/pt-BR");

  // The page's own heading, not a slogan. What this test is about is that
  // Home is where the community lives and there is no separate Feed.
  //
  // It is not drawn any more: the band it sat in carries a picture now, and a
  // reader on the home page already knows which page they are on. So the
  // check is that the page still names itself, for anything that reads the
  // page rather than looks at it, and not that the name is on screen.
  await expect(
    page.getByRole("heading", { level: 1, name: "Comunidade" }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Avaliações recentes" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Em breve" })).toBeVisible();
  await expect(page.locator(".discovery-games")).toHaveCount(3);
  await expect(
    page.locator(".discovery-games .shelf-carousel-track"),
  ).toHaveCount(3);

  if (!testInfo.project.name.startsWith("mobile")) {
    const upcomingTrack = page
      .getByRole("heading", { name: "Em breve" })
      .locator("xpath=ancestor::section[contains(@class, 'discovery-lane')]")
      .locator(".shelf-carousel-track");
    // No arrows or pause: the shelf drifts on its own, forever, and the
    // hand drags it like any other carousel on the site.
    await expect(page.locator(".shelf-carousel-controls")).toHaveCount(0);
    await expect
      .poll(() => upcomingTrack.evaluate((node) => node.scrollLeft), {
        timeout: 10_000,
      })
      .toBeGreaterThan(0);
  }

  const firstReview = page
    .locator(".home-reviews-section .activity-entry[data-kind='review']")
    .first();
  if ((await firstReview.count()) > 0) {
    await expect(firstReview.locator(".activity-avatar")).toBeVisible();
  }
  await expect(page.locator('a[href="/pt-BR/feed"]')).toHaveCount(0);

  const width = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }));
  expect(width.document).toBeLessThanOrEqual(width.viewport);

  // Polled rather than asked once. The assertion is about routing and never
  // wavered; what wavered was the connection, which came back ECONNRESET on a
  // run where the server had also logged a stream error of its own. Retrying
  // the request keeps this test answering the question it is about instead of
  // reporting the network.
  await expect
    .poll(async () => (await page.request.get("/pt-BR/feed")).status())
    .toBe(404);

  // A redirect and then a page: the assertion is about where it lands, not
  // how long the landing takes, and five seconds is a bet on the second.
  await page.goto("/pt-BR/u/route-contract/library");
  await expect(page).toHaveURL("/pt-BR/library/route-contract", {
    timeout: 20_000,
  });
});

test("opens shared menus without composition errors and preserves motion", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.startsWith("mobile"));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/pt-BR");
  // The language is chosen in the footer, under its "Idioma" label: a
  // select like every other, its list drawn and animated as the menus are.
  const languageTrigger = page
    .locator(".platform-footer")
    .getByRole("combobox", { name: "Idioma" });
  await languageTrigger.scrollIntoViewIfNeeded();
  await expect(languageTrigger).toBeVisible();
  await languageTrigger.click();

  const menu = page.getByRole("listbox");
  await expect(menu).toBeVisible();
  await expect(languageTrigger).toHaveAttribute("data-popup-open", "");
  // The list sits inside the select's panel, which carries the open state
  // and the menus' animation.
  const panel = menu.locator("xpath=ancestor::*[@data-open][1]");
  await expect(panel).toHaveAttribute("data-open", "");
  expect(
    await panel.evaluate(
      (element) => getComputedStyle(element).animationDuration,
    ),
  ).toBe("0.15s");
  expect(errors).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  expect(errors).toEqual([]);
});

test("keeps the filter sheet themed and inside the mobile viewport", async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("mobile"));
  await page.addInitScript(() => localStorage.setItem("uloggd:theme", "light"));
  await page.goto("/pt-BR/search");
  await expect(
    page.locator('.catalog-search-page[data-hydrated="true"]'),
  ).toBeVisible({ timeout: 12_000 });

  await page.getByRole("button", { name: /^Filtros(\s*\d+)?$/ }).click();
  const dialog = page.locator("[data-catalog-filters]");
  const footer = page.locator("[data-catalog-filter-actions]");
  await expect(dialog).toBeVisible();
  await expect(footer).toBeVisible();
  await dialog.evaluate(async (element) => {
    await Promise.all(
      element.getAnimations().map((animation) => animation.finished),
    );
  });

  const geometry = await page.evaluate(() => {
    const dialog = document.querySelector(
      "[data-catalog-filters]",
    ) as HTMLElement;
    const footer = document.querySelector(
      "[data-catalog-filter-actions]",
    ) as HTMLElement;
    const overlay = document.querySelector(
      "[data-catalog-filter-overlay]",
    ) as HTMLElement;
    const dialogBox = dialog.getBoundingClientRect();
    const footerBox = footer.getBoundingClientRect();
    const styles = getComputedStyle(dialog);
    return {
      dialogTop: dialogBox.top,
      dialogBottom: dialogBox.bottom,
      dialogLeft: dialogBox.left,
      dialogWidth: dialogBox.width,
      footerBottom: footerBox.bottom,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      background: styles.backgroundColor,
      foreground: styles.color,
      // The sheet and its veil move by transition now (the shared dialog
      // skin's), at the panel and veil speeds of the motion tokens.
      dialogTransitionDuration: styles.transitionDuration,
      overlayTransitionDuration: getComputedStyle(overlay).transitionDuration,
    };
  });

  expect(geometry.dialogTop).toBeGreaterThanOrEqual(0);
  expect(geometry.dialogBottom).toBeLessThanOrEqual(
    geometry.viewportHeight + 2,
  );
  expect(geometry.footerBottom).toBeLessThanOrEqual(
    geometry.viewportHeight + 2,
  );
  // A sheet across the phone's whole width, from the bottom edge.
  expect(geometry.dialogLeft).toBe(0);
  expect(geometry.dialogWidth).toBe(geometry.viewportWidth);
  expect(
    Math.abs(geometry.dialogBottom - geometry.viewportHeight),
  ).toBeLessThanOrEqual(1);
  expect(geometry.background).toBe("rgb(255, 255, 255)");
  expect(geometry.foreground).toBe("rgb(23, 25, 30)");
  expect(geometry.dialogTransitionDuration).toBe("0.22s");
  expect(geometry.overlayTransitionDuration).toBe("0.22s");
});

test("keeps game sharing visible above the desktop catalog score", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.startsWith("mobile"));
  await page.goto("/pt-BR/game/e2e-game-1");
  await expect(
    page.getByRole("heading", { name: "E2E Game 01" }),
  ).toBeVisible();

  const share = page.locator(".game-stage-share:visible");
  const score = page.locator(
    ".game-stage-rail:visible .game-score-line:visible",
  );
  const rail = page.locator(".game-stage-rail:visible");
  await expect(share).toHaveCount(1);
  await expect(score).toHaveCount(1);
  await expect(rail).toHaveCount(1);
  await expect(share).toBeVisible();
  await expect(score).toBeVisible();

  const [shareBox, scoreBox, railBox] = await Promise.all([
    share.boundingBox(),
    score.boundingBox(),
    rail.boundingBox(),
  ]);
  expect(shareBox).not.toBeNull();
  expect(scoreBox).not.toBeNull();
  expect(railBox).not.toBeNull();
  expect(shareBox!.y + shareBox!.height).toBeLessThanOrEqual(scoreBox!.y);
  expect(
    Math.abs(shareBox!.x + shareBox!.width - (railBox!.x + railBox!.width)),
  ).toBeLessThanOrEqual(1);
});

test("links the studio credit above a game to its company page", async ({
  page,
}) => {
  await page.goto("/pt-BR/game/e2e-game-1");

  const studio = page
    .locator(".game-title-company-link")
    .and(page.getByRole("link", { name: "uloggd E2E", exact: true }));
  await expect(studio).toHaveCount(1);
  await expect(studio).toBeVisible();
  await expect(studio).toHaveAttribute("href", "/pt-BR/company/uloggd-e2e");
});

test("a company page opens on its hero and fits a phone", async ({ page }) => {
  // The fixture company (`E2E_COMPANIES` in igdb-e2e.ts): no logo or art,
  // the developer of every fixture game, so the hero, its counters and a
  // shelf of ten covers with the way to the rest.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pt-BR/company/uloggd-e2e");

  const hero = page.locator("[data-company-hero]");
  const title = hero.getByRole("heading", { level: 1, name: "uloggd E2E" });
  await expect(title).toBeVisible();
  // The workspaces' top: the name 20px under the header, not under a
  // 300px banner as it was (y = 554 at 1440px).
  const box = await title.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeLessThan(200);
  // Each count is the search for those games.
  await expect(
    hero.locator("[data-company-stats]").getByRole("link", { name: "61" }),
  ).toHaveAttribute("href", "/pt-BR/search?publishers=900100&role=developer");
  // Ten main games on the shelf; its way to the rest counts all 61.
  const shelf = page.locator('[data-company-shelf="company-developed"]');
  await expect(shelf.locator(".quick-game-card")).toHaveCount(10);
  await expect(
    shelf.getByRole("link", { name: "Ver todos (61)", exact: true }),
  ).toHaveAttribute("href", "/pt-BR/search?publishers=900100&role=developer");
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a company page's catalogue stays inside a phone's column, its shelf sliding", async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("mobile"));
  // The catalogue's grid had one `auto` column, as wide as the shelf's
  // strip of ten covers (`companyMainClass`): at 390px it was laid out
  // 1130px wide, "Ver todos (61)", two of the figures and most of the chart
  // out of reach, and the strip too wide to slide. The page clips it, so
  // no sideways scroll gave it away: each part is measured against the
  // window instead.
  for (const width of [320, 390, 470]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/pt-BR/company/uloggd-e2e");
    const shelf = page.locator('[data-company-shelf="company-developed"]');
    await expect(
      shelf.getByRole("link", { name: "Ver todos (61)", exact: true }),
    ).toBeVisible();
    // The sections that stream in after the shelves, each briefly in the
    // document twice while React moves the streamed copy into place: the
    // one shown, then only it.
    await expect(page.locator("[data-company-chart]:visible")).toBeVisible();
    await expect(page.locator("[data-company-chart]")).toHaveCount(1);
    await expect(page.locator("[data-company-upcoming] li")).toHaveCount(1);
    const measured = await page.evaluate(() => {
      const edges = (selector: string) =>
        [...document.querySelectorAll<HTMLElement>(selector)].map((element) => {
          const box = element.getBoundingClientRect();
          return { left: box.left, right: box.right };
        });
      const shelf = '[data-company-shelf="company-developed"]';
      const strip = document.querySelector<HTMLElement>(
        `${shelf} > header + div`,
      );
      return {
        viewport: document.documentElement.clientWidth,
        parts: {
          seeAll: edges(`${shelf} > header a`),
          strip: edges(`${shelf} > header + div`),
          figures: edges("[data-company-rhythm] dl > div"),
          chart: edges("[data-company-chart]"),
          bars: edges("[data-company-bars]"),
          upcoming: edges("[data-company-upcoming] li"),
          rail: edges("[data-company-page] aside > *"),
        },
        strip: strip && {
          scrollWidth: strip.scrollWidth,
          clientWidth: strip.clientWidth,
        },
      };
    });
    const { rail, ...counted } = Object.fromEntries(
      Object.entries(measured.parts).map(([name, boxes]) => [
        name,
        boxes.length,
      ]),
    );
    expect(counted, `at ${width}px`).toEqual({
      seeAll: 1,
      strip: 1,
      figures: 4,
      chart: 1,
      bars: 1,
      upcoming: 1,
    });
    expect(rail, `the rail at ${width}px`).toBeGreaterThan(0);
    for (const [name, boxes] of Object.entries(measured.parts)) {
      for (const box of boxes) {
        expect(box.left, `${name} at ${width}px`).toBeGreaterThanOrEqual(-1);
        expect(box.right, `${name} at ${width}px`).toBeLessThanOrEqual(
          measured.viewport + 1,
        );
      }
    }
    // The strip is the window's width and slides: its covers run past it.
    expect(measured.strip, `at ${width}px`).not.toBeNull();
    expect(
      measured.strip!.scrollWidth,
      `the shelf's strip at ${width}px`,
    ).toBeGreaterThan(measured.strip!.clientWidth);
  }
});

test("an announced game alone keeps a card's width on a wide screen", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.startsWith("mobile"));
  // The fixture company has one announced game (game 60). Stretched across
  // the row it was a 735px frame at 1440px, its cover and words in the left
  // 170px; alone, it is no wider than a card of the rail (21rem).
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/pt-BR/company/uloggd-e2e");
  const card = page.locator("[data-company-upcoming] li");
  await expect(card).toHaveCount(1);
  const box = await card.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(240);
  expect(box!.width).toBeLessThanOrEqual(337);
});

test("an announced game's year opens its year, the rest of the card the game", async ({
  page,
}) => {
  // The card's name link is stretched over the whole card (an `after:` box,
  // inset 0); the date's year is a link of its own lying above it, raised by
  // `.game-meta-link` (2026-10-23). Should that stop holding, the overlay
  // takes the year's click and Playwright reports it intercepted.
  await page.goto("/pt-BR/company/uloggd-e2e");
  // The cookie banner, once hydrated, covers the foot of a phone's screen.
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
  const card = page.locator("[data-company-upcoming] li");
  await expect(card).toHaveCount(1);
  const year = card.getByRole("link", { name: /^Jogos lançados em \d{4}$/ });
  await expect(year).toHaveCount(1);
  await year.click();
  await expect(page).toHaveURL(/\/pt-BR\/search\?yearFrom=\d{4}&yearTo=\d{4}$/);

  // Anywhere else, the cover included, the card opens the game.
  await page.goto("/pt-BR/company/uloggd-e2e");
  const cover = card.locator("img");
  await cover.scrollIntoViewIfNeeded();
  await expect(cover).toBeVisible();
  const box = await cover.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await expect(page).toHaveURL(/\/pt-BR\/game\/e2e-game-60(?:[?#]|$)/);
});

test("a company with nothing to shelve leads to its games in the search", async ({
  page,
}) => {
  // Credited with two games no shelf can show (`E2E_COMPANIES`): the
  // column holds the empty state, whose one action is the search.
  await page.goto("/pt-BR/company/e2e-archive");
  await expect(
    page.getByRole("heading", { level: 1, name: "E2E Archive" }),
  ).toBeVisible();
  await expect(page.locator("[data-company-shelf]")).toHaveCount(0);
  await expect(page.getByText("Nenhum jogo para mostrar aqui")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ver no catálogo", exact: true }),
  ).toHaveAttribute("href", "/pt-BR/search?publishers=900102");
});

test("contains intrinsic review-editor width inside the mobile sheet", async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("mobile"));
  await page.goto("/pt-BR");
  // The studio's own popup and header classes (the dialog skin's phone
  // sheet), so the sheet measured is the one the editor opens in, and the
  // long editor's own frame, tabs, bar and text: its bar's buttons do not
  // shrink, so the row must scroll inside the sheet rather than widen it.
  await page.evaluate(
    ({ popup, header, frame, editor }) => {
      const fixture = document.createElement("div");
      fixture.className = popup;
      fixture.setAttribute("data-testid", "review-sheet-fixture");
      fixture.innerHTML = `
      <header class="${header}"><div><span>Editar avaliação</span><h2>The Legend of Zelda: Ocarina of Time</h2></div><button>×</button></header>
      <form class="social-editor-form">
        <nav class="review-section-tabs">
          <button><svg></svg><span>Avaliação</span></button>
          <button><svg></svg><span>Aspectos</span><small>5</small></button>
          <button><svg></svg><span>Detalhes</span></button>
        </nav>
        <div class="review-editor-section">
          <div class="review-title-field grid min-w-0 gap-1.75"><span class="flex items-center justify-between gap-2"><label for="fixture-title">Título</label><small>15/80</small></span><div data-compact-field class="relative min-w-0"><div class="${frame}"><input id="fixture-title" value="Primeira Zerada" /></div><button type="button" class="absolute inset-y-0 right-1 my-auto">e</button></div></div>
          <div class="review-writing-field">
            <header><b>Sua avaliação</b><small>Markdown básico · menções e spoilers</small></header>
            <div class="${editor.frame}" data-full-editor data-dialect="review">
              <div class="${editor.tabs}"><div><button>Escrever</button><button>Visualizar</button></div><button>↗</button></div>
              <div class="${editor.toolbar}" role="toolbar"><div class="${editor.row}">${Array.from({ length: 5 }, () => `<div class="flex gap-0.5"><button class="${editor.button}">B</button><button class="${editor.button}">I</button><button class="${editor.button}">@</button></div>`).join("")}</div></div>
              <div class="flex flex-1 overflow-hidden"><div class="grid min-w-0" style="width: 100%"><div class="${editor.text}" role="textbox"><div data-line>jogão</div></div></div></div>
              <div class="${editor.foot}"><div class="min-w-0 flex-1"></div><span>5/5.000</span></div>
            </div>
          </div>
        </div>
        <footer class="review-action-bar"><span class="review-action-status"></span><button>Cancelar</button><button type="submit">Salvar alterações</button></footer>
      </form>`;
      document.body.append(fixture);
    },
    {
      popup: reviewStudioDialogClass,
      header: `${dialogHeaderBarClass} ${reviewStudioHeaderClass}`,
      // The title is an `EmojiInput`: the compact field's frame.
      frame: compactFrameClass,
      editor: {
        frame: fullFrameClass,
        tabs: fullTabsRowClass,
        toolbar: fullToolbarClass,
        row: fullToolbarRowClass,
        button: toolbarButtonClass,
        text: fullSourceEditableClass,
        foot: fullFootClass,
      },
    },
  );

  const geometry = await page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    const selectors = [
      "[data-testid='review-sheet-fixture']",
      "[data-testid='review-sheet-fixture'] .social-editor-form",
      "[data-testid='review-sheet-fixture'] .review-editor-section",
      "[data-testid='review-sheet-fixture'] .review-title-field",
      "[data-testid='review-sheet-fixture'] .review-writing-field",
      "[data-testid='review-sheet-fixture'] [data-full-editor]",
    ];
    return {
      viewportWidth,
      documentWidth: document.documentElement.scrollWidth,
      boxes: selectors.map((selector) => {
        const element = document.querySelector(selector) as HTMLElement;
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, width: box.width };
      }),
    };
  });

  expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewportWidth);
  for (const box of geometry.boxes) {
    expect(box.left).toBeGreaterThanOrEqual(-1);
    expect(box.right).toBeLessThanOrEqual(geometry.viewportWidth + 1);
    expect(box.width).toBeLessThanOrEqual(geometry.viewportWidth + 1);
  }
});

test("stacks list identity and metadata on mobile", async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("mobile"));
  await page.goto("/pt-BR");
  const geometry = await page.evaluate(() => {
    const fixture = document.createElement("header");
    fixture.className = "list-detail-header";
    fixture.style.position = "fixed";
    fixture.style.inset = "0 auto auto 0";
    fixture.style.width = "100%";
    fixture.innerHTML = `
      <h1>Jogos Favoritos</h1>
      <a class="list-detail-author"><span>F</span><small>por Filipe Garcia</small></a>
      <div class="list-detail-meta"><span class="list-preview-mode">Coleção</span><small>22 jogos</small></div>`;
    document.body.append(fixture);
    const author = fixture.querySelector(".list-detail-author") as HTMLElement;
    const metadata = fixture.querySelector(".list-detail-meta") as HTMLElement;
    const authorBox = author.getBoundingClientRect();
    const metadataBox = metadata.getBoundingClientRect();
    fixture.remove();
    return {
      authorBottom: authorBox.bottom,
      metadataTop: metadataBox.top,
      metadataLeft: metadataBox.left,
      authorLeft: authorBox.left,
    };
  });

  expect(geometry.metadataTop).toBeGreaterThanOrEqual(geometry.authorBottom);
  expect(geometry.metadataLeft).toBe(geometry.authorLeft);
});

test("keeps profile identity, metadata, and actions in their responsive contract", async ({
  page,
}, testInfo) => {
  await page.goto("/pt-BR/u/UesleiDev");
  // The skeleton wears .profile-page too, so while the real page is streaming
  // in there are briefly two of them and a bare locator fails on strictness
  // rather than on anything being wrong.
  const profile = page.locator(".profile-page:not(.social-skeleton)");
  await expect(profile).toBeVisible();
  await expect(page.locator(".profile-meta-row")).toBeVisible();
  await expect(page.locator(".profile-action-cluster")).toBeVisible();

  const layout = await page.evaluate(() => {
    const identity = document.querySelector(".profile-identity") as HTMLElement;
    const actions = document.querySelector(
      ".profile-action-cluster",
    ) as HTMLElement;
    const moreActions = document.querySelector(
      ".profile-action-cluster .profile-more-trigger",
    ) as HTMLElement;
    // The control the "..." button has to line up with. Built rather than
    // found: this page is visited signed out, where the follow button returns
    // null and the edit link belongs to somebody else, so the row genuinely
    // has no second control to measure. The rule still holds and the rule is
    // what is being tested, so the neighbour is stood up from its own CSS the
    // same way the cover below is.
    const neighbourFixture = document.createElement("div");
    neighbourFixture.className = "profile-page";
    neighbourFixture.style.cssText =
      "position:fixed;inset:0 auto auto 0;width:100%;visibility:hidden";
    neighbourFixture.innerHTML =
      '<div class="profile-action-cluster"><div class="profile-follow-control"><button type="button">Seguir</button></div></div>';
    document.body.append(neighbourFixture);
    const neighbourAction = neighbourFixture.querySelector(
      ".profile-follow-control button",
    ) as HTMLElement | null;
    let recentCover = document.querySelector(
      ".profile-shelf .quick-game-card",
    ) as HTMLElement | null;
    let coverFixture: HTMLElement | null = null;
    if (!recentCover) {
      coverFixture = document.createElement("div");
      coverFixture.className = "profile-page";
      coverFixture.style.cssText =
        "position:fixed;inset:0 auto auto 0;width:100%;visibility:hidden";
      coverFixture.innerHTML =
        '<section class="profile-shelf"><div class="cover-shelf"><article class="quick-game-card"></article></div></section>';
      document.body.append(coverFixture);
      recentCover = coverFixture.querySelector(".quick-game-card");
    }
    const identityBox = identity.getBoundingClientRect();
    const actionsBox = actions.getBoundingClientRect();
    const result = {
      identityLeft: identityBox.left,
      identityRight: identityBox.right,
      actionsLeft: actionsBox.left,
      actionsRight: actionsBox.right,
      actionPosition: getComputedStyle(actions).position,
      actionHeight: moreActions.getBoundingClientRect().height,
      neighbourActionHeight:
        neighbourAction?.getBoundingClientRect().height ?? null,
      recentCoverWidth: recentCover?.getBoundingClientRect().width ?? null,
      usesMeteredImageOptimizer: Array.from(document.images).some((image) =>
        image.currentSrc.includes("/_next/image"),
      ),
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    };
    coverFixture?.remove();
    neighbourFixture.remove();
    return result;
  });

  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
  if (testInfo.project.name.startsWith("mobile")) {
    expect(layout.actionsLeft).toBeGreaterThanOrEqual(0);
    expect(layout.actionsRight).toBeLessThanOrEqual(layout.viewportWidth + 1);
  } else {
    expect(layout.actionsLeft).toBeGreaterThanOrEqual(layout.identityLeft);
    expect(layout.actionsRight).toBeLessThanOrEqual(layout.identityRight + 1);
  }
  expect(layout.actionPosition).toBe(
    testInfo.project.name.startsWith("mobile") ? "static" : "absolute",
  );
  // Pinned to the control beside it rather than to a number. This used to
  // assert 38 and went on failing for fourteen commits after the button was
  // raised to line up with its row, which is a test describing an old
  // decision rather than the rule behind it: the row has to read as one row.
  expect(layout.neighbourActionHeight).not.toBeNull();
  expect(layout.actionHeight).toBe(layout.neighbourActionHeight);
  // And a floor, so "they match" cannot be satisfied by both collapsing.
  expect(layout.actionHeight).toBeGreaterThanOrEqual(38);
  expect(layout.usesMeteredImageOptimizer).toBe(false);
  expect(layout.recentCoverWidth).not.toBeNull();
  expect(layout.recentCoverWidth!).toBeLessThanOrEqual(
    testInfo.project.name.startsWith("mobile") ? 104 : 144,
  );
});

test("keeps connection search available across follower tabs", async ({
  page,
}) => {
  await page.goto("/pt-BR/u/UesleiDev/connections?tab=followers");
  const search = page.getByRole("searchbox", { name: "Buscar conexões" });
  await expect(search).toBeVisible();
  await search.fill("Ueslei");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(page).toHaveURL(/tab=followers/);
  await expect(page).toHaveURL(/q=Ueslei/);
});
