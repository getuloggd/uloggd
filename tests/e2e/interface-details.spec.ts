import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";

test("list metadata, session width and level dialog retain their layout", async ({
  page,
  context,
}, info) => {
  test.skip(!canSignIn, "needs a database fixture connection");
  test.setTimeout(120_000);
  const owner = await createAccount("layout");
  try {
    await signIn(context, owner);
    for (const kind of ["COLLECTION", "TIERLIST"]) {
      const response = await context.request.post("/api/v1/lists", {
        data: { name: `No description ${kind}`, kind },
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
    await page.goto(`/pt-BR/u/${owner.username}`);
    const badge = page.locator(".profile-verified-title .level-badge:visible");
    await badge.click();
    const dialog = page.locator(".level-dialog");
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((el) => getComputedStyle(el).textAlign)).toBe(
      "left",
    );
    await expect
      .poll(
        async () =>
          (await dialog.locator(".level-dialog-ring").boundingBox())!.width,
      )
      .toBeCloseTo(56, 1);
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(
      page.viewportSize()!.width + 1,
    );
    await page.screenshot({
      path: `test-results/level-${info.project.name}.png`,
    });
  } finally {
    await destroyAccount(owner);
  }
});
