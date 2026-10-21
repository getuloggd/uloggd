import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { serveClipMedia } from "./fixtures/clip-media";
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
 * The three surfaces that answer "what now" and "who else".
 *
 * They are shelves and a scope rather than components, which is why they need
 * a browser: each one is a query, a permission rule and a piece of markup that
 * only meet on a rendered page. A unit test proves the ranking is a ranking; it
 * cannot notice that the shelf renders for nobody because the promise was
 * never awaited, or that the tab exists and returns an empty list.
 */

test.describe("reading the community", () => {
  // Signed out on purpose. Reviews are public, so this is the part of the
  // feature that has to work for a visitor who has not joined yet, and it is
  // the part that runs on every CI run rather than only where a service key
  // is configured.
  test("the reviews scope lists writing from the whole site", async ({
    page,
  }) => {
    await page.goto("/pt-BR/search?scope=reviews");
    await page.locator("main").first().waitFor({ state: "visible" });

    await expect(
      page.getByRole("heading", { name: "Leia o que a comunidade escreveu" }),
    ).toBeVisible();
    // The tab has to be the current one, not merely present: a scope that
    // renders its results under the games tab is a scope nobody can navigate
    // back to.
    await expect(
      page
        .getByRole("navigation", { name: "Tipo de busca" })
        .getByRole("link", { name: "Avaliações" }),
    ).toHaveAttribute("aria-current", "page");

    const entries = page.locator('[data-kind="review"]');
    await expect(entries.first()).toBeVisible({ timeout: 20_000 });
    // More than one, because a page that happens to render a single entry is
    // what a broken limit also looks like.
    expect(await entries.count()).toBeGreaterThan(1);
  });

  test("a post in the feed says whether it has replies", async ({ page }) => {
    await page.goto("/pt-BR/search?scope=reviews");
    await page.locator("main").first().waitFor({ state: "visible" });
    // Liking was one click and commenting was noticing a link, leaving the
    // page and finding a box; the site has forty-three likes and six
    // comments. This is the affordance that was missing entirely.
    const conversation = page
      .locator('[data-kind="review"] [data-reaction="comment"]')
      .first();
    await expect(conversation).toBeVisible();
    // Straight to the thread rather than the top of the page, so the reader
    // lands where the box is.
    await expect(conversation).toHaveAttribute(
      "href",
      /\/review\/.+#content-comments-title/,
    );
    // And the like is still beside it: these two are the pair of things you
    // can do with a post, and asserting only the new one would pass on a
    // footer that had lost the other. Signed out, the like is the way in to
    // sign in, named for the review.
    await expect(
      page
        .locator('[data-kind="review"]')
        .first()
        .locator('[data-reaction="like"]'),
    ).toHaveAttribute("aria-label", /^Entre para curtir a avaliação de /);
  });

  test("lists say whether anybody replied, the same way posts do", async ({
    page,
  }) => {
    await page.goto("/pt-BR/search?scope=lists");
    await page.locator("main").first().waitFor({ state: "visible" });
    // Whatever the scope is showing sits in the search results grid. That grid
    // used to be named after whichever page each scope borrowed its layout
    // from, which is exactly what made the scopes look like different screens.
    // The results arrive after the frame now, so the grid briefly holds
    // placeholders; the card is the first thing in it that is not one.
    const card = page
      .locator(".entity-search-grid > :not(.entity-result-loading)")
      .first();
    await expect(card).toBeVisible({ timeout: 20_000 });
    // The like and the comment side by side, the site's buttons. Asserting
    // only the new one would pass on a card that had lost its likes, and the
    // point of this change is that the pair reads as a pair wherever a post
    // appears.
    const counts = card.locator("[data-reaction]");
    expect(await counts.count()).toBe(2);
    await expect(card.locator('[data-reaction="comment"]')).toHaveAttribute(
      "href",
      /\/pt-BR\/lists\/.+#content-comments-title$/,
    );
    const author = card.locator("a.list-preview-owner");
    await expect(author).toHaveAttribute("href", /\/pt-BR\/u\/.+/);
    await expect(author.locator("a")).toHaveCount(0);
    await expect(author.locator("xpath=ancestor::a")).toHaveCount(0);
    for (const [theme, accent] of [
      ["light", "rgb(72, 85, 214)"],
      ["dark", "rgb(121, 131, 245)"],
    ]) {
      await page.evaluate(
        (value) => document.documentElement.setAttribute("data-theme", value),
        theme,
      );
      await author.hover();
      await expect(author.locator("b")).toHaveCSS("color", accent);
      await expect(author.locator("small")).toHaveCSS("color", accent);
    }
    const destination = await author.getAttribute("href");
    await author.click();
    await expect(page).toHaveURL(new RegExp(`${destination}$`));
    await expect(page.locator("main h1").first()).toBeVisible();
  });

  test("the home page offers a way to all of them", async ({ page }) => {
    await page.goto("/pt-BR");
    await page.locator("main").first().waitFor({ state: "visible" });
    // The whole point of the link: four reviews are shown and the rest were
    // unreachable without knowing the scope existed.
    await expect(
      page.locator('a[href*="scope=reviews"]').first(),
    ).toBeVisible();
  });

  test("the home shows popular lists and the community gallery", async ({
    page,
  }) => {
    await page.goto("/pt-BR");
    await expect(
      page.getByRole("heading", { name: "Listas populares" }),
    ).toBeVisible();
    await expect(
      page.locator('.home-highlight-links a[href*="scope=tierlists"]'),
    ).toBeVisible();
    await expect(
      page.locator(".home-highlight-list-grid .list-preview").first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".home-highlight-shot").first()).toBeVisible({
      timeout: 20_000,
    });
    // The section is the community's gallery, shots and clips together; a
    // clip leads to its own page.
    await expect(
      page.getByRole("heading", { name: "Galeria da comunidade" }),
    ).toBeVisible();
    await expect(
      page.locator(".home-highlight-shot-image").first(),
    ).toHaveAttribute("href", /\/pt-BR\/(shot|clip)\/.+/);
    await expect(
      page.locator(".home-highlight-shot-game").first(),
    ).toHaveAttribute("href", /\/pt-BR\/game\/.+/);
    const author = page.locator("a.home-highlight-shot-author").first();
    await expect(author).toHaveAttribute("href", /\/pt-BR\/u\/.+/);
    for (const [theme, accent] of [
      ["light", "rgb(72, 85, 214)"],
      ["dark", "rgb(121, 131, 245)"],
    ]) {
      await page.evaluate(
        (value) => document.documentElement.setAttribute("data-theme", value),
        theme,
      );
      await author.hover();
      await expect
        .poll(() =>
          author.locator("b").evaluate((node) => getComputedStyle(node).color),
        )
        .toBe(accent);
    }
    // The like and the comment, the site's buttons at a card's size: signed
    // out, the like is the way in to sign in, back to the home; the comment
    // leads to the item's conversation.
    const counts = page.locator(".home-highlight-shot-meta").first();
    await expect(
      counts.getByRole("link", {
        name: /^Entre para curtir o (shot|clip) de /,
      }),
    ).toHaveAttribute("href", "/pt-BR/login?next=%2Fpt-BR");
    await expect(
      counts.getByRole("link", {
        name: /^\d+ comentários? no (shot|clip) de /,
      }),
    ).toHaveAttribute("href", /\/(shot|clip)\/.+#content-comments-title$/);
    await expect(
      page.locator(".home-highlight-shot").first().locator("[data-reaction]"),
    ).toHaveCount(2);
    const destination = await author.getAttribute("href");
    await author.click();
    await expect(page).toHaveURL(new RegExp(`${destination}$`));
    await expect(page.locator("main h1").first()).toBeVisible();
  });

  // Under the popular lists, three reviews the feed's "Avaliações recentes"
  // does not show: the four newest are the feed's, and of the ones before
  // them the written, most liked and replied to come first, one per author.
  // Seeded here: five reviews of one critic, the oldest of them liked by
  // four other accounts, more than any review the test data holds.
  test("the home features reviews past the newest four, each with its like and comment", async ({
    page,
  }) => {
    test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
    test.setTimeout(90_000);
    const critic = await createAccount("featured");
    const fans: TestAccount[] = [];
    try {
      const made: { id: string; public_id: string }[] = [];
      for (const [index, game] of [11, 12, 13, 14, 15].entries())
        made.push(
          (
            await fixtureQuery<{ id: string; public_id: string }>(
              critic,
              `insert into public.reviews(profile_id,igdb_id,game_slug,rating,rating_mode,title,content,visibility,created_at)
               values($1,$2,$3,80,'score_10',$4,$5,'PUBLIC',now()-$6::interval)
               returning id,public_id`,
              [
                critic.id,
                900_000 + game,
                `e2e-game-${game}`,
                `Destaque ${game}`,
                "Uma avaliação com **palavras** para a home, e ||um segredo|| no meio.",
                `${5 - index} seconds`,
              ],
            )
          )[0],
        );
      for (const label of ["one", "two", "three", "four"]) {
        const fan = await createAccount(`featuredfan${label}`);
        fans.push(fan);
        await fixtureQuery(
          fan,
          "insert into public.content_likes(profile_id,content_type,content_id) values($1,'review',$2)",
          [fan.id, made[0].id],
        );
      }
      await page.goto("/pt-BR");
      const featured = page.getByRole("region", {
        name: "Avaliações em destaque",
      });
      const card = featured.locator("article").filter({
        has: page.locator(`a[href="/pt-BR/review/${made[0].public_id}"]`),
      });
      await expect(card).toBeVisible({ timeout: 20_000 });
      // The card is a link to the review, named for it since the name it
      // shows is the game's, with the verdict.
      await expect(
        card.getByRole("link", {
          name: "Avaliação de E2E Game 11 por E2E featured: 8/10",
        }),
      ).toHaveAttribute("href", `/pt-BR/review/${made[0].public_id}`);
      await expect(
        card.getByText("E2E Game 11", { exact: true }),
      ).toBeVisible();
      // Its words without their Markdown, the title first, the spoiler
      // covered until it is asked for.
      await expect(card.locator("p")).toContainText(
        "Destaque 11 Uma avaliação com palavras para a home",
      );
      await expect(card.locator("p")).not.toContainText("**");
      const spoiler = card.getByRole("button", { name: "Revelar spoiler" });
      await expect(spoiler).toHaveCSS("color", "rgba(0, 0, 0, 0)");
      await spoiler.click();
      await expect(card.locator('[data-spoiler="revealed"]')).toHaveText(
        "um segredo",
      );
      await expect(page).toHaveURL(/\/pt-BR$/);
      // The site's like and comment at the card's size: signed out, the like
      // is the way in, back to the home, and says how many; the comment
      // leads to the review's conversation.
      const like = card.locator('[data-reaction="like"]');
      await expect(like).toHaveAccessibleName(
        "Entre para curtir a avaliação de E2E Game 11",
      );
      await expect(like).toHaveAttribute("href", "/pt-BR/login?next=%2Fpt-BR");
      await expect(like).toContainText("4");
      await expect(card.locator('[data-reaction="comment"]')).toHaveAttribute(
        "href",
        `/pt-BR/review/${made[0].public_id}#content-comments-title`,
      );
      await expect(card.locator("[data-reaction]")).toHaveCount(2);
      // The four newest are in the feed further down, not here.
      const recent = page.getByRole("region", { name: "Avaliações recentes" });
      await expect(
        recent.locator(`a[href="/pt-BR/review/${made[4].public_id}"]`).first(),
      ).toBeVisible({ timeout: 20_000 });
      for (const review of made.slice(1))
        await expect(
          featured.locator(`a[href^="/pt-BR/review/${review.public_id}"]`),
        ).toHaveCount(0);
      // A row of three.
      await expect(featured.locator("article")).toHaveCount(3);
    } finally {
      for (const fan of fans) await destroyAccount(fan);
      await destroyAccount(critic);
    }
  });

  // "Últimos registros da comunidade" in two columns, each post at its own
  // height: a session of one line beside a clip was stretched to the clip's
  // height, its buttons at the bottom of an empty card (the owner,
  // 2026-10-21), and the next post started under the clip. The feed's read
  // is answered here (a clip, then two sessions of a line, newest first), so
  // the posts and their order are known whatever the test data holds.
  test("the latest logs stack each post at its own height", async ({
    page,
  }, testInfo) => {
    const author = randomUUID();
    const post = (extra: Record<string, unknown>) => ({
      id: randomUUID(),
      profileId: author,
      profile: {
        username: "e2estack",
        display_name: "E2E Stack",
        avatar_url: null,
        verified: false,
      },
      igdbId: 900001,
      gameSlug: "e2e-game-1",
      game: null,
      spoilers: false,
      sensitive: false,
      visibility: "PUBLIC",
      createdAt: new Date().toISOString(),
      likes: 0,
      likedByViewer: false,
      comments: 0,
      ...extra,
    });
    const session = (publicId: string) =>
      post({
        publicId,
        kind: "diary",
        playedOn: "2026-10-20",
        minutes: 45,
        content: null,
        images: [],
      });
    const clipKey = (extension: string) =>
      `https://media.uloggd.com/clips/${author}/${randomUUID()}.${extension}`;
    await serveClipMedia(page);
    await page.route(
      (url) =>
        url.pathname === "/api/v1/activity" &&
        url.searchParams.get("limit") === "18",
      (route) =>
        route.fulfill({
          json: {
            data: [
              post({
                publicId: "StackClip1",
                kind: "screenshot",
                mediaKind: "clip",
                imageUrl: clipKey("avif"),
                thumbnailUrl: clipKey("webp"),
                thumbnailWidth: 320,
                thumbnailHeight: 180,
                imageWidth: 1920,
                imageHeight: 1080,
                videoUrl: clipKey("webm"),
                durationMs: 42_000,
              }),
              session("StackSess1"),
              session("StackSess2"),
            ],
          },
        }),
    );
    await page.goto("/pt-BR");
    const latest = page.getByRole("region", {
      name: "Últimos registros da comunidade",
    });
    const card = (href: string) =>
      latest
        .locator("article")
        .filter({ has: page.locator(`a[href="${href}"]`) });
    const clip = card("/pt-BR/clip/StackClip1");
    const first = card("/pt-BR/entry/StackSess1");
    const second = card("/pt-BR/entry/StackSess2");
    await expect(clip.locator("img").first()).toBeVisible({ timeout: 20_000 });
    const box = (locator: typeof clip) =>
      locator.evaluate((node) => {
        const { left, top, width, height } = node.getBoundingClientRect();
        return { left, top, width, height, bottom: top + height };
      });

    if (testInfo.project.name.startsWith("mobile")) {
      // One column on a phone, in the feed's order.
      const [a, b, c] = [await box(clip), await box(first), await box(second)];
      expect(b.top).toBeGreaterThan(a.bottom);
      expect(c.top).toBeGreaterThan(b.bottom);
      expect(Math.abs(b.left - a.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(c.left - a.left)).toBeLessThanOrEqual(1);
      return;
    }

    // The clip at the top left, the first session beside it.
    await expect
      .poll(async () => {
        const [a, b] = [await box(clip), await box(first)];
        return Math.abs(a.top - b.top) <= 1 && b.left > a.left + a.width;
      })
      .toBe(true);
    const [a, b, c] = [await box(clip), await box(first), await box(second)];
    // The session is as tall as what it holds, not as the clip beside it:
    // its buttons follow the post at the card's own 16px.
    expect(b.height).toBeLessThan(a.height - 100);
    const slack = await first.evaluate((node) => {
      const footer = node.querySelector(".activity-entry-footer")!;
      const above = [...node.children]
        .filter((child) => child !== footer)
        .map((child) => child.getBoundingClientRect().bottom);
      return footer.getBoundingClientRect().top - Math.max(...above);
    });
    expect(slack).toBeLessThanOrEqual(20);
    // And the next post goes under the shorter column: right under the
    // session, the section's 10px down, rather than under the clip.
    expect(Math.abs(c.left - b.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(c.top - b.bottom - 10)).toBeLessThanOrEqual(1);
  });

  test("the ratings sort is offered and holds", async ({ page }) => {
    await page.goto("/pt-BR/search?scope=reviews&sort=rating");
    await page.locator("main").first().waitFor({ state: "visible" });
    await expect(page.locator('[data-kind="review"]').first()).toBeVisible();
    // This sort is the reason the numbered pager replaced the load button. An
    // order the page refused would fall back to recent without complaining,
    // and the only visible difference is which sort it says is active.
    await expect(page.getByText("Melhor avaliadas").first()).toBeVisible();
    // Page two has to be reachable, because ordering by rating is exactly what
    // a cursor walking `created_at` could not paginate.
    await page.goto("/pt-BR/search?scope=reviews&sort=rating&page=2");
    await page.locator("main").first().waitFor({ state: "visible" });
    await expect(page.locator('[data-kind="review"]').first()).toBeVisible();
  });
});

test.describe("shelves that read your own library", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  // Serial for the same reason the other signed-in file is: these create
  // accounts against the one shared database.
  test.describe.configure({ mode: "serial" });

  const accounts: TestAccount[] = [];

  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("a game taken out of the backlog leaves the queue shelf", async ({
    page,
    context,
  }) => {
    const account = await createAccount("queue");
    accounts.push(account);
    await giveLibrary(account, [
      { game: 3, status: "BACKLOG" },
      { game: 4, status: "BACKLOG" },
    ]);
    // What the backlog button does: it clears the flag, and the old status
    // stays behind. The shelf used to read the status.
    await fixtureQuery(
      account,
      "update public.user_games set backlog=false where profile_id=$1 and igdb_id=$2",
      [account.id, 900_004],
    );
    await signIn(context, account);
    await page.goto("/pt-BR");
    const shelf = page
      .getByRole("heading", { name: "Da sua fila" })
      .locator("xpath=ancestor::section[1]");
    await expect(shelf).toBeVisible({ timeout: 30_000 });
    await expect(
      shelf.getByRole("link", { name: "E2E Game 03", exact: true }).first(),
    ).toBeVisible();
    await expect(shelf.getByText("E2E Game 04", { exact: true })).toHaveCount(
      0,
    );
  });

  test("the home page opens with what was left unfinished", async ({
    page,
    context,
  }) => {
    const account = await createAccount("shelf");
    accounts.push(account);
    await giveLibrary(account, [
      // Thirty-eight days, not thirty-five: five weeks exactly sits on the
      // boundary the rule floors at, and a few hours of clock drift either way
      // would flip the label to four. This lands in the middle of the band.
      { game: 1, status: "PLAYING", daysAgo: 38 },
      { game: 2, status: "PLAYING" },
      { game: 3, status: "BACKLOG", daysAgo: 63 },
      { game: 4, status: "BACKLOG" },
    ]);
    await signIn(context, account);

    await page.goto("/pt-BR");
    await page.locator("main").first().waitFor({ state: "visible" });

    // Both shelves read the viewer's own library from the browser, so they
    // arrive after the frame does and the default five seconds is a bet on how
    // fast that read is rather than a check that it happened. What is being
    // asserted here is that the shelves exist at all.
    await expect(
      page.getByRole("heading", { name: "Continuar jogando" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole("heading", { name: "Da sua fila" }),
    ).toBeVisible({ timeout: 30_000 });
    // Measured once the page has finished arriving. The shelves fetch
    // themselves now and the catalogue streams in behind them, so the widths
    // are only comparable after the last placeholder has gone: read mid-flight,
    // two shelves can be a pixel apart and settle equal a moment later.
    await expect(page.locator("[data-shelf-skeleton]")).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect(
      page.locator(".home-popular-carousel .quick-game-card").first(),
    ).toBeVisible();

    // Polled, because a card grows in from 97% as it mounts and a reading
    // mid-entrance compares an animation, not a layout.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const width = (selector: string) =>
            document.querySelector(selector)?.getBoundingClientRect().width ??
            null;
          const playNext = width(".home-playing-carousel .quick-game-card");
          const catalogue = width(".home-popular-carousel .quick-game-card");
          return playNext !== null &&
            catalogue !== null &&
            Math.abs(playNext - catalogue) < 0.05
            ? "same"
            : `${playNext} vs ${catalogue}`;
        }),
      )
      .toBe("same");
    // Five weeks, in words, under the card. The number is computed rather than
    // stored, so a wrong unit would read as "parado há 35 semanas" and still
    // look like a working feature.
    await expect(page.getByText("parado há 5 semanas")).toBeVisible();
    // And the way to log a session on something you are in the middle of,
    // which until now was only offered on the game's own page.
    const session = page
      .getByRole("link", { name: "Registrar sessão" })
      .first();
    await expect(session).toBeVisible();
    await expect(session).toHaveAttribute(
      "href",
      /\/game\/e2e-game-\d+\?session=1/,
    );
  });

  test("journeys still have a way in after losing their row", async ({
    page,
    context,
  }, testInfo) => {
    const account = await createAccount("nav");
    accounts.push(account);
    await signIn(context, account);

    // The sidebar had a Jornadas row of its own, and it led to the workspace
    // the row above it already opened. It was dropped for the duplication, not
    // for the destination, so what has to hold is the way in rather than the
    // row. That is the same on every viewport, unlike the sidebar itself,
    // which is a drawer on a phone.
    //
    // The way in is the reviews page's own archive. It was three filters when
    // this was written (everything, the reviews, the sessions) and the runs
    // themselves were reachable only through a session that belonged to one.
    // They have a filter of their own now, so the count is four and the fourth
    // is the one this test is about.
    await page.goto("/pt-BR/reviews");
    await page.locator("main").first().waitFor({ state: "visible" });
    const archive = page.getByRole("navigation", { name: "Filtrar arquivo" });
    await expect(archive).toBeVisible({ timeout: 20_000 });
    await expect(archive.getByRole("link")).toHaveCount(4);
    await expect(archive.getByRole("link", { name: "Jornadas" })).toBeVisible();

    if (testInfo.project.name.startsWith("mobile")) return;

    // And on a desktop, the row that leads there is on show. Asserted
    // alongside Galeria so a sidebar that failed to render entirely cannot
    // pass this by having neither.
    await page.goto("/pt-BR");
    await page.locator("main").first().waitFor({ state: "visible" });
    await expect(
      page.getByRole("link", { name: "Galeria" }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Avaliações" }).first(),
    ).toBeVisible();
  });

  test("an empty library gets an answer, not three blank shelves", async ({
    page,
    context,
  }) => {
    const account = await createAccount("bare");
    accounts.push(account);
    await signIn(context, account);

    await page.goto("/pt-BR");
    await page.locator("main").first().waitFor({ state: "visible" });
    // A heading over nothing is worse than no heading. Every shelf that reads
    // a library returns null when it has no entries.
    await expect(
      page.getByRole("heading", { name: "Continuar jogando" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Jogam o que você joga" }),
    ).toHaveCount(0);
    // And in the hole they leave, the reason. Nine real accounts sat on this
    // page with nothing on it and no way to find the import.
    await expect(
      page.getByRole("heading", { name: "Sua biblioteca está vazia" }),
    ).toBeVisible();
    await expect(
      page.locator('a[href*="/onboarding/library"]').first(),
    ).toBeVisible();
  });

  test("the first-run step offers the import and lets you leave", async ({
    page,
    context,
  }) => {
    const account = await createAccount("first");
    accounts.push(account);
    await signIn(context, account);

    await page.goto("/pt-BR/onboarding/library");
    await page.locator("main").first().waitFor({ state: "visible" });
    await expect(
      page.getByRole("heading", { name: "Traga sua biblioteca", level: 1 }),
    ).toBeVisible();
    // The import panel itself, reused rather than rebuilt.
    await expect(
      page.getByRole("heading", { name: "Trazer jogos do Backloggd" }),
    ).toBeVisible();
    // The way out matters as much as the offer: a first-run screen that
    // cannot be left is worse than the empty home it is preventing.
    await page.getByRole("link", { name: "Pular por agora" }).click();
    await expect(page).toHaveURL(/\/pt-BR$/);
  });

  test("a stocked library is sent past the first-run step", async ({
    page,
    context,
  }) => {
    const account = await createAccount("past");
    accounts.push(account);
    await giveLibrary(account, [{ game: 20, status: "COMPLETED" }]);
    await signIn(context, account);

    await page.goto("/pt-BR/onboarding/username");
    // Named, dated and stocked: nothing here is unanswered, so this lands on
    // the home page rather than being offered an import it does not need.
    await expect(page).toHaveURL(/\/pt-BR$/);
  });

  test("someone with the same taste is introduced", async ({
    page,
    context,
  }) => {
    const neighbour = await createAccount("near");
    accounts.push(neighbour);
    const viewer = await createAccount("seeker");
    accounts.push(viewer);
    // Four titles in both libraries, one over the threshold of three, and no
    // follow between them: exactly the row the shelf exists to produce.
    const shared = [11, 12, 13, 14] as const;
    await giveLibrary(neighbour, [
      ...shared.map((game) => ({ game, status: "COMPLETED" as const })),
      { game: 15, status: "COMPLETED" as const },
    ]);
    await giveLibrary(viewer, [
      ...shared.map((game) => ({ game, status: "COMPLETED" as const })),
      { game: 16, status: "COMPLETED" as const },
    ]);
    await signIn(context, viewer);

    await page.goto("/pt-BR");
    await page.locator("main").first().waitFor({ state: "visible" });

    await expect(
      page.getByRole("heading", { name: "Jogam o que você joga" }),
    ).toBeVisible();
    const card = page.locator(".profile-connection-card", {
      hasText: neighbour.username,
    });
    await expect(card).toBeVisible();
    // The reason, spelled out on the card. Without it the shelf is a list of
    // strangers, which is what the site already had.
    await expect(card).toContainText("4 em comum");
    // And a way past the six that fit.
    await expect(page.locator('a[href*="scope=people"]').first()).toBeVisible();
  });
});
