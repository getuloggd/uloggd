import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  signIn,
} from "./fixtures/account";
import { recapSeason } from "../../src/features/profile/recap-season";

/**
 * The year's recap, invited to from the home page and offered on a
 * profile's menu through December and January; the rest of the year, the
 * home page says nothing about it. The card counts what the recap counts,
 * and dismissing it lasts for that year.
 */

async function dismissConsent(page: import("@playwright/test").Page) {
  await page
    .getByRole("button", {
      name: /Continue with necessary|Continuar com necessários/,
    })
    .click({ timeout: 3_000 })
    .catch(() => {});
}

test("the home page invites the viewer to their year in games", async ({
  page,
  context,
}) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(90_000);
  const me = await createAccount("recapviewer");
  try {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const season = recapSeason();
    // A session in the season's year: two hours on one game, finished.
    await fixtureQuery(
      me,
      `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes, marks_finish, created_at)
       values ($1, 7001, 'g-1', make_date($2, 6, 1), 120, true, make_timestamptz($2, 6, 1, 12, 0, 0, 'UTC'))`,
      [me.id, season?.year ?? new Date().getUTCFullYear()],
    );
    await signIn(context, me);
    await page.goto("/en", { waitUntil: "networkidle" });
    await dismissConsent(page);
    const card = page.locator("[data-recap-callout]");
    if (!season) {
      await expect(card).toHaveCount(0);
      return;
    }
    await expect(card).toContainText(`Your ${season.year} in games`);
    await expect(card).toContainText("1 game, 1 finished and 2h");
    await expect(
      card.getByRole("link", { name: "See your recap" }),
    ).toHaveAttribute("href", `/en/u/${me.username}/year/${season.year}`);

    await card.getByRole("button", { name: "Close" }).click();
    await expect(card).toHaveCount(0);
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(1_500);
    await expect(card).toHaveCount(0);

    await page.goto(`/en/u/${me.username}`);
    await page.locator('[data-context-action="more"]').first().click();
    await page.getByRole("menuitem", { name: `${season.year} recap` }).click();
    await expect(page).toHaveURL(
      new RegExp(`/en/u/${me.username}/year/${season.year}$`),
    );
    expect(errors).toEqual([]);
  } finally {
    await destroyAccount(me);
  }
});
