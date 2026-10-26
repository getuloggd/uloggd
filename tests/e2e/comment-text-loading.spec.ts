import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  makeStaff,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import { fillRichText } from "./fixtures/rich-text";

/**
 * A comment's words while the renderer's chunk is on its way
 * (docs/architecture/rich-text.md, section 6, "`RichText`, loading").
 *
 * Comments draw `RichText` through a lazy boundary: the server draws each
 * text in full, and in the browser the boundary draws the same element with
 * an empty inner HTML until the chunk comes. That keeps the server's drawing
 * only because React does not hydrate the children of an element whose inner
 * HTML it sets, nor remove them, and writes that HTML again only when the
 * prop is another object (the boundary passes one object for every render),
 * so the renders after hydration (the boundary's own, when it learns the
 * chunk is not there yet; a moderator's answer from the staff context, which
 * reaches every page; a key typed in the composer) leave it alone. Nothing
 * but a browser holds React to that, so this delays the chunk and looks.
 *
 * A wall drawn on the client (a profile opened from a link) has no server
 * drawing to keep: it waits for the chunk with its loading state, and no
 * comment is ever an empty element.
 */

const SAID = "Um **comentário** com ||o final escondido||";

/**
 * The renderer's chunk: the one holding `RichText`'s reading of a code
 * fence's language, a pattern no other module has.
 */
const RENDERER_MARK = String.raw`/^language-([\w#+.-]+)$/`;

/**
 * Holds every request for the renderer's chunk until `release()`. `held()`
 * counts them, so a spec knows it delayed something rather than testing a
 * page that never asked.
 */
async function holdRenderer(page: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = 0;
  await page.route("**/_next/static/chunks/**", async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (body.includes(RENDERER_MARK)) {
      held += 1;
      await released;
    }
    await route.fulfill({ response, body });
  });
  return { release: () => release(), held: () => held };
}

async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

/** The comments' words as drawn (a streamed page arrives in a hidden copy first). */
const bodies = (page: Page) =>
  page
    .locator('article[data-context-kind="comment"] [data-context-text]')
    .filter({ visible: true });

/**
 * From now on, every comment body the page draws is looked at as it is
 * drawn, before it can be painted; `emptyBodies` lists the ones that were
 * empty elements.
 */
async function watchBodies(page: Page) {
  await page.evaluate(() => {
    const empty: string[] = [];
    Object.assign(window, { emptyBodies: empty });
    const look = () => {
      for (const body of document.querySelectorAll<HTMLElement>(
        "[data-context-text]",
      ))
        if (!body.innerHTML.trim()) empty.push(body.dataset.contextText ?? "");
    };
    look();
    new MutationObserver(look).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
}

const emptyBodies = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { emptyBodies: string[] }).emptyBodies,
  );

/** Comments written by `author`, through the API, before the page is read. */
async function writeAs(
  browser: Browser,
  author: TestAccount,
  comments: { wall: string; body: string }[],
) {
  const theirs = await browser.newContext();
  try {
    await signIn(theirs, author);
    for (const { wall, body } of comments) {
      const said = await theirs.request.post("/api/v1/comments", {
        data: { on: "profile", id: wall, body },
      });
      expect(said.status(), await said.text()).toBe(201);
    }
  } finally {
    await theirs.close();
  }
}

test.describe("a comment's words while the renderer comes", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });
  // The production build's service worker serves `/_next/static` from its
  // cache, past `page.route`.
  test.use({ serviceWorkers: "block" });

  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("the server's drawing stays until the renderer takes its place", async ({
    page,
    context,
    browser,
  }) => {
    const owner = await createAccount("lazytext");
    accounts.push(owner);
    await writeAs(browser, owner, [{ wall: owner.username, body: SAID }]);
    // `StaffProvider` asks who is reading once the page is hydrated, and only
    // a moderator's answer is a new context value: a member's leaves every
    // page as it was, so the owner moderates, to keep that render here.
    await makeStaff(owner);
    await signIn(context, owner);

    const renderer = await holdRenderer(page);
    try {
      const staffAnswer = page.waitForResponse(
        (response) => new URL(response.url()).pathname === "/api/v1/me",
      );
      await page.goto(`/pt-BR/u/${owner.username}`);
      await dismissCookies(page);
      const body = bodies(page);
      await expect(body.locator("strong")).toHaveText("comentário");
      await expect.poll(() => renderer.held()).toBeGreaterThan(0);
      await watchBodies(page);
      const reader = await (await staffAnswer).json();
      expect(reader?.owner?.role, "the answer is a moderator's").toBe(
        "MODERATOR",
      );

      // A render of the wall itself: each key typed in the composer sets its
      // state, which the send button follows.
      const composer = page
        .getByRole("textbox", { name: "Inicie uma conversa" })
        .filter({ visible: true });
      await fillRichText(composer, "ainda aqui");
      await expect(
        page
          .locator("form.profile-comment-composer")
          .filter({ visible: true })
          .getByRole("button", { name: "Comentar" }),
      ).toBeEnabled();

      // Still the server's drawing, and only that: the words are there, no
      // Markdown is shown, and the spoiler, drawn without its handlers, does
      // not open.
      await expect(body.locator("strong")).toHaveText("comentário");
      await expect(body).not.toContainText("||");
      const spoiler = body.locator("[data-spoiler]");
      await expect(spoiler).toHaveAttribute("data-spoiler", "hidden");
      await spoiler.click();
      await page.waitForTimeout(500);
      await expect(spoiler).toHaveAttribute("data-spoiler", "hidden");

      // The renderer's text in its place: the same words, and a spoiler a
      // click opens.
      renderer.release();
      await expect(async () => {
        await spoiler.click();
        await expect(spoiler).toHaveAttribute("data-spoiler", "revealed", {
          timeout: 1_000,
        });
      }).toPass({ timeout: 15_000 });
      await expect(body.locator("strong")).toHaveText("comentário");
      expect(
        await emptyBodies(page),
        "the server's drawing was wiped before the renderer came",
      ).toEqual([]);
    } finally {
      renderer.release();
      await page.unrouteAll({ behavior: "ignoreErrors" });
    }
  });

  test("a wall opened from a link waits for the renderer, never an empty comment", async ({
    page,
    browser,
  }) => {
    const owner = await createAccount("lazywall");
    accounts.push(owner);
    const neighbour = await createAccount("lazyneighbour");
    accounts.push(neighbour);
    // The owner writes on their own wall and on the neighbour's, where the
    // owner's name is the link to theirs.
    const invitation = "Passa lá no meu perfil.";
    await writeAs(browser, owner, [
      { wall: owner.username, body: SAID },
      { wall: neighbour.username, body: invitation },
    ]);

    const renderer = await holdRenderer(page);
    try {
      await page.goto(`/pt-BR/u/${neighbour.username}`);
      await dismissCookies(page);
      const invite = page
        .locator('article[data-context-kind="comment"]')
        .filter({ visible: true })
        .filter({ hasText: invitation });
      await expect(invite).toBeVisible();
      await expect.poll(() => renderer.held()).toBeGreaterThan(0);

      await watchBodies(page);
      await invite.locator(".comment-identity a").click();
      await expect(page).toHaveURL(new RegExp(`/pt-BR/u/${owner.username}$`));
      // The chunk is still held: the wall shows its loading state, not its
      // comments.
      const wall = page.locator("section.profile-comments").filter({
        visible: true,
      });
      await expect(wall.locator(".profile-comment-pending")).toHaveCount(2);
      await expect(
        wall.locator('article[data-context-kind="comment"]'),
      ).toHaveCount(0);

      renderer.release();
      const body = bodies(page);
      await expect(body.locator("strong")).toHaveText("comentário");
      await expect(wall.locator(".profile-comment-pending")).toHaveCount(0);
      const spoiler = body.locator("[data-spoiler]");
      await spoiler.click();
      await expect(spoiler).toHaveAttribute("data-spoiler", "revealed");
      expect(
        await emptyBodies(page),
        "a comment was drawn with an empty body",
      ).toEqual([]);
    } finally {
      renderer.release();
      await page.unrouteAll({ behavior: "ignoreErrors" });
    }
  });
});
