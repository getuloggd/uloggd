import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";

/**
 * Secret badges found in the browser (migration 0166): a page that does
 * not exist and the Konami code each unlock theirs once, with a toast, and
 * the badges page shows them earned while the rest stay a mystery.
 */

test("a 404 and the Konami code unlock their secret badges once", async ({
  page,
  context,
}) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(120_000);
  const me = await createAccount("secretfinder");
  try {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await signIn(context, me);

    await page.goto("/en/nothing-lives-here");
    const toast = page.locator("[data-discovery-found]");
    await expect(toast).toHaveAttribute("data-discovery-found", "not_found");
    await expect(toast).toContainText("Secret achievement unlocked");
    await expect(toast).toContainText("Lost");
    await toast.getByRole("button").click();
    await expect(toast).toHaveCount(0);

    // Found before: the browser does not ask again, and the database says
    // it is not new.
    await page.reload();
    await page.waitForTimeout(2_500);
    await expect(toast).toHaveCount(0);
    const again = await context.request.post("/api/v1/profile/discoveries", {
      data: { kind: "not_found" },
    });
    expect(again.status()).toBe(200);
    expect((await again.json()).data).toEqual({
      kind: "not_found",
      new: false,
    });
    const unknown = await context.request.post("/api/v1/profile/discoveries", {
      data: { kind: "anything" },
    });
    expect(unknown.status()).toBe(400);

    // The bell tells it too (0167), from nobody, pointing at the badges.
    const inbox = await context.request.get("/api/v1/notifications");
    expect(inbox.status(), await inbox.text()).toBe(200);
    const notice = (
      (await inbox.json()).data as {
        kind: string;
        badge: string | null;
        actor: unknown;
        path: string | null;
      }[]
    ).find((one) => one.kind === "badge_earned");
    expect(notice).toMatchObject({
      badge: "secret-lost",
      actor: null,
      path: `u/${me.username}/badges`,
    });
    await page.locator(".notification-trigger:visible").first().click();
    await expect(
      page.locator(".notification-item").filter({ hasText: "Lost" }),
    ).toContainText("You unlocked the secret achievement Lost.");
    await page.keyboard.press("Escape");

    // Typed once the page is listening: keys pressed before hydration are
    // nobody's.
    await page.goto("/en/shop", { waitUntil: "networkidle" });
    for (const key of [
      "ArrowUp",
      "ArrowUp",
      "ArrowDown",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "ArrowLeft",
      "ArrowRight",
      "b",
      "a",
    ])
      await page.keyboard.press(key);
    await expect(toast).toHaveAttribute("data-discovery-found", "konami");
    await expect(toast).toContainText("Thirty lives");

    await page.goto(`/en/u/${me.username}/badges`);
    await expect(page.getByText("Lost", { exact: true }).first()).toBeVisible();
    await expect(
      page.getByText("Thirty lives", { exact: true }).first(),
    ).toBeVisible();
    // What is still hidden stays a mystery.
    await page.getByRole("tab", { name: /Not yet/ }).click();
    await expect(
      page.getByText("Secret achievement", { exact: true }).first(),
    ).toBeVisible();
    await expect(page.getByText("Thirty lives", { exact: true })).toHaveCount(
      0,
    );
    expect(errors).toEqual([]);
  } finally {
    await destroyAccount(me);
  }
});
