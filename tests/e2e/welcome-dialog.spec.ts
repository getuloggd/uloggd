import { expect, test, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";

/**
 * The welcome a first visit opens with (`src/features/auth/welcome.ts`):
 * once per browser, for somebody signed out, never on the sign-in pages.
 *
 * The specs' server keeps it off, since a dialog over the first page would
 * stand in front of every other spec; these opt in by setting
 * `uloggd:welcome-e2e` before each page loads. It opens 1.2s after the page
 * hydrates, so "it did not open" is read after waiting past that.
 */
const WELCOME_SEEN = "uloggd:welcome-seen";

async function optIn(page: Page) {
  await page.addInitScript(() =>
    window.localStorage.setItem("uloggd:welcome-e2e", "1"),
  );
}

/** Past the opening delay, with room for a slow first render. */
const PAST_THE_DELAY = 3_000;

test.describe("the first visit's welcome", () => {
  test("opens once, closes, and stays closed after a reload", async ({
    page,
  }) => {
    await optIn(page);
    await page.goto("/pt-BR");
    const welcome = page.getByRole("dialog", { name: /Seus jogos\./ });
    await expect(welcome).toBeVisible({ timeout: 15_000 });
    // Seen once it opens: a reload while it is still up does not bring it
    // back (it used to be marked only when closed, so a visitor who left
    // saw it on every visit). Then, cleared, it opens again for the rest.
    expect(
      await page.evaluate(
        (key) => window.localStorage.getItem(key),
        WELCOME_SEEN,
      ),
    ).not.toBeNull();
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
    const notice = page.getByRole("region", { name: "Aviso de cookies" });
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
    expect(
      await page.evaluate(
        (key) => window.localStorage.getItem(key),
        WELCOME_SEEN,
      ),
    ).not.toBeNull();

    await page.reload();
    // Nothing holds the notice now: the welcome decided not to open.
    await expect(notice).toBeVisible();
    await page.waitForTimeout(PAST_THE_DELAY);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("never on the sign-in page", async ({ page }) => {
    await optIn(page);
    await page.goto("/pt-BR/login");
    await expect(
      page.getByRole("heading", { level: 1, name: "Entrar" }),
    ).toBeVisible();
    await page.waitForTimeout(PAST_THE_DELAY);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(
      await page.evaluate(
        (key) => window.localStorage.getItem(key),
        WELCOME_SEEN,
      ),
    ).toBeNull();
  });

  test("never for somebody signed in", async ({ page, context }) => {
    test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
    const account = await createAccount("welcome");
    try {
      await signIn(context, account);
      await optIn(page);
      await page.goto("/pt-BR");
      await expect(page.locator('meta[name="uloggd-viewer"]')).toHaveAttribute(
        "content",
        account.id,
      );
      await page.waitForTimeout(PAST_THE_DELAY);
      await expect(page.getByRole("dialog")).toHaveCount(0);
    } finally {
      await destroyAccount(account);
    }
  });
});
