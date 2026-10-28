import { expect, test, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";

/**
 * The welcome a first visit meets (`src/features/auth/welcome.ts`): once per
 * browser, for somebody signed out, never on the sign-in pages, and not
 * before two pages of the site have been read: it opens on the third.
 *
 * The specs' server keeps it off, since a dialog over a page would stand in
 * front of every other spec; these opt in by setting `uloggd:welcome-e2e`
 * before each page loads. It opens 1.2s after the page it opens on shows,
 * so "it did not open" is read after waiting past that.
 */
const WELCOME_SEEN = "uloggd:welcome-seen";
const WELCOME_PAGES = "uloggd:welcome-pages";

async function optIn(page: Page) {
  await page.addInitScript(() =>
    window.localStorage.setItem("uloggd:welcome-e2e", "1"),
  );
}

/**
 * Two pages read already, so the next one opened is the one it opens on:
 * for the cases that are not about the counting. Only where nothing is kept
 * yet, so a reload does not undo what the page counted.
 */
const SEEDED = { count: 2, last: "/pt-BR/about" };

async function seedPagesRead(page: Page) {
  await page.addInitScript(
    ([key, record]) => {
      if (!window.localStorage.getItem(key))
        window.localStorage.setItem(key, record);
    },
    [WELCOME_PAGES, JSON.stringify(SEEDED)],
  );
}

/** What the browser has kept of the pages read. */
async function pagesRead(page: Page) {
  return page.evaluate(
    (key) => JSON.parse(window.localStorage.getItem(key) ?? "null"),
    WELCOME_PAGES,
  );
}

async function seenMark(page: Page) {
  return page.evaluate((key) => window.localStorage.getItem(key), WELCOME_SEEN);
}

/** A link of the site's footer, followed in the page (no full load). */
async function follow(page: Page, name: string, path: RegExp) {
  await page
    .getByRole("contentinfo")
    .getByRole("link", { name, exact: true })
    .click();
  await expect(page).toHaveURL(path);
}

/** Past the opening delay, with room for a slow first render. */
const PAST_THE_DELAY = 3_000;

test.describe("the first visit's welcome", () => {
  test("waits for two pages, opens on the third, once, and stays closed after a reload", async ({
    page,
  }) => {
    await optIn(page);
    const welcome = page.getByRole("dialog", { name: /Seus jogos\./ });
    const notice = page.getByRole("region", { name: "Aviso de cookies" });

    // The first page: it does not open, and nothing holds the notice, which
    // the visitor can answer there.
    await page.goto("/pt-BR");
    await expect(notice).toBeVisible();
    await page.waitForTimeout(PAST_THE_DELAY);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(notice).toBeVisible();

    // The second, reached by a link of the shell: the same.
    await follow(page, "Sobre nós", /\/pt-BR\/about$/);
    await page.waitForTimeout(PAST_THE_DELAY);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(notice).toBeVisible();
    expect(await pagesRead(page)).toEqual({ count: 2, last: "/pt-BR/about" });

    // Reloading it is the same page, not a third.
    await page.reload();
    await page.waitForTimeout(PAST_THE_DELAY);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await pagesRead(page)).toEqual({ count: 2, last: "/pt-BR/about" });

    // The third opens it.
    await page.goto("/pt-BR/branding");
    await expect(welcome).toBeVisible({ timeout: 15_000 });
    // Seen once it opens: a reload while it is still up does not bring it
    // back (it used to be marked only when closed, so a visitor who left
    // saw it on every visit). Then, cleared, it opens again for the rest.
    expect(await seenMark(page)).not.toBeNull();
    await page.reload();
    await page.waitForTimeout(PAST_THE_DELAY);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.evaluate(
      (key) => window.localStorage.removeItem(key),
      WELCOME_SEEN,
    );
    await page.reload();
    await expect(welcome).toBeVisible({ timeout: 15_000 });
    // The cookie notice waits for it rather than coming up under its veil.
    await expect(notice).toHaveCount(0);
    await expect(
      welcome.getByRole("link", { name: "Criar conta" }),
    ).toHaveAttribute("href", "/pt-BR/login?mode=signup");
    await expect(
      welcome.getByRole("link", { name: "Entrar", exact: true }),
    ).toHaveAttribute("href", "/pt-BR/login");
    // Focus starts on the dialog itself, without a ring: it opened by
    // itself, before any key was pressed, and a button focused then was
    // drawn ringed on the first paint. Tab goes on to the answers in their
    // order, and Escape still closes it.
    await expect(welcome).toBeFocused();
    await expect(welcome).toHaveCSS("outline-style", "none");
    await page.keyboard.press("Tab");
    await expect(
      welcome.getByRole("link", { name: "Criar conta" }),
    ).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(welcome).toBeHidden();
    // Back where the page had it before the dialog took it: nowhere.
    await expect
      .poll(() => page.evaluate(() => document.activeElement === document.body))
      .toBe(true);
    await expect(notice).toBeVisible();
    expect(await seenMark(page)).not.toBeNull();

    await page.reload();
    // Nothing holds the notice now: the welcome decided not to open.
    await expect(notice).toBeVisible();
    await page.waitForTimeout(PAST_THE_DELAY);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("gives way to somebody busy, and opens on the next page", async ({
    page,
  }) => {
    await optIn(page);
    await seedPagesRead(page);
    const welcome = page.getByRole("dialog", { name: /Seus jogos\./ });
    const notice = page.getByRole("region", { name: "Aviso de cookies" });

    // The third page, with somebody writing in a field when the moment
    // comes: it does not open over that, and is not spent.
    await page.goto("/pt-BR/contact", { waitUntil: "domcontentloaded" });
    await page
      .getByRole("main")
      .getByPlaceholder("Como podemos te chamar?")
      .focus();
    await page.waitForTimeout(PAST_THE_DELAY);
    await expect(welcome).toHaveCount(0);
    expect(await seenMark(page)).toBeNull();
    // The notice, held while it might have opened, comes up as it gives way.
    await expect(notice).toBeVisible();

    // The next page, with another dialog open then: the same.
    await follow(page, "Sobre nós", /\/pt-BR\/about$/);
    await notice.getByRole("button", { name: "Configurações" }).click();
    const settings = page.getByRole("dialog", {
      name: "Configurações de cookies",
    });
    await expect(settings).toBeVisible();
    await page.waitForTimeout(PAST_THE_DELAY);
    await expect(welcome).toHaveCount(0);
    expect(await seenMark(page)).toBeNull();
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();

    // The one after opens it. The notice, up since the pages before, stays
    // where it was until then and goes as it opens, never under its veil.
    await follow(page, "Marca", /\/pt-BR\/branding$/);
    expect(await notice.isVisible()).toBe(true);
    await expect(welcome).toBeVisible({ timeout: 15_000 });
    await expect(notice).toHaveCount(0);
    expect(await seenMark(page)).not.toBeNull();
    await page.keyboard.press("Escape");
    await expect(welcome).toBeHidden();
    await expect(notice).toBeVisible();
  });

  test("never on the sign-in page", async ({ page }) => {
    await optIn(page);
    await seedPagesRead(page);
    await page.goto("/pt-BR/login");
    await expect(
      page.getByRole("heading", { level: 1, name: "Entrar" }),
    ).toBeVisible();
    await page.waitForTimeout(PAST_THE_DELAY);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await seenMark(page)).toBeNull();
    // Outside the site's shell, so not a page read either.
    expect(await pagesRead(page)).toEqual(SEEDED);
  });

  test("never for somebody signed in", async ({ page, context }) => {
    test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
    const account = await createAccount("welcome");
    try {
      await signIn(context, account);
      await optIn(page);
      await seedPagesRead(page);
      await page.goto("/pt-BR");
      await expect(page.locator('meta[name="uloggd-viewer"]')).toHaveAttribute(
        "content",
        account.id,
      );
      await page.waitForTimeout(PAST_THE_DELAY);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      // Nothing counted for somebody it will never open for.
      expect(await pagesRead(page)).toEqual(SEEDED);
    } finally {
      await destroyAccount(account);
    }
  });
});
