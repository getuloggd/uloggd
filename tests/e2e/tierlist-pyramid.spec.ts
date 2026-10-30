import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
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
 * A pyramid tier list (`features/tierlists/pyramid.ts`, migration 0142):
 * five rows, the k-th from the top holding k games. In the editor a game
 * put into a full row pushes that row's last game down to the start of the
 * next, row after row, and a game pushed past the bottom goes back to the
 * pool; the database refuses a row over its places, and the editor says so.
 * Read, it is five centred rows of one to five places, the empty ones
 * drawn, within a phone's width.
 *
 * The editor's drags run on the desktop project, in a window tall enough to
 * hold the pyramid and the pool's first line at once, so a drag never has
 * to scroll; the reading runs on both.
 */

const GAME = (number: number) => 900_000 + number;

type Board = {
  tierShape?: string;
  tiers: {
    id: string;
    label: string;
    color: string;
    position: number;
    capacity: number | null;
  }[];
  items: { igdbId: number; tierId: string; position: number }[];
};

async function readBoard(request: APIRequestContext, listId: string) {
  const response = await request.get(`/api/v1/lists/${listId}/tiers`);
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()).data as Board;
}

/** The board's games row by row, top first, each row in its order. */
function rowsOf(board: Board) {
  return board.tiers.map((tier) =>
    board.items
      .filter((item) => item.tierId === tier.id)
      .sort((a, b) => a.position - b.position)
      .map((item) => item.igdbId),
  );
}

/** Saves the rows given (game numbers, top first) through the API. */
async function saveRows(
  request: APIRequestContext,
  listId: string,
  board: Board,
  rows: number[][],
) {
  return request.put(`/api/v1/lists/${listId}/tiers`, {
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
}

async function makePyramid(page: Page, owner: TestAccount, games: number) {
  await giveLibrary(
    owner,
    Array.from({ length: games }, (_, index) => ({
      game: index + 1,
      status: "COMPLETED" as const,
    })),
  );
  await signIn(page.context(), owner);
  const made = await page.request.post("/api/v1/lists", {
    data: {
      name: "Pirâmide " + owner.username,
      kind: "TIERLIST",
      tier_shape: "PYRAMID",
    },
  });
  expect(made.status(), await made.text()).toBe(201);
  const list = (await made.json()).data as { id: string; public_id: string };
  return list;
}

async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

/**
 * Holds `source` and lets go over `target`, at its start (before its first
 * game) or its middle; `whileHeld` runs over the target before letting go.
 */
async function drag(
  page: Page,
  source: Locator,
  target: Locator,
  {
    at = "middle",
    whileHeld,
  }: { at?: "start" | "middle"; whileHeld?: () => Promise<void> } = {},
) {
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  expect(from).not.toBeNull();
  expect(to).not.toBeNull();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    at === "start" ? to!.x + 4 : to!.x + to!.width / 2,
    to!.y + to!.height / 2,
    { steps: 12 },
  );
  if (whileHeld) await whileHeld();
  await page.mouse.up();
}

test.describe("pyramid tier lists", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  test("the editor fills the pyramid, pushing a full row's last game down", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("pyramid");
    try {
      const list = await makePyramid(page, owner, 4);
      const born = await readBoard(page.request, list.id);
      expect(born.tierShape).toBe("PYRAMID");
      expect(born.tiers.map((tier) => tier.label)).toEqual([
        "S",
        "A",
        "B",
        "C",
        "D",
      ]);
      expect(born.tiers.map((tier) => tier.capacity)).toEqual([1, 2, 3, 4, 5]);

      await page.setViewportSize({ width: 1280, height: 1700 });
      await page.goto(`/pt-BR/lists/${list.public_id}?edit=1`);
      await dismissCookies(page);
      const rows = page.locator("[data-pyramid] [data-tier-row]");
      await expect(rows).toHaveCount(5, { timeout: 25_000 });
      for (let row = 0; row < 5; row += 1) {
        await expect(rows.nth(row)).toHaveAttribute(
          "data-capacity",
          String(row + 1),
        );
        await expect(rows.nth(row).locator("[data-slot]")).toHaveCount(row + 1);
      }
      // The five rows are the pyramid: no row is added, removed, moved or
      // sorted; each keeps its name and colour to edit.
      const editor = page.locator(".tierlist-editor");
      await expect(
        editor.getByRole("button", { name: "Nova tier" }),
      ).toHaveCount(0);
      for (const name of ["Mover tier", "Ordenar tier", "Excluir tier"])
        await expect(editor.getByRole("button", { name })).toHaveCount(0);
      await expect(
        editor.getByRole("button", { name: "Editar tier", exact: true }),
      ).toHaveCount(5);

      const pool = page.locator('[data-zone="pool"]');
      const cover = (game: number) => `[data-cover="${GAME(game)}"]`;
      const top = rows.nth(0);
      const second = rows.nth(1);

      // Into the empty top row's place.
      await drag(page, pool.locator(cover(1)), top.locator("[data-slot]"));
      await expect(top.locator(cover(1))).toHaveCount(1);
      await expect(top).toContainText("1/1");

      // Onto the full top row: the new game takes it, the old goes down.
      await drag(page, pool.locator(cover(2)), top.locator(cover(1)), {
        at: "start",
        // While it is held there, the game about to go down fades.
        whileHeld: () =>
          expect(top.locator(cover(1))).toHaveAttribute("data-pushed"),
      });
      await expect(top.locator(cover(2))).toHaveCount(1);
      await expect(second.locator(cover(1))).toHaveCount(1);
      await expect(second).toContainText("1/2");

      // Again: the pushed game starts the row below, ahead of what was there.
      await drag(page, pool.locator(cover(3)), top.locator(cover(2)), {
        at: "start",
      });
      await expect
        .poll(() =>
          second
            .locator("[data-cover]")
            .evaluateAll((covers) =>
              covers.map((one) => one.getAttribute("data-cover")),
            ),
        )
        .toEqual([String(GAME(2)), String(GAME(1))]);
      await expect(top.locator(cover(3))).toHaveCount(1);
      await expect(page.getByText("Tudo salvo", { exact: true })).toBeVisible({
        timeout: 15_000,
      });
      await expect
        .poll(async () => rowsOf(await readBoard(page.request, list.id)))
        .toEqual([[GAME(3)], [GAME(2), GAME(1)], [], [], []]);
    } finally {
      await destroyAccount(owner);
    }
  });

  test("a game pushed past the bottom row goes back to the pool", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("pyrfull");
    try {
      const list = await makePyramid(page, owner, 16);
      const board = await readBoard(page.request, list.id);
      const full = [
        [1],
        [2, 3],
        [4, 5, 6],
        [7, 8, 9, 10],
        [11, 12, 13, 14, 15],
      ];
      const seeded = await saveRows(page.request, list.id, board, full);
      expect(seeded.status(), await seeded.text()).toBe(200);

      await page.setViewportSize({ width: 1280, height: 1700 });
      await page.goto(`/pt-BR/lists/${list.public_id}?edit=1`);
      await dismissCookies(page);
      const rows = page.locator("[data-pyramid] [data-tier-row]");
      await expect(rows).toHaveCount(5, { timeout: 25_000 });
      // A full pyramid has no empty place.
      await expect(page.locator("[data-pyramid] [data-slot]")).toHaveCount(0);
      const pool = page.locator('[data-zone="pool"]');
      const cover = (game: number) => `[data-cover="${GAME(game)}"]`;

      await drag(page, pool.locator(cover(16)), rows.nth(0).locator(cover(1)), {
        at: "start",
      });
      await expect(rows.nth(0).locator(cover(16))).toHaveCount(1);
      // Every row's last went down one, and the bottom's last to the pool.
      await expect(rows.nth(4).locator(cover(15))).toHaveCount(0);
      await expect(pool.locator(cover(15))).toHaveCount(1);
      await expect(rows.nth(4).locator(cover(10))).toHaveCount(1);
      await expect(page.getByText("Tudo salvo", { exact: true })).toBeVisible({
        timeout: 15_000,
      });
      await expect
        .poll(async () => rowsOf(await readBoard(page.request, list.id)))
        .toEqual(
          [[16], [1, 2], [3, 4, 5], [6, 7, 8, 9], [10, 11, 12, 13, 14]].map(
            (row) => row.map(GAME),
          ),
        );
    } finally {
      await destroyAccount(owner);
    }
  });

  test("a row over its places is refused, and the editor says why", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("pyrrefuse");
    try {
      const list = await makePyramid(page, owner, 3);
      const board = await readBoard(page.request, list.id);
      // Straight to the API: two games in the top row's one place.
      const refused = await saveRows(page.request, list.id, board, [[1, 2]]);
      expect(refused.status()).toBe(400);
      const failure = (await refused.json()).error;
      expect(failure.reason).toBe("pyramid_row_full");
      expect(failure.field).toBe("items");
      // Nothing of it was written.
      expect(rowsOf(await readBoard(page.request, list.id))).toEqual([
        [],
        [],
        [],
        [],
        [],
      ]);

      // The editor never sends one, so the refusal is played back to it.
      await page.route(/\/api\/v1\/lists\/[^/]+\/tiers$/, (route) =>
        route.request().method() === "PUT"
          ? route.fulfill({ status: 400, json: { error: failure } })
          : route.fallback(),
      );
      await page.setViewportSize({ width: 1280, height: 1700 });
      await page.goto(`/pt-BR/lists/${list.public_id}?edit=1`);
      await dismissCookies(page);
      const rows = page.locator("[data-pyramid] [data-tier-row]");
      await expect(rows).toHaveCount(5, { timeout: 25_000 });
      await drag(
        page,
        page.locator(`[data-zone="pool"] [data-cover="${GAME(1)}"]`),
        rows.nth(0).locator("[data-slot]"),
      );
      await expect(
        page.getByRole("alert").filter({
          hasText:
            "Não foi possível salvar a pirâmide: uma fileira passou do número de lugares.",
        }),
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        page.getByRole("button", { name: "Tentar de novo" }),
      ).toBeVisible();
    } finally {
      await destroyAccount(owner);
    }
  });

  test("read, a pyramid is five centred rows within a phone's width, and fills a desktop's covers", async ({
    page,
    browser,
    baseURL,
  }) => {
    const owner = await createAccount("pyrread");
    try {
      const list = await makePyramid(page, owner, 7);
      const board = await readBoard(page.request, list.id);
      const saved = await saveRows(page.request, list.id, board, [
        [1],
        [2],
        [],
        [],
        [3, 4, 5, 6, 7],
      ]);
      expect(saved.status(), await saved.text()).toBe(200);

      // A reader signed out, on a 390px phone.
      const context = await browser.newContext({
        baseURL,
        viewport: { width: 390, height: 844 },
      });
      try {
        const reader = await context.newPage();
        await reader.goto(`/pt-BR/lists/${list.public_id}`);
        await dismissCookies(reader);
        const pyramid = reader.locator("[data-pyramid]:not([aria-busy])");
        await expect(pyramid).toBeVisible({ timeout: 25_000 });
        const rows = pyramid.locator("[data-capacity]");
        await expect(rows).toHaveCount(5);
        const filled = [1, 1, 0, 0, 5];
        for (let row = 0; row < 5; row += 1) {
          const places = row + 1;
          await expect(rows.nth(row)).toHaveAttribute(
            "data-capacity",
            String(places),
          );
          await expect(rows.nth(row).locator("img")).toHaveCount(filled[row]);
          await expect(
            rows.nth(row).locator('[class*="border-dashed"]'),
          ).toHaveCount(places - filled[row]);
          await expect(rows.nth(row)).toContainText(`${filled[row]}/${places}`);
        }
        // Centred, each row wider than the one above, none past the page.
        const boxes = await rows.evaluateAll((elements) =>
          elements.map((element) => {
            const box = element.getBoundingClientRect();
            return { left: box.left, right: box.right, width: box.width };
          }),
        );
        const frame = await pyramid.boundingBox();
        const middle = frame!.x + frame!.width / 2;
        boxes.forEach((box, index) => {
          expect(Math.abs((box.left + box.right) / 2 - middle)).toBeLessThan(
            1.5,
          );
          if (index) expect(box.width).toBeGreaterThan(boxes[index - 1].width);
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(390);
        });
        expect(
          await reader.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
        // The bottom row's covers, about 55px wide on a 390px phone.
        const phoneCover = await rows
          .nth(4)
          .locator("img")
          .first()
          .boundingBox();
        expect(phoneCover!.width).toBeGreaterThan(50);
        expect(phoneCover!.width).toBeLessThan(60);
        expect(phoneCover!.height / phoneCover!.width).toBeCloseTo(4 / 3, 1);

        // On a desktop the covers are the board's, 84 by 112.
        await reader.setViewportSize({ width: 1440, height: 900 });
        await expect
          .poll(
            async () =>
              (await rows.nth(4).locator("img").first().boundingBox())?.width,
          )
          .toBeCloseTo(84, 0);
      } finally {
        await context.close();
      }
    } finally {
      await destroyAccount(owner);
    }
  });
});
