import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";

/**
 * The header's dot for today's missions is a nudge: opening Missões puts it
 * away until the next day, whether or not a mission was done.
 */
test("the missions dot goes once Missões has been opened that day", async ({
  page,
  context,
}) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(90_000);
  const me = await createAccount("missionsdot");
  try {
    await signIn(context, me);
    const missions = await context.request.get("/api/v1/missions");
    expect(missions.status(), await missions.text()).toBe(200);
    const answer = (await missions.json()).data as {
      day: string;
      daily: { done: boolean }[];
    };
    test.skip(
      !answer.daily.some((mission) => !mission.done),
      "no mission left today to nudge for",
    );

    const dot = page.locator(
      '.header-wallet-link[href="/en/missions"]:visible [data-missions-pending]',
    );
    await page.goto("/en/search");
    await expect(dot).toBeVisible({ timeout: 15_000 });

    // Seen once the header has read today's missions on the page.
    await page.goto("/en/missions");
    await expect
      .poll(() =>
        page.evaluate(() =>
          window.localStorage.getItem("uloggd:missions-seen"),
        ),
      )
      .toBe(answer.day);
    await expect(dot).toHaveCount(0);
    await page.goto("/en/search");
    await page.waitForTimeout(1_500);
    await expect(dot).toHaveCount(0);

    // Another day: the nudge is back.
    await page.evaluate(() =>
      window.localStorage.setItem("uloggd:missions-seen", "2000-01-01"),
    );
    await page.reload();
    await expect(dot).toBeVisible({ timeout: 15_000 });
  } finally {
    await destroyAccount(me);
  }
});
