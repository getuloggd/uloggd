import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  giveLibrary,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * Duplicating a list (2026-11-26): "Duplicar" in the "..." at the end of a
 * list's like and share row, for any signed-in reader who can see the
 * list. The copy is a private draft of the reader's own, named
 * "<name> (cópia)", and opens in its editor; a copy of somebody else's
 * list credits it under the author ("Baseada na lista de @fulano"), a copy
 * of one's own does not. The original is left as it was. The database's
 * rules for the copy are in tests/db/duplicate-list.test.mts and the API's
 * in api-v1.spec.ts; this is the page.
 */

const GAME = (number: number) => 900_000 + number;

type Board = {
  tierShape?: string;
  tiers: { id: string; label: string; color: string; position: number }[];
  items: { igdbId: number; tierId: string; position: number }[];
};

async function readBoard(request: APIRequestContext, listId: string) {
  const response = await request.get(`/api/v1/lists/${listId}/tiers`);
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()).data as Board;
}

/** The board's games row by row, top first, each row in its order. */
function rowsOf(board: Board) {
  return [...board.tiers]
    .sort((a, b) => a.position - b.position)
    .map((tier) =>
      board.items
        .filter((item) => item.tierId === tier.id)
        .sort((a, b) => a.position - b.position)
        .map((item) => item.igdbId - 900_000),
    );
}

/** Saves the rows given (game numbers, top first) through the API. */
async function saveRows(
  request: APIRequestContext,
  listId: string,
  board: Board,
  rows: number[][],
) {
  const saved = await request.put(`/api/v1/lists/${listId}/tiers`, {
    data: {
      tiers: board.tiers.map(({ id, label, color, position }) => ({
        id,
        label,
        color,
        position,
      })),
      items: rows.flatMap((games, row) =>
        games.map((game, position) => ({
          tier_id: board.tiers[row].id,
          igdb_id: GAME(game),
          game_slug: `e2e-game-${game}`,
          position,
        })),
      ),
    },
  });
  expect(saved.status(), await saved.text()).toBeLessThan(300);
}

/** A public list made through the API as `request`'s account. */
async function makeList(
  request: APIRequestContext,
  data: Record<string, unknown>,
) {
  const made = await request.post("/api/v1/lists", { data });
  expect(made.status(), await made.text()).toBe(201);
  return (await made.json()).data as { id: string; public_id: string };
}

async function readList(request: APIRequestContext, id: string) {
  const response = await request.get(`/api/v1/lists/${id}`);
  return {
    status: response.status(),
    data: response.ok() ? (await response.json()).data : null,
  };
}

async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

/**
 * Duplicates the list open on `page` from its "..." and waits for the
 * copy's editor; answers the copy's public id.
 */
async function duplicateFromMenu(page: Page, original: string) {
  await page.locator("[data-list-more]").click();
  await page.getByRole("menuitem", { name: "Duplicar" }).click();
  const dialog = page.locator("[data-list-duplicate-dialog]");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("rascunho");
  await dialog.getByRole("button", { name: "Duplicar" }).click();
  await page.waitForURL(
    (url) =>
      /^\/pt-BR\/lists\/[^/]+$/.test(url.pathname) &&
      url.searchParams.get("edit") === "1" &&
      !url.pathname.endsWith(`/${original}`),
    { timeout: 30_000 },
  );
  return new URL(page.url()).pathname.split("/").at(-1)!;
}

test.describe("duplicating a list", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
  });

  test("somebody else's tier list becomes a private draft of the reader's, credited, the original unchanged", async ({
    browser,
  }) => {
    const owner = await createAccount("dupown");
    accounts.push(owner);
    const reader = await createAccount("dupread");
    accounts.push(reader);
    await giveLibrary(
      owner,
      [1, 2, 3, 4].map((game) => ({ game, status: "COMPLETED" as const })),
    );
    const ownerContext = await browser.newContext();
    const readerContext = await browser.newContext();
    try {
      await signIn(ownerContext, owner);
      const list = await makeList(ownerContext.request, {
        name: "Tier do e2e",
        description: "Os que mais joguei.",
        kind: "TIERLIST",
      });
      await saveRows(
        ownerContext.request,
        list.id,
        await readBoard(ownerContext.request, list.id),
        [[1, 2], [3], [4]],
      );
      const before = await readBoard(ownerContext.request, list.id);

      await signIn(readerContext, reader);
      const page = await readerContext.newPage();
      await page.goto(`/pt-BR/lists/${list.public_id}`);
      await dismissCookies(page);
      // The reader's menu: Duplicar, and the report the row used to hold.
      await page.locator("[data-list-more]").click();
      await expect(page.getByRole("menuitem")).toHaveText([
        "Duplicar",
        "Denunciar lista",
      ]);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);

      const copyId = await duplicateFromMenu(page, list.public_id);
      // The copy's page, in its editor, as a draft with its credit.
      await expect(page.locator("main h1").first()).toHaveText(
        "Tier do e2e (cópia)",
      );
      await expect(page.locator(".list-draft-bar")).toBeVisible();
      const credit = page.locator("[data-list-origin]");
      await expect(credit).toHaveText(`Baseada na lista de @${owner.username}`);
      await expect(credit).toHaveAttribute(
        "href",
        `/pt-BR/lists/${list.public_id}`,
      );

      // The copy as the API reads it: the reader's, private, a draft, with
      // the original's description, rows and games (none of them in the
      // reader's library, so kept as picks from the catalogue).
      const copy = await readList(readerContext.request, copyId);
      expect(copy.status).toBe(200);
      expect(copy.data).toMatchObject({
        name: "Tier do e2e (cópia)",
        description: "Os que mais joguei.",
        kind: "TIERLIST",
        profile_id: reader.id,
        draft: true,
        visibility: "PRIVATE",
        duplicated_from: {
          public_id: list.public_id,
          name: "Tier do e2e",
          owner: { username: owner.username },
        },
      });
      const copied = await readBoard(readerContext.request, copy.data.id);
      expect(copied.tiers.map((tier) => tier.label)).toEqual(
        before.tiers.map((tier) => tier.label),
      );
      expect(rowsOf(copied)).toEqual(rowsOf(before));

      // The original: as it was, and the copy is nobody else's to see.
      const original = await readList(ownerContext.request, list.public_id);
      expect(original.data).toMatchObject({
        name: "Tier do e2e",
        draft: false,
        visibility: "PUBLIC",
        profile_id: owner.id,
      });
      expect(original.data.duplicated_from ?? null).toBeNull();
      expect(rowsOf(await readBoard(ownerContext.request, list.id))).toEqual(
        rowsOf(before),
      );
      expect((await readList(ownerContext.request, copyId)).status).toBe(404);
    } finally {
      await ownerContext.close();
      await readerContext.close();
    }
  });

  test("one's own bingo card keeps its cells and credits nothing", async ({
    browser,
  }) => {
    const owner = await createAccount("dupbingo");
    accounts.push(owner);
    const context = await browser.newContext();
    try {
      await signIn(context, owner);
      const card = await makeList(context.request, {
        name: "Bingo do e2e",
        kind: "BINGO",
      });
      for (const [game, cell] of [
        [1, 0],
        [2, 13],
        [3, 24],
      ]) {
        const added = await context.request.post(
          `/api/v1/lists/${card.id}/items`,
          {
            data: {
              igdb_id: GAME(game),
              game_slug: `e2e-game-${game}`,
              cell,
            },
          },
        );
        expect(added.status(), await added.text()).toBe(201);
      }
      const page = await context.newPage();
      await page.goto(`/pt-BR/lists/${card.public_id}`);
      await dismissCookies(page);
      // The owner's menu has no report: nobody reports their own list.
      await page.locator("[data-list-more]").click();
      await expect(page.getByRole("menuitem")).toHaveText(["Duplicar"]);
      await page.keyboard.press("Escape");

      const copyId = await duplicateFromMenu(page, card.public_id);
      await expect(page.locator("main h1").first()).toHaveText(
        "Bingo do e2e (cópia)",
      );
      await expect(page.locator("[data-bingo-editor]")).toBeVisible();
      await expect(page.locator(".list-draft-bar")).toBeVisible();
      await expect(page.locator("[data-list-origin]")).toHaveCount(0);

      const copy = await readList(context.request, copyId);
      expect(copy.data).toMatchObject({
        kind: "BINGO",
        draft: true,
        visibility: "PRIVATE",
      });
      expect(copy.data.duplicated_from ?? null).toBeNull();
      const cells = (items: { igdb_id: number; cell: number }[]) =>
        Object.fromEntries(
          items.map((item) => [item.cell, item.igdb_id - 900_000]),
        );
      expect(cells(copy.data.items)).toEqual({ 0: 1, 13: 2, 24: 3 });
      const original = await readList(context.request, card.public_id);
      expect(cells(original.data.items)).toEqual({ 0: 1, 13: 2, 24: 3 });
      expect(original.data.name).toBe("Bingo do e2e");
    } finally {
      await context.close();
    }
  });

  test("a pyramid is copied as a pyramid, row by row", async ({ browser }) => {
    const owner = await createAccount("duppyr");
    accounts.push(owner);
    const reader = await createAccount("duppyrrd");
    accounts.push(reader);
    await giveLibrary(
      owner,
      [1, 2, 3, 4].map((game) => ({ game, status: "COMPLETED" as const })),
    );
    const ownerContext = await browser.newContext();
    const readerContext = await browser.newContext();
    try {
      await signIn(ownerContext, owner);
      const pyramid = await makeList(ownerContext.request, {
        name: "Pirâmide do e2e",
        kind: "TIERLIST",
        tier_shape: "PYRAMID",
      });
      await saveRows(
        ownerContext.request,
        pyramid.id,
        await readBoard(ownerContext.request, pyramid.id),
        [[1], [2, 3], [4]],
      );
      const before = await readBoard(ownerContext.request, pyramid.id);

      await signIn(readerContext, reader);
      const page = await readerContext.newPage();
      await page.goto(`/pt-BR/lists/${pyramid.public_id}`);
      await dismissCookies(page);
      const copyId = await duplicateFromMenu(page, pyramid.public_id);
      await expect(page.locator("main h1").first()).toHaveText(
        "Pirâmide do e2e (cópia)",
      );
      await expect(page.locator("[data-list-origin]")).toBeVisible();

      const copy = await readList(readerContext.request, copyId);
      expect(copy.data).toMatchObject({
        kind: "TIERLIST",
        tier_shape: "PYRAMID",
        draft: true,
        visibility: "PRIVATE",
      });
      const copied = await readBoard(readerContext.request, copy.data.id);
      expect(copied.tiers).toHaveLength(5);
      expect(rowsOf(copied)).toEqual(rowsOf(before));
    } finally {
      await ownerContext.close();
      await readerContext.close();
    }
  });

  test("the like and share row stays one line on a phone with the more menu in it", async ({
    browser,
  }) => {
    const owner = await createAccount("duprow");
    accounts.push(owner);
    const reader = await createAccount("duprowrd");
    accounts.push(reader);
    const ownerContext = await browser.newContext();
    const readerContext = await browser.newContext();
    try {
      await signIn(ownerContext, owner);
      const list = await makeList(ownerContext.request, {
        name: "Linha do e2e",
        kind: "TIERLIST",
      });
      await signIn(readerContext, reader);
      const page = await readerContext.newPage();
      for (const lang of ["pt-BR", "es", "en"]) {
        for (const width of [320, 360, 390, 430]) {
          await page.setViewportSize({ width, height: 800 });
          await page.goto(`/${lang}/lists/${list.public_id}`);
          await dismissCookies(page);
          const row = page.locator(
            'main:not([aria-busy="true"]) > .list-detail-header .list-detail-social',
          );
          await expect(row.locator("[data-list-more]")).toBeVisible();
          // The widest the row gets: a like count of three figures (QA
          // measured 345.6px of 348 at 360px with one before the report
          // moved into the menu). Written into the count's figures, which
          // is all the width a real count adds.
          const layout = await row.evaluate((element) => {
            const count = element.querySelector(
              "[data-reaction='like'] > span[aria-hidden]",
            );
            if (count) count.textContent = "999";
            const box = element.getBoundingClientRect();
            const children = [...element.children]
              .map((child) => child.getBoundingClientRect())
              .filter((rect) => rect.width > 0);
            return {
              tops: children.map((rect) => Math.round(rect.top)),
              right: Math.max(...children.map((rect) => rect.right)),
              rowRight: box.right,
              scroll: element.scrollWidth - element.clientWidth,
              page:
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth,
            };
          });
          const label = `${lang} at ${width}px`;
          // One line: every button starts within a few pixels of the
          // others (a wrapped one would be a whole row, 40px, lower).
          expect(
            Math.max(...layout.tops) - Math.min(...layout.tops),
            label,
          ).toBeLessThanOrEqual(4);
          expect(layout.right, label).toBeLessThanOrEqual(layout.rowRight + 1);
          expect(layout.scroll, label).toBeLessThanOrEqual(0);
          expect(layout.page, label).toBeLessThanOrEqual(0);
        }
      }
    } finally {
      await ownerContext.close();
      await readerContext.close();
    }
  });
});
