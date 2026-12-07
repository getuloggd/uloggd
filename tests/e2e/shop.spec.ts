import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * The shop (migrations 0163 and 0165): a visitor reads it, a trusted account
 * buys a protection and gives one to a mutual follow, buys a swap ahead and
 * gives another from its card, repairs a streak on /missions and swaps a
 * mission with the swap it held, each paid in the right mineral once.
 */

async function dismissConsent(page: Page) {
  await page
    .getByRole("button", {
      name: /Continue with necessary|Continuar com necessários/,
    })
    .click({ timeout: 3_000 })
    .catch(() => {});
}

async function balance(context: BrowserContext) {
  const answer = await context.request.get("/api/v1/shop");
  expect(answer.status(), await answer.text()).toBe(200);
  const { data } = await answer.json();
  return Object.fromEntries(
    (data.balance as { mineral: string; amount: number }[]).map((row) => [
      row.mineral,
      row.amount,
    ]),
  );
}

async function seedBuyer(buyer: TestAccount, friend: TestAccount) {
  await fixtureQuery(
    buyer,
    "update public.profiles set created_at = now() - interval '30 days' where id = $1",
    [buyer.id],
  );
  await fixtureQuery(
    buyer,
    `insert into public.mineral_grants (profile_id, level, mineral)
     select $1, i, (case when i <= 8 then 'COPPER' else 'GOLD' end)::public."MineralKind"
       from generate_series(2, 10) as i`,
    [buyer.id],
  );
  // Three days done, then yesterday missed: a broken streak of 3 that can
  // still be repaired today.
  await fixtureQuery(
    buyer,
    `insert into public.mission_days (profile_id, day, done, complete)
     select $1, (now() at time zone 'America/Sao_Paulo')::date - n, 1, false
       from generate_series(2, 4) as n`,
    [buyer.id],
  );
  await fixtureQuery(
    buyer,
    "insert into public.follows (follower_id, following_id) values ($1, $2), ($2, $1)",
    [buyer.id, friend.id],
  );
}

test("a visitor reads the shop and is asked to sign in", async ({ page }) => {
  await page.goto("/en/shop");
  await dismissConsent(page);
  // The three consumables and the eight frames (0164).
  await expect(page.locator("[data-shop-item]")).toHaveCount(11);
  await expect(page.locator("[data-shop-featured]")).toBeVisible();
  await expect(
    page.getByText("Sign in to buy with your minerals"),
  ).toBeVisible();
  await expect(page.locator("[data-shop-holding]")).toHaveCount(0);
  await expect(page.locator("[data-shop-item] [data-shop-action]")).toHaveCount(
    0,
  );
  await page.locator('[data-shop-card="streak-protection"]').click();
  const details = page.locator('[data-shop-details="streak-protection"]');
  await expect(details.locator("[data-shop-preview]")).toBeVisible();
  await expect(details.locator("[data-shop-action]")).toHaveCount(0);
  await expect(
    details.getByRole("link", { name: "Sign in to buy" }),
  ).toBeVisible();
  await page.goto("/en/shop/inventory");
  await expect(page).toHaveURL(/\/en\/login\?next=\/en\/shop\/inventory/);
});

test("a trusted account buys, gives, swaps and repairs, each in its mineral", async ({
  page,
  context,
  browser,
}) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(120_000);
  const buyer = await createAccount("shopbuyer");
  const friend = await createAccount("shopfriend");
  try {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await seedBuyer(buyer, friend);
    await signIn(context, buyer);
    expect(await balance(context)).toMatchObject({ COPPER: 7, GOLD: 2 });

    await page.goto("/en/shop");
    await dismissConsent(page);
    const card = page.locator('[data-shop-item="streak-protection"]');
    const details = page.locator('[data-shop-details="streak-protection"]');
    await card.locator("[data-shop-card]").click();
    await details.locator('[data-shop-action="self"]').click();
    const buy = page.locator('[data-shop-dialog="self"]');
    await expect(buy).toContainText("Buy Extra protection");
    await buy.locator("[data-shop-confirm]").click();
    await expect(buy.getByRole("status")).toContainText(
      "The protection is held",
    );
    await buy.getByRole("button", { name: "Close" }).last().click();
    await expect(buy).toHaveCount(0);
    await expect(details.locator('[data-shop-action="self"]')).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(details).toHaveCount(0);
    await expect(card).toContainText("1 of 1");
    await expect(page.locator("[data-shop-holding]")).toContainText(
      "1 of 1 bought protection",
    );
    expect(await balance(context)).toMatchObject({ COPPER: 5, GOLD: 2 });

    await card.locator("[data-shop-card]").click();
    await details.locator('[data-shop-action="gift"]').click();
    const gift = page.locator('[data-shop-dialog="gift"]');
    await gift.locator('input[name="gift_to"]').fill("@" + friend.username);
    await gift.locator("[data-shop-confirm]").click();
    await expect(gift.getByRole("status")).toContainText(
      "Gift delivered to @" + friend.username,
    );
    expect(await balance(context)).toMatchObject({ COPPER: 3, GOLD: 2 });

    await page.goto("/en/shop");
    await page.locator("[data-shop-header-inventory]").click();
    await expect(page).toHaveURL(/\/en\/shop\/inventory$/);
    await expect(page.locator("[data-inventory-entry]")).toHaveCount(2);
    await expect(
      page.locator('[data-inventory-holding="bought"]'),
    ).toContainText("1/1");
    await page.goto("/en/shop/inventory?state=gift_sent");
    await expect(page.locator("[data-inventory-entry]")).toHaveCount(1);
    await expect(page.locator("[data-inventory-entry]")).toContainText(
      "For @" + friend.username,
    );
    await page.locator('[data-inventory-category="repairs"]').click();
    await expect(page).toHaveURL(/category=repairs/);
    await expect(page.getByText("You have not given a gift yet")).toBeVisible();

    // A swap bought ahead is held, and another goes to the friend from its
    // card, without opening the details.
    await page.goto("/en/shop");
    const swapCard = page.locator('[data-shop-item="mission-reroll"]');
    const swapDetails = page.locator('[data-shop-details="mission-reroll"]');
    await swapCard.locator("[data-shop-card]").click();
    await swapDetails.locator('[data-shop-action="self"]').click();
    await buy.locator("[data-shop-confirm]").click();
    await expect(buy.getByRole("status")).toContainText("The swap is held");
    await buy.getByRole("button", { name: "Close" }).last().click();
    await page.keyboard.press("Escape");
    await expect(swapDetails).toHaveCount(0);
    await expect(swapCard).toContainText("1 of 5");
    await expect(
      page.locator('[data-shop-holding-item="mission-reroll"]'),
    ).toContainText("1 of 5 swaps held");
    await swapCard.locator('[data-shop-action="gift"]').click();
    const giveSwap = page.locator('[data-shop-dialog="gift"]');
    await giveSwap.locator('input[name="gift_to"]').fill("@" + friend.username);
    await giveSwap.locator("[data-shop-confirm]").click();
    await expect(giveSwap.getByRole("status")).toContainText(
      "Gift delivered to @" + friend.username,
    );
    expect(await balance(context)).toMatchObject({ COPPER: 1, GOLD: 2 });

    await page.goto("/en/missions");
    await dismissConsent(page);
    const repair = page.locator('[data-mission-repair="ready"]');
    await expect(repair).toBeVisible();
    await repair.locator("[data-mission-repair-button]").click();
    await page.locator("[data-mission-confirm]").click();
    await expect(page.locator("[data-mission-repair]")).toHaveCount(0);
    const after = await context.request.get("/api/v1/missions");
    const { data: missions } = await after.json();
    expect(missions.streak.current).toBe(3);

    const swap = page.locator("[data-mission-reroll]").first();
    await expect(swap.locator("[data-mission-reroll-held]")).toHaveText("1");
    await swap.click();
    await expect(page.locator("[data-mission-held]")).toContainText(
      "You hold 1 swap",
    );
    await page.locator("[data-mission-confirm]").click();
    await expect(page.getByText("Swapped today")).toBeVisible();
    await expect(page.locator("[data-mission-reroll]")).toHaveCount(0);
    expect(await balance(context)).toMatchObject({ COPPER: 1, GOLD: 1 });
    await page.goto("/en/shop/inventory?state=used");
    await expect(page.locator("[data-inventory-entry]")).toHaveCount(2);
    await expect(
      page.locator('[data-inventory-entry="streak-repair"]'),
    ).toContainText("Repaired the 3-day streak");
    expect(errors).toEqual([]);

    const theirs = await browser.newContext();
    try {
      await signIn(theirs, friend);
      const inbox = await theirs.request.get("/api/v1/notifications");
      const notices = (await inbox.json()).data.filter(
        (row: { kind: string }) => row.kind === "shop_gift",
      );
      expect(
        notices.map((row: { gift_item: string }) => row.gift_item).sort(),
      ).toEqual(["mission-reroll", "streak-protection"]);
      for (const notice of notices)
        expect(notice).toMatchObject({
          path: "missions",
          actor: { username: buyer.username },
        });
      const held = await theirs.request.get(
        "/api/v1/shop/inventory?state=gift_received",
      );
      const { data: received } = await held.json();
      expect(received.entries).toHaveLength(2);
      for (const entry of received.entries)
        expect(entry).toMatchObject({
          source: "gift",
          state: "available",
          person: { username: buyer.username },
          paid: null,
        });
    } finally {
      await theirs.close();
    }
  } finally {
    await destroyAccount(buyer);
    await destroyAccount(friend);
  }
});
