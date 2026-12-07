import { expect, test, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * Avatar frames (migration 0164): a trusted account buys a frame in the
 * shop and wears it from the purchase, sees it on its profile, switches it
 * off in Settings, and gives another to a mutual follow, who is told which
 * frame it was and finds it in the inventory to wear.
 */

async function dismissConsent(page: Page) {
  await page
    .getByRole("button", {
      name: /Continue with necessary|Continuar com necessários/,
    })
    .click({ timeout: 3_000 })
    .catch(() => {});
}

async function seed(buyer: TestAccount, friend: TestAccount) {
  await fixtureQuery(
    buyer,
    "update public.profiles set created_at = now() - interval '30 days' where id = $1",
    [buyer.id],
  );
  // Five copper (the copper ring costs four) and two emeralds (Neon).
  await fixtureQuery(
    buyer,
    `insert into public.mineral_grants (profile_id, level, mineral)
     select $1, i, (case when i <= 6 then 'COPPER' else 'EMERALD' end)::public."MineralKind"
       from generate_series(2, 8) as i`,
    [buyer.id],
  );
  await fixtureQuery(
    buyer,
    "insert into public.follows (follower_id, following_id) values ($1, $2), ($2, $1)",
    [buyer.id, friend.id],
  );
}

test("a frame is bought, worn, taken off and given", async ({
  page,
  context,
  browser,
}) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(120_000);
  const buyer = await createAccount("framebuyer");
  const friend = await createAccount("framefriend");
  try {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await seed(buyer, friend);
    await signIn(context, buyer);

    await page.goto("/en/shop");
    await dismissConsent(page);
    const card = page.locator('[data-shop-item="frame-copper"]');
    const details = page.locator('[data-shop-details="frame-copper"]');
    await card.locator("[data-shop-card]").click();
    await details.locator('[data-shop-action="self"]').click();
    const buy = page.locator('[data-shop-dialog="self"]');
    await buy.locator("[data-shop-confirm]").click();
    await buy.locator('[data-frame-equip="frame-copper"]').click();
    await expect
      .poll(async () => {
        const answer = await context.request.get("/api/v1/shop");
        return (await answer.json()).data.equipped_frame;
      })
      .toBe("frame-copper");
    // Owned once: a second purchase is refused by the database.
    const again = await context.request.post("/api/v1/shop/purchases", {
      data: { item: "frame-copper" },
    });
    expect(again.status()).toBe(409);
    expect((await again.json()).error.reason).toBe("already_owned");

    await page.goto(`/en/u/${buyer.username}`);
    await expect(
      page.locator('.profile-header [data-avatar-frame="frame-copper"]'),
    ).toBeVisible();

    await page.goto("/en/settings/profile");
    const picker = page.locator("[data-frame-picker]");
    await expect(
      picker.locator('[data-frame-choice="frame-copper"]'),
    ).toHaveAttribute("aria-checked", "true");
    await expect(
      picker.locator('[data-frame-locked="frame-neon"]'),
    ).toBeVisible();
    await picker.locator('[data-frame-choice="none"]').click();
    await expect
      .poll(async () => {
        const answer = await context.request.get("/api/v1/shop");
        return (await answer.json()).data.equipped_frame;
      })
      .toBe(null);
    // A frame not owned is refused, whoever asks.
    const stolen = await context.request.patch("/api/v1/profile", {
      data: { avatar_frame: "frame-ruby-crown" },
    });
    expect(stolen.status()).toBe(403);
    expect((await stolen.json()).error.reason).toBe("frame_not_owned");

    const gift = await context.request.post("/api/v1/shop/purchases", {
      data: { item: "frame-neon", gift_to: friend.username },
    });
    expect(gift.status(), await gift.text()).toBe(201);
    expect(errors).toEqual([]);

    const theirs = await browser.newContext();
    try {
      await signIn(theirs, friend);
      const inbox = await theirs.request.get("/api/v1/notifications");
      const notice = (await inbox.json()).data.find(
        (row: { kind: string }) => row.kind === "shop_gift",
      );
      expect(notice).toMatchObject({
        gift_item: "frame-neon",
        path: "shop/inventory?category=cosmetics",
        actor: { username: buyer.username },
      });
      const mine = await theirs.newPage();
      await mine.goto("/en/shop/inventory?category=cosmetics");
      await dismissConsent(mine);
      const entry = mine.locator('[data-inventory-entry="frame-neon"]');
      await expect(entry).toContainText("A gift from @" + buyer.username);
      await entry.locator('[data-frame-equip="frame-neon"]').click();
      await expect(
        entry.locator('[data-frame-equip="frame-neon"]'),
      ).toHaveAttribute("aria-pressed", "true");
    } finally {
      await theirs.close();
    }
  } finally {
    await destroyAccount(buyer);
    await destroyAccount(friend);
  }
});
