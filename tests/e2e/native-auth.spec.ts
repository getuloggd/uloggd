import { expect, test } from "@playwright/test";
import { createOTP } from "@better-auth/utils/otp";
import { base32 } from "@better-auth/utils/base32";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
  useOwnClientAddress,
} from "./fixtures/account";
async function currentTotp(secret: string) {
  // Don't submit a token during its final second: clicks and real HTTP can cross
  // the period boundary. This keeps the browser test independent of wall time.
  const remaining = 30000 - (Date.now() % 30000);
  if (remaining < 1500)
    await new Promise((resolve) => setTimeout(resolve, remaining + 20));
  return createOTP(secret, { digits: 6, period: 30 }).totp();
}

test.describe("native account security", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test("registers and removes a real WebAuthn passkey through the settings interface", async ({
    page,
    context,
  }) => {
    const account = await createAccount("passkey");
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const { authenticatorId } = await cdp.send(
      "WebAuthn.addVirtualAuthenticator",
      {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      },
    );
    try {
      await signIn(context, account);
      await page.goto("/pt-BR/settings?tab=security");
      const register = page.getByRole("button", {
        name: "Cadastrar chave de acesso",
        exact: true,
      });
      await expect(register).toBeEnabled();
      const registered = page.waitForResponse((response) =>
        response.url().includes("/api/auth/passkey/verify-registration"),
      );
      await register.click();
      expect((await registered).ok()).toBe(true);
      const keys = page.getByRole("list", {
        name: "Chaves de acesso cadastradas",
      });
      await expect(keys.getByRole("listitem")).toHaveCount(1);
      // Named after the browser that made it, not "sem nome".
      await expect(keys).toContainText("Chrome");
      const credentials = await cdp.send("WebAuthn.getCredentials", {
        authenticatorId,
      });
      expect(credentials.credentials).toHaveLength(1);
      // Removing asks once, in the row, before anything is deleted, and the
      // keyboard stays in the row: on the safe answer after arming, back on
      // the trash button after cancelling.
      const trash = keys.getByRole("button", { name: /^Remover / });
      await trash.click();
      await expect(keys.getByRole("listitem")).toHaveCount(1);
      const keep = keys.getByRole("button", {
        name: /^Cancelar a remoção de /,
      });
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(trash).toBeFocused();
      await trash.click();
      await keys
        .getByRole("button", { name: "Confirmar remoção", exact: true })
        .click();
      await expect(keys).toBeHidden();
      // Said once, by the card's status line (it had a hidden twin), and
      // with the last key gone the keyboard lands on "Cadastrar".
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: "Chave de acesso removida." }),
      ).toBeVisible();
      await expect(page.getByText("Chave de acesso removida.")).toHaveCount(1);
      await expect(register).toBeEnabled();
      await expect(register).toBeFocused();
    } finally {
      await cdp.send("WebAuthn.removeVirtualAuthenticator", {
        authenticatorId,
      });
      await destroyAccount(account);
    }
  });
  test("enrolls TOTP, confirms saved recovery codes and regenerates them", async ({
    page,
    context,
  }) => {
    const account = await createAccount("totp");
    try {
      await signIn(context, account);
      await useOwnClientAddress(context);
      await page.goto("/pt-BR/settings?tab=security");
      await page
        .getByRole("button", { name: "Adicionar autenticador", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const secret = await dialog.locator("code").textContent();
      expect(secret).toBeTruthy();
      const decoded = new TextDecoder().decode(base32.decode(secret!));
      const initial = await dialog.locator("pre").textContent();
      await dialog.getByRole("checkbox").check();
      // The code goes in the one-time code cells; filling the first one is
      // what a phone's autofill does, and it fills all six.
      await dialog
        .getByLabel("Dígito 1 de 6", { exact: true })
        .fill(await currentTotp(decoded));
      await dialog
        .getByRole("button", { name: "Ativar proteção", exact: true })
        .click();
      await expect(dialog).toBeHidden();
      await expect(
        page
          .getByRole("heading", { name: /Verificação em duas etapas/ })
          .getByText("Ativa", { exact: true }),
      ).toBeVisible();
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: "Verificação em duas etapas ativada." }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Gerar novos códigos", exact: true })
        .click();
      // The field takes the app's six digits, or a recovery code behind
      // "Usar um código de recuperação".
      await expect(
        dialog.getByRole("button", {
          name: "Usar um código de recuperação",
          exact: true,
        }),
      ).toBeVisible();
      // Past the limit, Better Auth answers 429 before it checks the code:
      // nothing is generated, and the dialog says to wait, not that the
      // code was wrong.
      let generations = 0;
      page.on("request", (request) => {
        if (request.url().includes("/two-factor/generate-backup-codes"))
          generations++;
      });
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
      await dialog
        .getByLabel("Dígito 1 de 6", { exact: true })
        .fill(await currentTotp(decoded));
      await dialog
        .getByRole("button", { name: "Gerar novos códigos", exact: true })
        .click();
      await expect(dialog.getByRole("alert")).toHaveText(
        "Muitas tentativas seguidas. Espere alguns segundos e tente de novo.",
      );
      expect(generations).toBe(0);

      await dialog
        .getByLabel("Dígito 1 de 6", { exact: true })
        .fill(await currentTotp(decoded));
      // Bounded, so a refused code fails here with its own message and the
      // finally still destroys the account.
      const regeneration = page.waitForResponse(
        (response) =>
          response.url().includes("/two-factor/generate-backup-codes"),
        { timeout: 15_000 },
      );
      await dialog
        .getByRole("button", { name: "Gerar novos códigos", exact: true })
        .click();
      expect((await regeneration).status()).toBe(200);
      await expect(dialog.locator("pre")).toBeVisible();
      expect(await dialog.locator("pre").textContent()).not.toEqual(initial);
      await dialog.getByRole("checkbox").check();
      await dialog
        .getByRole("button", { name: "Concluído", exact: true })
        .click();
      await expect(dialog).toBeHidden();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    } finally {
      await destroyAccount(account);
    }
  });
});
