import { expect, test, type Locator, type Page } from "@playwright/test";
import { createOTP } from "@better-auth/utils/otp";
import { base32 } from "@better-auth/utils/base32";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  signIn,
  useOwnClientAddress,
} from "./fixtures/account";

/**
 * The second-factor code step at /auth/mfa, in the browser: a code pasted
 * into its cells goes the moment it is whole; a refused one comes back with
 * its error under the code, the cells empty and the keyboard on the first
 * one, and nothing above it moves; the right one lands where the step was
 * sent from.
 *
 * Reached as a passkey or provider sign-in reaches it, with a session that
 * owes its code. An email and password sign-in is not driven here: it goes
 * through the Turnstile CAPTCHA, which the test server checks with
 * Cloudflare. That path differs only in "Confiar neste dispositivo", which
 * the unit tests hold on the page and on its skeleton.
 */

const NEXT = "/pt-BR/settings?tab=security";

/** The app's six digits now, never in the last second of their period. */
async function currentTotp(secret: string) {
  const remaining = 30_000 - (Date.now() % 30_000);
  if (remaining < 1500)
    await new Promise((resolve) => setTimeout(resolve, remaining + 20));
  return createOTP(secret, { digits: 6, period: 30 }).totp();
}

/** Six digits that no period near now produces, so the server refuses them. */
async function wrongTotp(secret: string) {
  const otp = createOTP(secret, { digits: 6, period: 30 });
  const counter = Math.floor(Date.now() / 30_000);
  const near = new Set(
    await Promise.all(
      [-2, -1, 0, 1, 2].map((step) => otp.hotp(counter + step)),
    ),
  );
  for (let next = Number(await otp.hotp(counter)) + 1; ; next++) {
    const code = String(next % 1_000_000).padStart(6, "0");
    if (!near.has(code)) return code;
  }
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

/** Where an element sits on the page, scrolling aside. */
const top = (element: Locator) =>
  element.evaluate((node) => node.getBoundingClientRect().top + scrollY);

async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

test.describe("second-factor code step", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  test("a refused code keeps its place, the right one lands on next", async ({
    page,
    context,
  }, testInfo) => {
    const account = await createAccount("mfacode");
    try {
      // An authenticator, enrolled through the same endpoints the security
      // settings call, on a fresh session (no password: the passwordless
      // enrolment).
      await signIn(context, account);
      await useOwnClientAddress(context);
      const origin = {
        headers: { origin: new URL(testInfo.project.use.baseURL!).origin },
      };
      const enabled = await context.request.post(
        "/api/auth/two-factor/enable",
        { ...origin, data: {} },
      );
      expect(enabled.status(), await enabled.text()).toBe(200);
      const { totpURI } = (await enabled.json()) as { totpURI: string };
      const encoded = new URL(totpURI).searchParams.get("secret");
      expect(encoded).toBeTruthy();
      const secret = new TextDecoder().decode(base32.decode(encoded!));
      const confirmed = await context.request.post(
        "/api/auth/two-factor/verify-totp",
        { ...origin, data: { code: await currentTotp(secret) } },
      );
      expect(confirmed.status(), await confirmed.text()).toBe(200);
      // The session confirming the enrolment counts as verified; the one a
      // passkey or a provider sign-in opens does not, until the code.
      await fixtureQuery(
        account,
        "update uloggd_auth.session set mfa_verified = false where user_id = $1",
        [account.id],
      );

      // Settings are behind the second factor: the proxy sends the session
      // to the code step, with settings as where to go next.
      await page.goto(NEXT);
      await expect(page).toHaveURL(
        `/pt-BR/auth/mfa?next=${encodeURIComponent(NEXT)}`,
      );
      const card = page.getByRole("region", { name: "Confirme que é você" });
      await expect(card).toBeVisible();
      const code = card.getByRole("group", { name: "Código de seis dígitos" });
      const cells = code.getByRole("textbox");
      await expect(cells).toHaveCount(6);
      const first = card.getByLabel("Dígito 1 de 6", { exact: true });
      // The first cell takes the keyboard once the form has hydrated, so a
      // paste from here on reaches its handler.
      await expect(first).toBeFocused();
      await dismissCookies(page);
      // A session that exists is verified on its own path, which ignores
      // "trust this device", so the step does not offer it.
      await expect(card.getByRole("checkbox")).toHaveCount(0);

      const title = card.getByRole("heading", { name: "Confirme que é você" });
      await page.evaluate(() => document.fonts.ready);
      const before = {
        card: await top(card),
        title: await top(title),
        code: await top(code),
      };

      // A wrong code, sent as soon as it is pasted whole: the error under
      // the code, the cells empty, the keyboard back on the first one.
      await paste(first, await wrongTotp(secret));
      await expect(card.getByRole("alert")).toHaveText(
        "Código inválido ou expirado. Confira o aplicativo e tente de novo.",
      );
      for (let index = 0; index < 6; index++)
        await expect(cells.nth(index)).toHaveValue("");
      await expect(first).toBeFocused();
      await expect(first).toHaveAttribute("aria-invalid", "true");
      // The card grows downwards: the title and the code stay where they
      // were, and nothing scrolls sideways.
      expect(await top(card)).toBeCloseTo(before.card, 0);
      expect(await top(title)).toBeCloseTo(before.title, 0);
      expect(await top(code)).toBeCloseTo(before.code, 0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);

      // The right code past the limit: Better Auth answers 429 before it
      // checks anything, so the code is kept, not called wrong, and the
      // keyboard is back on it.
      await page.route(
        "**/api/auth/two-factor/verify-totp",
        (route) =>
          route.fulfill({
            status: 429,
            contentType: "application/json",
            body: JSON.stringify({
              message: "Too many requests. Please try again later.",
            }),
          }),
        { times: 1 },
      );
      const right = await currentTotp(secret);
      await paste(first, right);
      await expect(card.getByRole("alert")).toHaveText(
        "Muitas tentativas seguidas. Espere alguns segundos e tente de novo.",
      );
      for (let index = 0; index < 6; index++)
        await expect(cells.nth(index)).toHaveValue(right[index]);
      await expect(first).not.toHaveAttribute("aria-invalid", "true");
      await expect(code.locator("input:focus")).toHaveCount(1);

      // Sent again with Enter once the wait is over, it lands on the page it
      // was for, and that page no longer sends the session back to the code.
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.pathname + url.search === NEXT);
      await expect(
        page
          .getByRole("heading", { name: /Verificação em duas etapas/ })
          .first(),
      ).toBeVisible();
      await expect(page).toHaveURL(NEXT);
    } finally {
      await destroyAccount(account);
    }
  });
});
