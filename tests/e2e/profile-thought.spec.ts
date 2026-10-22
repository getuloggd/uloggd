import { expect, test, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveProfileImages,
  type TestAccount,
} from "./fixtures/account";

/**
 * The thought over a profile's avatar, on a phone.
 *
 * Lifted over the avatar as on a desktop, the bubble ran up the page by its
 * own height and went under the site's sticky bar (2026-10-22: at 390 its
 * first line sat under it, with a banner or without one). On a phone it has
 * a row of its own above the avatar and the name (`profile.css`, the
 * `max-width: 620px` block). Checked with the longest thought the settings
 * take (100 characters, `update_profile_settings`), at 320px and 390px, with
 * a banner and without one, at the top of the page: the bubble starts at or
 * below the bar's bottom edge and ends above the avatar.
 *
 * Measured with reduced motion, so the bubble rests where the layout puts
 * it rather than somewhere in its idle float; the float lifts it 3px at
 * most, so it must clear the bar by that much too.
 */
const THOUGHT =
  "Zerando a série inteira antes do lançamento novo, sem pressa, e anotando todos os finais e segredos.";

/** `profile-thought-float`'s lift at its peak. */
const FLOAT = 3;

const WIDTHS = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
];

async function bubbleGeometry(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) throw new Error(`nothing matches ${selector}`);
      const { top, bottom, left, right } = element.getBoundingClientRect();
      return { top, bottom, left, right };
    };
    const header = "main.profile-page:not(.social-skeleton) .profile-header";
    return {
      scrollY: window.scrollY,
      viewport: document.documentElement.clientWidth,
      bar: box(".mobile-header"),
      bubble: box(`${header} .profile-thought-bubble`),
      // The lower of the two puffs, drawn outside the bubble's box.
      puff: box(`${header} .profile-thought-bubble > span:last-of-type`),
      avatar: box(`${header} .profile-avatar`),
    };
  });
}

async function checkBubble(
  page: Page,
  owner: TestAccount,
  banner: boolean,
  size: { width: number; height: number },
) {
  await page.setViewportSize(size);
  await page.goto(`/pt-BR/u/${owner.username}`);
  // The page streams in hidden and is, for a moment, there twice: wait for
  // the one shown and for the hidden copy to be gone.
  await expect(
    page.locator("main.profile-page:not(.social-skeleton):visible"),
  ).toBeVisible();
  const main = page.locator("main.profile-page:not(.social-skeleton)");
  await expect(main).toHaveCount(1);
  if (banner) await expect(main).toHaveAttribute("data-has-banner");
  else await expect(main).not.toHaveAttribute("data-has-banner");
  const bubble = main.locator(".profile-header .profile-thought-bubble");
  await expect(bubble).toHaveText(THOUGHT);
  await expect(page.locator(".mobile-header")).toBeVisible();

  await page.evaluate(() =>
    window.scrollTo({ top: 0, left: 0, behavior: "instant" }),
  );
  const at = await bubbleGeometry(page);
  const where = `${size.width}px, ${banner ? "with" : "without"} a banner: ${JSON.stringify(at)}`;
  expect(at.scrollY, where).toBe(0);
  // Below the site's bar, by the float's lift as well.
  expect(at.bubble.top, where).toBeGreaterThanOrEqual(at.bar.bottom + FLOAT);
  // Above the avatar: the bubble's own row, never over the picture.
  expect(at.bubble.bottom, where).toBeLessThanOrEqual(at.avatar.top + 0.5);
  // Its puffs too, which hang below the bubble's box toward the avatar.
  expect(at.puff.bottom, where).toBeLessThanOrEqual(at.avatar.top + 0.5);
  // And inside the window, however long the thought.
  expect(at.bubble.left, where).toBeGreaterThanOrEqual(0);
  expect(at.bubble.right, where).toBeLessThanOrEqual(at.viewport);
}

test.describe("the thought bubble on a phone", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(
      !testInfo.project.name.startsWith("mobile"),
      "the bubble's own row is the phone's layout",
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("a long thought stays under the site's bar and over the avatar", async ({
    page,
  }) => {
    test.slow();
    expect(THOUGHT).toHaveLength(100);
    for (const banner of [false, true]) {
      const owner = await createAccount(banner ? "thoughtb" : "thought");
      try {
        await fixtureQuery(
          owner,
          "update public.profiles set thought=$2 where id=$1",
          [owner.id, THOUGHT],
        );
        if (banner) await giveProfileImages(owner);
        for (const size of WIDTHS) await checkBubble(page, owner, banner, size);
      } finally {
        await destroyAccount(owner);
      }
    }
  });
});
