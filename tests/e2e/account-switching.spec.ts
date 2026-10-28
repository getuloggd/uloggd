import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { createOTP } from "@better-auth/utils/otp";
import { base32 } from "@better-auth/utils/base32";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
  useOwnClientAddress,
  type TestAccount,
} from "./fixtures/account";
import { signInVerified } from "./fixtures/arcade";

/**
 * "Mudar de conta" in the browser: the add mode of the login page, a second
 * account in the switcher, a switch into an account with two-factor that
 * asks for its code again (with the way back offered), another tab that
 * follows the switch, the limit of 4, and leaving one account while the
 * others stay.
 *
 * A sign-in by password goes through the Turnstile CAPTCHA, which the test
 * server checks with Cloudflare, so the account being added is signed in
 * with the fixture session instead, on the add form the menu opened. A
 * device cookie is written for the account a request finds active when the
 * list is read, so the list is read (the menu opened, or the route asked)
 * after each fixture sign-in, as a real sign-in's own hook would have done.
 */

/** The app's six digits now, never in the last second of their period. */
async function currentTotp(secret: string) {
  const remaining = 30_000 - (Date.now() % 30_000);
  if (remaining < 1500)
    await new Promise((resolve) => setTimeout(resolve, remaining + 20));
  return createOTP(secret, { digits: 6, period: 30 }).totp();
}

/** A paste into the first cell, as from a message or a password manager. */
async function paste(cell: Locator, code: string) {
  await cell.evaluate((input, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    input.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, code);
}

async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

/** The account a page was rendered for. */
const viewerOf = (page: Page) =>
  page.locator('meta[name="uloggd-viewer"]').getAttribute("content");

/** Two-factor on, for an account, through the settings' own endpoints. */
async function enrollTotp(
  context: BrowserContext,
  account: TestAccount,
  origin: string,
) {
  await signIn(context, account);
  const enabled = await context.request.post("/api/auth/two-factor/enable", {
    headers: { origin },
    data: {},
  });
  expect(enabled.status(), await enabled.text()).toBe(200);
  const { totpURI } = (await enabled.json()) as { totpURI: string };
  const encoded = new URL(totpURI).searchParams.get("secret");
  expect(encoded).toBeTruthy();
  const secret = new TextDecoder().decode(base32.decode(encoded!));
  const confirmed = await context.request.post(
    "/api/auth/two-factor/verify-totp",
    { headers: { origin }, data: { code: await currentTotp(secret) } },
  );
  expect(confirmed.status(), await confirmed.text()).toBe(200);
  return secret;
}

/** Reads the browser's accounts, which writes the active one's device cookie. */
async function readAccounts(context: BrowserContext, origin: string) {
  const answer = await context.request.get("/api/account/accounts", {
    headers: { origin },
  });
  expect(answer.status(), await answer.text()).toBe(200);
  return (await answer.json()) as {
    accounts: { handle: string; id: string; active: boolean }[];
    limit: number;
  };
}

/** The account menu in the sidebar, and its "Mudar de conta" submenu. */
async function openSwitcher(page: Page) {
  const entry = page.getByRole("menuitem", { name: "Mudar de conta" });
  // A menu closed just before (Escape) is still leaving, its items still
  // showing: the one it opens is waited for only once that one has gone.
  await expect(page.getByRole("menu")).toHaveCount(0);
  // The account button does nothing until the page has hydrated, and one
  // just loaded may not have yet: a click before then was lost and the test
  // waited out its whole timeout for the menu. It is pressed again until the
  // menu opens, and never while it is open, which would close it.
  await expect(async () => {
    if (!(await entry.isVisible()))
      await page.locator(".sidebar button[data-account]").click();
    await expect(entry).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await entry.click();
  const submenu = page
    .getByRole("menu")
    .filter({ has: page.getByText("Gerenciar contas") });
  await expect(submenu).toBeVisible();
  return submenu;
}

test.describe("Mudar de conta", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("add, switch with the code, the other tab follows, the limit, leave one", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    // Five accounts, a code and several full loads.
    test.slow();
    const origin = new URL(testInfo.project.use.baseURL!).origin;

    const first = await createAccount("swfirst");
    accounts.push(first);
    const second = await createAccount("swsecond");
    accounts.push(second);

    // The second account has two-factor, enrolled on a context of its own;
    // its session is the one the main context signs in with afterwards.
    const enrolment = await browser.newContext();
    await useOwnClientAddress(enrolment);
    const secret = await enrollTotp(enrolment, second, origin);
    await enrolment.close();

    const context = await browser.newContext();
    await useOwnClientAddress(context);
    await signIn(context, first);
    const page = await context.newPage();
    await page.goto("/pt-BR");
    await dismissCookies(page);
    expect(await viewerOf(page)).toBe(first.id);

    // One account: it is listed and checked, and there is nothing to sign
    // out of all at once.
    let submenu = await openSwitcher(page);
    await expect(
      submenu.getByRole("menuitem", { name: new RegExp(first.username) }),
    ).toHaveAttribute("aria-current", "true");
    await submenu.getByRole("menuitem", { name: "Adicionar conta" }).click();

    // The add mode: the form, for somebody signed in, under its own title,
    // without the browser's last-used hint. The page has no shell, so its
    // one way out is the frame's plain link to the home page (the owner's
    // exception of 2026-10-21), and nothing else that goes back.
    await page.waitForURL(/\/pt-BR\/login\?add=1/);
    await expect(
      page.getByRole("heading", { name: "Adicionar uma conta" }),
    ).toBeVisible();
    await expect(page.locator("[data-last-used]")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Voltar/ })).toHaveCount(1);
    await expect(
      page.getByRole("link", { name: "Voltar ao site" }),
    ).toHaveAttribute("href", "/pt-BR");

    // The second account signs in on it, with its code, as the form would
    // ask: a session that has not given it acts as nobody, and would only
    // reach the code step.
    await signInVerified(context, second);
    await readAccounts(context, origin);
    await page.goto("/pt-BR");
    expect(await viewerOf(page)).toBe(second.id);

    submenu = await openSwitcher(page);
    await expect(submenu.getByRole("menuitem")).toHaveCount(4);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    // "Sair de todas as contas" sits beside "Sair" now.
    await page.locator(".sidebar button[data-account]").click();
    await expect(
      page.getByRole("menuitem", { name: "Sair de todas as contas" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // Into the first account: no two-factor, so straight in, on this page.
    submenu = await openSwitcher(page);
    await submenu
      .getByRole("menuitem", { name: new RegExp(first.username) })
      .click();
    await expect.poll(() => viewerOf(page)).toBe(first.id);
    await expect(page).toHaveURL("/pt-BR");

    // Another tab, on the first account too.
    const other = await context.newPage();
    await other.goto("/pt-BR");
    expect(await viewerOf(other)).toBe(first.id);

    // Into the second account: its code is asked again, with the way back.
    await page.bringToFront();
    submenu = await openSwitcher(page);
    await submenu
      .getByRole("menuitem", { name: new RegExp(second.username) })
      .click();
    await page.waitForURL(/\/pt-BR\/auth\/mfa\?next=/);
    const card = page.getByRole("region", { name: "Confirme que é você" });
    await expect(card).toBeVisible();
    await expect(page.locator("[data-way-back]")).toContainText(
      `Continuar como @${first.username}`,
    );
    const firstCell = card.getByLabel("Dígito 1 de 6", { exact: true });
    await expect(firstCell).toBeFocused();
    await paste(firstCell, await currentTotp(secret));
    await page.waitForURL((url) => url.pathname === "/pt-BR");
    expect(await viewerOf(page)).toBe(second.id);

    // The other tab followed on its own.
    await expect
      .poll(() => viewerOf(other), { timeout: 30_000 })
      .toBe(second.id);
    await other.close();

    // Two more accounts make four: "Adicionar conta" cannot be pressed and
    // says why, and the add form no longer opens.
    for (const label of ["swthird", "swfourth"]) {
      const more = await createAccount(label);
      accounts.push(more);
      await signIn(context, more);
      await readAccounts(context, origin);
    }
    const listed = await readAccounts(context, origin);
    expect(listed.accounts).toHaveLength(4);
    await page.goto("/pt-BR");
    submenu = await openSwitcher(page);
    const add = submenu.getByRole("menuitem", { name: /Adicionar conta/ });
    await expect(add).toHaveAttribute("data-disabled", "");
    await expect(add).toContainText("Limite de 4 contas neste navegador");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.goto("/pt-BR/login?add=1");
    await expect(page).not.toHaveURL(/\/login/);

    // "Gerenciar contas": the first account leaves, the others stay.
    submenu = await openSwitcher(page);
    await submenu.getByRole("menuitem", { name: "Gerenciar contas" }).click();
    const dialog = page.getByRole("dialog", { name: "Gerenciar contas" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: `Sair de E2E swfirst` }).click();
    await expect(dialog.getByRole("listitem")).toHaveCount(3);
    const left = await readAccounts(context, origin);
    expect(left.accounts.map((account) => account.id)).not.toContain(first.id);

    // And every account at once, from the same dialog.
    await dialog
      .getByRole("button", { name: "Sair de todas as contas" })
      .click();
    await page.waitForURL(/\/pt-BR\/login$/);
    // Signed out of all of them: the sign-in form, not the add mode's.
    await expect(
      page.getByRole("heading", { level: 1, name: "Entrar" }),
    ).toBeVisible();
    await context.close();
  });

  test("on a phone, the accounts open in a sheet", async ({
    context,
    page,
  }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith("mobile"));
    test.slow();
    const origin = new URL(testInfo.project.use.baseURL!).origin;
    const first = await createAccount("swphone1");
    accounts.push(first);
    const second = await createAccount("swphone2");
    accounts.push(second);

    await signIn(context, first);
    await readAccounts(context, origin);
    await signIn(context, second);
    await readAccounts(context, origin);
    await page.goto("/pt-BR");
    await dismissCookies(page);

    await page.locator(".mobile-menu-button").click();
    await page.locator(".mobile-drawer button[data-account]").click();
    await page.getByRole("menuitem", { name: "Mudar de conta" }).click();
    // A sheet, not a menu nested in a menu in a drawer.
    const sheet = page.getByRole("dialog", { name: "Mudar de conta" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("listitem")).toHaveCount(2);
    await expect(
      sheet.getByRole("button", { name: new RegExp(second.username) }),
    ).toHaveAttribute("aria-current", "true");
    // Nothing on the page runs sideways with the sheet open.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    await sheet
      .getByRole("button", { name: new RegExp(first.username) })
      .click();
    await expect.poll(() => viewerOf(page)).toBe(first.id);
  });
});
