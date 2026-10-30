import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";

test("list metadata and session width retain their layout, and no level shows", async ({
  page,
  context,
}) => {
  test.skip(!canSignIn, "needs a database fixture connection");
  test.setTimeout(120_000);
  const owner = await createAccount("layout");
  try {
    await signIn(context, owner);
    // Each kind of list draws its own header: a collection, a tier list, a
    // pyramid (a tier list of another shape) and a bingo card.
    for (const [kind, shape] of [
      ["COLLECTION", "ROWS"],
      ["TIERLIST", "ROWS"],
      ["TIERLIST", "PYRAMID"],
      ["BINGO", "ROWS"],
    ]) {
      const response = await context.request.post("/api/v1/lists", {
        data: {
          name: `No description ${kind} ${shape}`,
          kind,
          tier_shape: shape,
        },
      });
      expect(response.status(), await response.text()).toBe(201);
      const list = (await response.json()).data;
      await page.goto(`/pt-BR/lists/${list.public_id}`);
      // The route's loading skeleton draws this header in the same classes
      // and can outlive `load` by a few frames (React reveals streamed
      // content in batches), so measure the page's own header, not the
      // skeleton's. The page's copy can still be swapped once for the
      // client's, and a copy that left the document between finding it and
      // measuring it has no box: measure again rather than read a null.
      const header = page.locator(
        'main:not([aria-busy="true"]) > .list-detail-header:visible',
      );
      await expect(header.locator(".list-detail-meta")).toBeVisible();
      await expect(async () => {
        const author = await header
          .locator(".list-detail-author")
          .boundingBox();
        const meta = await header.locator(".list-detail-meta").boundingBox();
        expect(author && meta, "author and metadata boxes").toBeTruthy();
        expect(meta!.y).toBeGreaterThanOrEqual(author!.y + author!.height);
      }).toPass({ timeout: 10_000 });
    }
    const logged = await context.request.post("/api/v1/journal/entries", {
      data: {
        igdb_id: 900001,
        game_slug: "e2e-game-1",
        minutes: 15,
        played_on: "2026-01-01",
        note: "Session layout",
      },
    });
    expect(logged.status(), await logged.text()).toBe(201);
    const entry = (await logged.json()).data;
    await page.goto(`/pt-BR/entry/${entry.public_id || entry.id}`);
    // `:visible`, because while the page streams React holds the next copy
    // in a hidden segment for a moment before swapping it in, and the
    // skeleton's `main` carries the page's class too. The swap can land
    // between finding the page and measuring it, as with the lists above.
    await expect(page.locator(".diary-entry-card:visible")).toBeVisible();
    await expect(async () => {
      const main = await page
        .locator('main.diary-entry-page:not([aria-busy="true"]):visible')
        .boundingBox();
      const content = await page.locator(".platform-content").boundingBox();
      expect(main && content, "page and content boxes").toBeTruthy();
      expect(Math.abs(main!.width - content!.width)).toBeLessThan(2);
    }).toPass({ timeout: 10_000 });
    // The levels left the site (2026-10-21): the profile's name row, where
    // the badge and its dialog were, carries no level, and nothing offers
    // the XP breakdown it opened.
    await page.goto(`/pt-BR/u/${owner.username}`);
    await expect(page.locator(".profile-verified-title:visible")).toBeVisible();
    await expect(page.locator(".level-badge")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /ver detalhes de xp/i }),
    ).toHaveCount(0);
  } finally {
    await destroyAccount(owner);
  }
});
