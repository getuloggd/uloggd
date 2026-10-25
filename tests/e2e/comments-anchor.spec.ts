import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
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
 * A link to a conversation lands on it (owner, 2026-10-22: "nem todos que
 * clico que deveria levar aos comentarios vai"). A card's comment button
 * opened the list at the top: following the link, the route's skeleton is
 * drawn first and the router, not finding the thread's heading in it,
 * dropped the hash; loading the address directly, what streams in above the
 * thread pushed it away (`CommentAnchor`).
 *
 * A list, a tier list and a review, each with more above its thread than a
 * window holds, are reached both ways: the address with
 * `#content-comments-title` loaded directly, and a press on the comment
 * button of the item's card. Either way the thread's heading ends up on the
 * screen, clear of the sticky header, and is still there once the page has
 * finished arriving. Signed in, as the owner was.
 */

const ANCHOR = "content-comments-title";

/** The heading as drawn (a streamed page arrives in a hidden copy first). */
const thread = (page: Page) => page.locator(`#${ANCHOR}:visible`);

async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

/** Whether the thread's heading is inside the window and below the site's header. */
function inPlace(page: Page) {
  return thread(page).evaluate((heading) => {
    const box = heading.getBoundingClientRect();
    // The header that stays on top, the desktop's or the phone's, at its
    // full height wherever its scroll-hiding has slid it, so the answer does
    // not depend on the moment it is read.
    const header = Math.max(
      0,
      ...Array.from(document.querySelectorAll<HTMLElement>(".smart-header"))
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => element.offsetHeight),
    );
    return box.top >= header - 1 && box.bottom <= window.innerHeight + 1;
  });
}

/**
 * On the thread, and still on it once `ready` (the part streamed in above
 * it) has arrived and a moment more has passed: held there, not passed
 * through on the way.
 */
async function expectOnThread(page: Page, ready: Locator) {
  await expect(thread(page)).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => inPlace(page), { timeout: 20_000 }).toBe(true);
  await expect(ready).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2_000);
  expect(await inPlace(page)).toBe(true);
}

/**
 * The three ways onto `path`: without the hash (the thread must be out of
 * view, or the rest proves nothing), with it, loaded directly, and through
 * the comment button of `card` on `shelf`.
 */
async function reachesThread(
  page: Page,
  {
    path,
    ready,
    shelf,
    card,
  }: {
    path: string;
    ready: Locator;
    shelf: string;
    card: Locator;
  },
) {
  await page.goto(path);
  await dismissCookies(page);
  await expect(ready).toBeVisible({ timeout: 30_000 });
  await expect(thread(page)).toBeVisible();
  await expect(thread(page)).not.toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  // A document of its own, not a jump inside the one already open.
  await page.goto("about:blank");
  await page.goto(`${path}#${ANCHOR}`);
  await expectOnThread(page, ready);

  await page.goto(shelf);
  await dismissCookies(page);
  const button = card.locator('[data-reaction="comment"]');
  await expect(button).toBeVisible({ timeout: 30_000 });
  await expect(button).toHaveAttribute("href", `${path}#${ANCHOR}`);
  await button.click();
  await expect(page).toHaveURL(new RegExp(`${path}#${ANCHOR}$`), {
    timeout: 30_000,
  });
  await expectOnThread(page, ready);

  // Read on past the heading, leave, and come back: back on the
  // conversation, where the address points. The browser's own restoring
  // put a streamed tier list at 903px, read at 2873px, its thread at 2477.
  const atHeading = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("PageDown");
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(atHeading + 100);
  await page.goto(shelf);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${path}#${ANCHOR}$`));
  await expectOnThread(page, ready);
}

test.describe("a link to a conversation lands on it", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  /** The owner's context, signed in, for `make`; closed after. */
  async function asOwner<T>(
    browser: Browser,
    owner: TestAccount,
    make: (context: BrowserContext) => Promise<T>,
  ) {
    const theirs = await browser.newContext();
    try {
      await signIn(theirs, owner);
      return await make(theirs);
    } finally {
      await theirs.close();
    }
  }

  test("a list, by its address and by its card", async ({
    browser,
    context,
  }) => {
    const owner = await createAccount("anchorlist");
    accounts.push(owner);
    const reader = await createAccount("anchorlistfan");
    accounts.push(reader);
    const name = "Uma coleção comprida";
    const publicId = await asOwner(browser, owner, async (theirs) => {
      const made = await theirs.request.post("/api/v1/lists", {
        data: {
          name,
          description: "Trinta jogos antes da conversa.",
          visibility: "PUBLIC",
        },
      });
      expect(made.status(), await made.text()).toBe(201);
      const list = (await made.json()).data;
      // Thirty games: rows of covers above the thread at every width.
      for (let game = 1; game <= 30; game += 1) {
        const added = await theirs.request.post(
          `/api/v1/lists/${list.id}/items`,
          { data: { igdb_id: 900_000 + game, game_slug: `e2e-game-${game}` } },
        );
        expect(added.status(), await added.text()).toBe(201);
      }
      return list.public_id as string;
    });

    await signIn(context, reader);
    const page = await context.newPage();
    await reachesThread(page, {
      path: `/pt-BR/lists/${publicId}`,
      ready: page.locator(".list-items-grid:visible"),
      shelf: `/pt-BR/lists/${owner.username}`,
      card: page.locator(".list-preview:visible").filter({ hasText: name }),
    });
  });

  test("a tier list, by its address and by its card", async ({
    browser,
    context,
  }) => {
    const owner = await createAccount("anchortier");
    accounts.push(owner);
    const reader = await createAccount("anchortierfan");
    accounts.push(reader);
    const name = "Uma tierlist comprida";
    // A tier list places what its owner has: fifty games, ten to a tier.
    const games = Array.from({ length: 50 }, (_, index) => index + 1);
    await giveLibrary(
      owner,
      games.map((game) => ({ game, status: "COMPLETED" as const })),
    );
    const publicId = await asOwner(browser, owner, async (theirs) => {
      const made = await theirs.request.post("/api/v1/lists", {
        data: { name, kind: "TIERLIST", visibility: "PUBLIC" },
      });
      expect(made.status(), await made.text()).toBe(201);
      const list = (await made.json()).data;
      const initial = (
        await (
          await theirs.request.get(`/api/v1/lists/${list.id}/tiers`)
        ).json()
      ).data;
      const tiers = initial.tiers;
      const saved = await theirs.request.put(`/api/v1/lists/${list.id}/tiers`, {
        data: {
          tiers,
          items: games.map((game, index) => ({
            tier_id: tiers[index % tiers.length].id,
            igdb_id: 900_000 + game,
            game_slug: `e2e-game-${game}`,
            position: Math.floor(index / tiers.length),
          })),
        },
      });
      expect(saved.status(), await saved.text()).toBe(200);
      return list.public_id as string;
    });

    await signIn(context, reader);
    const page = await context.newPage();
    await reachesThread(page, {
      path: `/pt-BR/lists/${publicId}`,
      ready: page.locator("[data-tierlist-board]:not([aria-busy]):visible"),
      shelf: `/pt-BR/lists/${owner.username}`,
      card: page.locator(".list-preview:visible").filter({ hasText: name }),
    });
  });

  test("a review, by its address and by its card", async ({ context }) => {
    const owner = await createAccount("anchorreview");
    accounts.push(owner);
    const reader = await createAccount("anchorreviewfan");
    accounts.push(reader);
    // Thirty paragraphs: more words above the thread than a window holds.
    const content = Array.from(
      { length: 30 },
      (_, index) =>
        `Parágrafo ${index + 1}: uma avaliação longa o bastante para que a conversa fique abaixo da dobra.`,
    ).join("\n\n");
    const [review] = await fixtureQuery<{ public_id: string }>(
      owner,
      `insert into public.reviews(profile_id,igdb_id,game_slug,rating,rating_mode,title,content,visibility)
       values($1,$2,$3,80,'score_10',$4,$5,'PUBLIC')
       returning public_id`,
      [owner.id, 900_021, "e2e-game-21", "Uma avaliação comprida", content],
    );

    await signIn(context, reader);
    const page = await context.newPage();
    await reachesThread(page, {
      path: `/pt-BR/review/${review.public_id}`,
      // The one shown: the streamed copy is briefly in the page as well.
      ready: page.locator(".review-page-content:visible"),
      shelf: `/pt-BR/reviews/${owner.username}`,
      card: page.locator('[data-kind="review"]').first(),
    });
  });
});

/**
 * A link to one comment (`#comment-<public id>`, which older notifications
 * and reports carry) lands on it in the thread: marked, in the window,
 * through a fold that opens by itself; and a comment below the three levels
 * a thread draws in place goes to its own page, the address replaced.
 * Replies four levels down need migration 0140 (six levels on posts).
 */
test.describe("a link to one comment lands on it", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(120_000);
  const accounts: TestAccount[] = [];
  let reviewPath = "";
  let reader: TestAccount;
  const ids: Record<string, string> = {};
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test.beforeAll(async ({ browser }) => {
    const owner = await createAccount("anchorone");
    accounts.push(owner);
    reader = await createAccount("anchoronefan");
    accounts.push(reader);
    const [review] = await fixtureQuery<{ id: string; public_id: string }>(
      owner,
      `insert into public.reviews(profile_id,igdb_id,game_slug,rating,rating_mode,title,content,visibility)
       values($1,$2,$3,80,'score_10',$4,$5,'PUBLIC')
       returning id, public_id`,
      [owner.id, 900_022, "e2e-game-22", "Uma conversa funda", "Curta."],
    );
    reviewPath = `/pt-BR/review/${review.public_id}`;
    const theirs = await browser.newContext();
    try {
      await signIn(theirs, reader);
      const say = async (name: string, parent: string | null) => {
        const said = await theirs.request.post("/api/v1/comments", {
          data: {
            on: "review",
            id: review.id,
            body: `Comentário ${name}`,
            parent_id: parent,
          },
        });
        expect(said.status(), await said.text()).toBe(201);
        const { id, public_id } = (await said.json()).data;
        ids[name] = public_id;
        return id as string;
      };
      // A first comment with four replies (two shown, two folded), and a
      // chain three replies deep under the first of them.
      const root = await say("raiz", null);
      const first = await say("r1", root);
      await say("r2", root);
      await say("r3", root);
      await say("r4", root);
      const second = await say("r1a", first);
      await say("r1a1", second);
    } finally {
      await theirs.close();
    }
  });

  const comment = (page: Page, name: string) =>
    page.locator(`article#comment-${ids[name]}:visible`);

  /**
   * The reader's page, signed in: a visitor is sent to sign in at any
   * address the proxy does not list as public, and the comment page is
   * listed with the page itself.
   */
  async function readerPage(context: BrowserContext) {
    await signIn(context, reader);
    return context.newPage();
  }

  test("one comment is marked and in the window", async ({ context }) => {
    const page = await readerPage(context);
    await page.goto(`${reviewPath}#comment-${ids.raiz}`);
    await dismissCookies(page);
    const article = comment(page, "raiz");
    await expect(article).toHaveAttribute("data-highlight", "true", {
      timeout: 30_000,
    });
    await expect(article).toBeInViewport();
  });

  test("a comment inside folded replies opens its fold", async ({
    context,
  }) => {
    const page = await readerPage(context);
    // Without the link, the fourth reply waits behind "Mostrar mais".
    await page.goto(reviewPath);
    await dismissCookies(page);
    await expect(comment(page, "r1")).toBeVisible({ timeout: 30_000 });
    await expect(comment(page, "r4")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Mostrar mais 2 respostas" }),
    ).toBeVisible();

    await page.goto("about:blank");
    await page.goto(`${reviewPath}#comment-${ids.r4}`);
    const article = comment(page, "r4");
    await expect(article).toHaveAttribute("data-highlight", "true", {
      timeout: 30_000,
    });
    await expect(article).toBeInViewport();
    await expect(
      page.getByRole("button", { name: "Mostrar mais 2 respostas" }),
    ).toHaveCount(0);
  });

  test("a comment below the levels drawn in place opens on its own page", async ({
    context,
  }) => {
    const page = await readerPage(context);
    // The third level ends in the way on, and the fourth is not drawn.
    await page.goto(reviewPath);
    await dismissCookies(page);
    await expect(
      page.getByRole("link", { name: "Continuar conversa · 1 resposta" }),
    ).toHaveAttribute("href", `/pt-BR/comment/${ids.r1a}`, {
      timeout: 30_000,
    });
    await expect(comment(page, "r1a1")).toHaveCount(0);

    await page.goto("about:blank");
    await page.goto(`${reviewPath}#comment-${ids.r1a1}`);
    await expect(page).toHaveURL(new RegExp(`/pt-BR/comment/${ids.r1a1}$`), {
      timeout: 30_000,
    });
  });
});
