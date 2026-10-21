import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  giveScreenshot,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * Liking and replying from a card (decided 2026-10-20: "botões pra dar like
 * e comentar em qualquer lugar, igual é os de review"). A list, an edition
 * of awards and a shot are liked where they are listed, without opening
 * them: the count moves at once, the database keeps it (a reload shows it
 * again), a second press takes it back, and the comment button lands on the
 * item's conversation. Signed out, the like is the way in to sign in.
 */
test.describe("liking and replying from a card", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(150_000);
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  const dismissConsent = (page: Page) =>
    page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});

  /** Presses a like and waits for the database's answer to it. */
  async function press(page: Page, like: Locator) {
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes("/api/v1/likes") &&
          response.request().method() === "POST" &&
          response.ok(),
      ),
      like.click(),
    ]);
  }

  /**
   * Likes, reloads, unlikes and reloads, on the card `find` names on the
   * page at `path`, whose like is called `name`.
   */
  async function likeAndUnlike(
    page: Page,
    path: string,
    find: (page: Page) => Locator,
    name: string,
  ) {
    await page.goto(path);
    await dismissConsent(page);
    const card = () => find(page);
    const like = () => card().getByRole("button", { name, exact: true });
    await expect(like()).toBeVisible({ timeout: 30_000 });
    await expect(like()).toHaveAttribute("aria-pressed", "false");
    await expect(like()).toContainText("0");

    await press(page, like());
    await expect(like()).toHaveAttribute("aria-pressed", "true");
    await expect(like()).toContainText("1");
    await expect(like().locator("svg")).toHaveAttribute("fill", "currentColor");
    // The page itself is still where the reader was: nothing opened.
    await expect(page).toHaveURL(new RegExp(`${path}$`));

    await page.reload();
    await expect(like()).toHaveAttribute("aria-pressed", "true", {
      timeout: 30_000,
    });
    await expect(like()).toContainText("1");

    await press(page, like());
    await expect(like()).toHaveAttribute("aria-pressed", "false");
    await expect(like()).toContainText("0");
    await page.reload();
    await expect(like()).toHaveAttribute("aria-pressed", "false", {
      timeout: 30_000,
    });
    await expect(like()).toContainText("0");
  }

  test("a list, an edition and a shot are liked from their cards, and the like holds", async ({
    browser,
    context,
  }) => {
    const owner = await createAccount("reactowner");
    accounts.push(owner);
    const reader = await createAccount("reactfan");
    accounts.push(reader);

    // The owner's things, made as the owner.
    const theirs = await browser.newContext();
    try {
      await signIn(theirs, owner);
      const list = await theirs.request.post("/api/v1/lists", {
        data: { name: "Congresso Games", visibility: "PUBLIC" },
      });
      expect(list.status(), await list.text()).toBe(201);
      const award = await theirs.request.post("/api/v1/awards", {
        data: {
          name: "Liked from the shelf",
          year: 2026,
          mode: "PERSONAL",
          rules: "",
          source: "CATALOG",
          visibility: "PUBLIC",
          status: "PUBLISHED",
          categories: [
            {
              id: randomUUID(),
              name: "Best game",
              description: "",
              max_nominees: 2,
              nominees: [900001],
              winner: 900001,
            },
          ],
        },
      });
      expect(award.ok(), await award.text()).toBe(true);
    } finally {
      await theirs.close();
    }
    await giveScreenshot(owner, {
      game: 1,
      description: "liked from the grid",
    });

    await signIn(context, reader);
    const page = await context.newPage();
    await likeAndUnlike(
      page,
      `/pt-BR/lists/${owner.username}`,
      (current) =>
        current
          .locator(".list-preview:visible")
          .filter({ hasText: "Congresso Games" }),
      "Curtir a lista Congresso Games",
    );
    await likeAndUnlike(
      page,
      `/pt-BR/awards/${owner.username}`,
      (current) =>
        current
          .locator(".award-preview:visible")
          .filter({ hasText: "Liked from the shelf" }),
      "Curtir a premiação Liked from the shelf",
    );
    await likeAndUnlike(
      page,
      `/pt-BR/gallery/${owner.username}`,
      (current) => current.locator(".screenshot-gallery-slot").first(),
      "Curtir o shot de E2E Game 01",
    );
  });

  test("a card's comment button lands on the conversation", async ({
    browser,
    page,
  }) => {
    const owner = await createAccount("reactthread");
    accounts.push(owner);
    const theirs = await browser.newContext();
    let publicId = "";
    try {
      await signIn(theirs, owner);
      const made = await theirs.request.post("/api/v1/lists", {
        data: { name: "Uma lista para conversar", visibility: "PUBLIC" },
      });
      expect(made.status(), await made.text()).toBe(201);
      publicId = (await made.json()).data.public_id;
    } finally {
      await theirs.close();
    }

    // Signed out: the conversation is everybody's to read.
    await page.goto(`/pt-BR/lists/${owner.username}`);
    await dismissConsent(page);
    const card = page
      .locator(".list-preview:visible")
      .filter({ hasText: "Uma lista para conversar" });
    const comment = card.getByRole("link", {
      name: "0 comentários na lista Uma lista para conversar",
    });
    await expect(comment).toHaveAttribute(
      "href",
      `/pt-BR/lists/${publicId}#content-comments-title`,
    );
    // Beside the card's link, not inside it.
    await expect(comment.locator("xpath=ancestor::a")).toHaveCount(0);
    // The like, signed out, is the way in to sign in, back to this page.
    const like = card.getByRole("link", {
      name: "Entre para curtir a lista Uma lista para conversar",
    });
    await expect(like).toHaveAttribute(
      "href",
      `/pt-BR/login?next=${encodeURIComponent(`/pt-BR/lists/${owner.username}`)}`,
    );

    await comment.click();
    await expect(page).toHaveURL(
      new RegExp(`/pt-BR/lists/${publicId}#content-comments-title$`),
      { timeout: 30_000 },
    );
    const heading = page.locator("#content-comments-title");
    await expect(heading).toBeVisible({ timeout: 30_000 });
    await expect(heading).toBeInViewport();
  });

  test("a like given on a page is still given when the reader comes back to it", async ({
    browser,
    context,
  }) => {
    // Back and forward bring a page back from the payload it was first
    // drawn with; the heart must not come back unpressed, or the next press
    // would take the like away.
    const owner = await createAccount("reactback");
    accounts.push(owner);
    const reader = await createAccount("reactbackfan");
    accounts.push(reader);
    const theirs = await browser.newContext();
    let publicId = "";
    try {
      await signIn(theirs, owner);
      const made = await theirs.request.post("/api/v1/lists", {
        data: { name: "Ida e volta", visibility: "PUBLIC" },
      });
      expect(made.status(), await made.text()).toBe(201);
      publicId = (await made.json()).data.public_id;
    } finally {
      await theirs.close();
    }
    await signIn(context, reader);
    const page = await context.newPage();
    const path = `/pt-BR/lists/${publicId}`;
    await page.goto(path);
    await dismissConsent(page);
    const like = page
      .locator(".list-detail-social")
      .getByRole("button", { name: "Curtir", exact: true });
    await expect(like).toHaveAttribute("aria-pressed", "false", {
      timeout: 30_000,
    });
    await press(page, like);
    await expect(like).toHaveAttribute("aria-pressed", "true");

    // Away through the site's own link, then back.
    await page.locator(".list-detail-author a").first().click();
    await expect(page).toHaveURL(new RegExp(`/pt-BR/u/${owner.username}$`), {
      timeout: 30_000,
    });
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(like).toHaveAttribute("aria-pressed", "true", {
      timeout: 30_000,
    });
    await expect(like).toContainText("1");
  });

  test("the keyboard reaches a card's like after its link, and presses it", async ({
    browser,
    context,
  }) => {
    const owner = await createAccount("reactkeys");
    accounts.push(owner);
    const reader = await createAccount("reactkeyfan");
    accounts.push(reader);
    const theirs = await browser.newContext();
    try {
      await signIn(theirs, owner);
      const made = await theirs.request.post("/api/v1/lists", {
        data: { name: "Pelo teclado", visibility: "PUBLIC" },
      });
      expect(made.status(), await made.text()).toBe(201);
    } finally {
      await theirs.close();
    }
    await signIn(context, reader);
    const page = await context.newPage();
    await page.goto(`/pt-BR/lists/${owner.username}`);
    await dismissConsent(page);
    const card = page
      .locator(".list-preview:visible")
      .filter({ hasText: "Pelo teclado" });
    const like = card.getByRole("button", {
      name: "Curtir a lista Pelo teclado",
    });
    await expect(like).toBeVisible({ timeout: 30_000 });
    // From the card's link, past its author where the card names one.
    await card.locator(".list-preview-link").focus();
    await page.keyboard.press("Tab");
    if (await card.locator(".list-preview-owner").count())
      await page.keyboard.press("Tab");
    await expect(like).toBeFocused();
    await Promise.all([
      page.waitForResponse(
        (response) => response.url().includes("/api/v1/likes") && response.ok(),
      ),
      page.keyboard.press("Enter"),
    ]);
    await expect(like).toHaveAttribute("aria-pressed", "true");
    // Still the keyboard's: the press never disabled it.
    await expect(like).toBeFocused();
  });
});
