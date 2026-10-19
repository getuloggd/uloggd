import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";
test("document and client navigation policies allow the site's actual connections", async ({
  page,
  context,
}) => {
  test.skip(!canSignIn);
  test.setTimeout(90000);
  const account = await createAccount("cspnavigation");
  try {
    await signIn(context, account);
    await page.addInitScript(() => {
      const violations: string[] = [];
      (window as unknown as { policyViolations: string[] }).policyViolations =
        violations;
      window.addEventListener("securitypolicyviolation", (event) =>
        violations.push(event.effectiveDirective),
      );
    });
    const response = await page.goto("/pt-BR/search");
    const policy = response!.headers()["content-security-policy"];
    expect(policy).toContain("connect-src 'self'");
    expect(policy).not.toContain("connect-src 'none'");
    expect(policy).not.toContain("*");
    const rsc = page.waitForResponse(
      (response) =>
        response.request().headers().rsc === "1" &&
        response.url().includes("/game/"),
    );
    await page.locator('a[href*="/game/"]').first().click();
    expect((await rsc).status()).toBe(200);
    await expect(page).toHaveURL(/\/game\//);
    await page.waitForLoadState("networkidle");
    for (const path of [
      "/pt-BR",
      `/pt-BR/u/${account.username}`,
      "/pt-BR/lists",
      "/pt-BR/awards",
      "/pt-BR/gallery",
      "/pt-BR/wallet",
      "/pt-BR/settings",
    ]) {
      const response = await page.goto(path);
      expect(response?.status()).toBeLessThan(500);
      expect(response?.headers()["content-security-policy"]).toContain(
        "connect-src 'self'",
      );
      await page.waitForLoadState("networkidle");
      expect(
        await page.evaluate(
          () =>
            (window as unknown as { policyViolations: string[] })
              .policyViolations,
        ),
      ).toEqual([]);
    }
    await context.clearCookies();
    const login = await page.goto("/pt-BR/login");
    expect(login?.headers()["content-security-policy"]).toContain(
      "connect-src 'self'",
    );
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { policyViolations: string[] })
            .policyViolations,
      ),
    ).toEqual([]);
  } finally {
    await destroyAccount(account);
  }
});
