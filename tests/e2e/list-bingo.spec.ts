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
  issueApiKey,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * A bingo card (`features/bingo`): its owner and a collaborator fill its
 * cells, only the owner moves games, and every reader marks their own card,
 * a signed-in reader's marks kept on their account and a visitor's in the
 * browser. The API's own rules are in api-v1.spec.ts; this is the page.
 */

/** A game of the E2E catalogue as the search answers it. */
function game(number: number) {
  return {
    id: 900_000 + number,
    slug: `e2e-game-${number}`,
    name: `E2E Game ${String(number).padStart(2, "0")}`,
    coverUrl: `/api/e2e/cover/${900_000 + number}`,
    fallbackCoverUrl: "/logo.jpg",
    releaseTimestamp: null,
  };
}

/** The catalogue search answers the first eight games, whatever is typed. */
async function catalogue(page: Page) {
  await page.route("**/api/igdb/search?**", (route) =>
    route.fulfill({
      json: {
        results: [1, 2, 3, 4, 5, 6, 7, 8].map(game),
        people: [],
      },
    }),
  );
}

async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/**
 * A public card made through the API, with these games in these cells
 * (`[game, cell]`).
 */
async function seedCard(
  request: APIRequestContext,
  owner: TestAccount,
  name: string,
  games: [number, number][],
) {
  const key = await issueApiKey(owner, ["lists.read", "lists.write"]);
  const headers = bearer(key.token);
  const made = await request.post("/api/v1/lists", {
    headers,
    data: { name, kind: "BINGO" },
  });
  expect(made.status(), await made.text()).toBe(201);
  const card = (await made.json()).data as { id: string; public_id: string };
  for (const [number, cell] of games) {
    const added = await request.post(`/api/v1/lists/${card.id}/items`, {
      headers,
      data: {
        igdb_id: 900_000 + number,
        game_slug: `e2e-game-${number}`,
        cell,
      },
    });
    expect(added.status(), await added.text()).toBe(201);
  }
  return { ...card, headers };
}

/** The card's games by cell, as the API reads them. */
async function cellsOf(
  request: APIRequestContext,
  card: { public_id: string; headers?: Record<string, string> },
) {
  const read = await request.get(`/api/v1/lists/${card.public_id}`, {
    headers: card.headers,
  });
  expect(read.status()).toBe(200);
  const items = (await read.json()).data.items as {
    igdb_id: number;
    cell: number;
  }[];
  return Object.fromEntries(
    items.map((item) => [item.cell, item.igdb_id - 900_000]),
  );
}

test.describe("bingo card", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
  });

  test("the owner fills cells and moves games; a collaborator adds and cannot move", async ({
    browser,
    request,
  }, testInfo) => {
    const owner = await createAccount("bingoown");
    accounts.push(owner);
    const friend = await createAccount("bingofri");
    accounts.push(friend);
    const card = await seedCard(request, owner, "Bingo do e2e", []);
    const invited = await request.post(
      `/api/v1/lists/${card.id}/collaborators`,
      { headers: card.headers, data: { username: friend.username } },
    );
    expect(invited.status(), await invited.text()).toBe(201);

    const ownerContext = await browser.newContext();
    try {
      await signIn(ownerContext, owner);
      const page = await ownerContext.newPage();
      await catalogue(page);
      await page.goto(`/pt-BR/lists/${card.public_id}?edit=1`);
      await dismissCookies(page);
      const editor = page.locator("[data-bingo-editor]");
      await expect(editor).toBeVisible();
      const cell = (index: number) =>
        editor.locator(`[data-bingo-cell="${index}"]`);

      // Into the cell pressed: the second row's first.
      await cell(5).click();
      const one = page.getByRole("dialog", { name: "Adicionar jogo" });
      await one
        .getByRole("searchbox", { name: "Buscar jogos para a cartela" })
        .fill("E2E");
      await one
        .getByRole("button", { name: "Adicionar E2E Game 01", exact: true })
        .click();
      await expect(one).toBeHidden();
      await expect(cell(5)).toHaveAccessibleName(/^E2E Game 01 /);

      // Into the first free cells, one after another, the dialog staying.
      await editor
        .getByRole("button", { name: "Adicionar jogos", exact: true })
        .click();
      const many = page.getByRole("dialog", { name: "Adicionar jogos" });
      await many
        .getByRole("searchbox", { name: "Buscar jogos para a cartela" })
        .fill("E2E");
      // The dialog is modal, so the card behind it is out of the
      // accessibility tree until it closes: its cells' labels are read.
      await many
        .getByRole("button", { name: "Adicionar E2E Game 02", exact: true })
        .click();
      await expect(cell(0)).toHaveAttribute("aria-label", /^E2E Game 02 /);
      await many
        .getByRole("button", { name: "Adicionar E2E Game 03", exact: true })
        .click();
      await expect(cell(1)).toHaveAttribute("aria-label", /^E2E Game 03 /);
      // A game on the card cannot be chosen again.
      await expect(
        many.getByRole("button", { name: "E2E Game 01, já na cartela" }),
      ).toBeDisabled();
      await many.getByRole("button", { name: "Concluído" }).click();
      await expect(many).toBeHidden();
      await expect
        .poll(() => cellsOf(request, card))
        .toEqual({ 0: 2, 1: 3, 5: 1 });

      // Moved by pressing it and then the cell it goes to: onto a game, the
      // two swap.
      await cell(5).click();
      await expect(cell(5)).toHaveAttribute("aria-pressed", "true");
      await expect(editor.getByRole("status").first()).toContainText(
        "Toque em outra casa para mover E2E Game 01.",
      );
      await cell(0).click();
      await expect(cell(0)).toHaveAccessibleName(/^E2E Game 01 /);
      await expect(cell(5)).toHaveAccessibleName(/^E2E Game 02 /);
      await expect
        .poll(() => cellsOf(request, card))
        .toEqual({ 0: 1, 1: 3, 5: 2 });

      // With a mouse it can be dragged, onto an empty cell.
      if (!testInfo.project.name.startsWith("mobile")) {
        await cell(1).scrollIntoViewIfNeeded();
        const from = (await cell(1).boundingBox())!;
        const to = (await cell(8).boundingBox())!;
        await page.mouse.move(
          from.x + from.width / 2,
          from.y + from.height / 2,
        );
        await page.mouse.down();
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
          steps: 12,
        });
        await page.mouse.up();
        await expect(cell(8)).toHaveAccessibleName(/^E2E Game 03 /);
        await expect(cell(1)).toHaveAccessibleName(/^Adicionar um jogo/);
        await expect
          .poll(() => cellsOf(request, card))
          .toEqual({ 0: 1, 5: 2, 8: 3 });
      }

      // As left, after a reload.
      await page.reload();
      await expect(cell(0)).toHaveAccessibleName(/^E2E Game 01 /);
      await expect(cell(5)).toHaveAccessibleName(/^E2E Game 02 /);
      await page.screenshot({
        path: `test-results/bingo-editor-${testInfo.project.name}.png`,
        fullPage: true,
      });
    } finally {
      await ownerContext.close();
    }

    const friendContext = await browser.newContext();
    try {
      await signIn(friendContext, friend);
      const page = await friendContext.newPage();
      await catalogue(page);
      await page.goto(`/pt-BR/lists/${card.public_id}?edit=1`);
      await dismissCookies(page);
      const editor = page.locator("[data-bingo-editor]");
      await expect(editor).toBeVisible();
      const cell = (index: number) =>
        editor.locator(`[data-bingo-cell="${index}"]`);
      // The owner's picks are pictures to a collaborator.
      await expect(cell(0)).toHaveAttribute("role", "img");
      await cell(2).click();
      const one = page.getByRole("dialog", { name: "Adicionar jogo" });
      await one
        .getByRole("searchbox", { name: "Buscar jogos para a cartela" })
        .fill("E2E");
      await one
        .getByRole("button", { name: "Adicionar E2E Game 04", exact: true })
        .click();
      await expect(cell(2)).toHaveAccessibleName(/^E2E Game 04 /);
      await expect.poll(async () => (await cellsOf(request, card))[2]).toBe(4);
      // Their own pick is theirs to take off, and only to take off: a
      // second cell pressed does not move it.
      await cell(2).click();
      await expect(
        editor.getByRole("button", { name: "Remover E2E Game 04" }),
      ).toBeVisible();
      await editor.getByRole("button", { name: "Cancelar" }).click();
      await expect(cell(2)).toHaveAttribute("aria-pressed", "false");
    } finally {
      await friendContext.close();
    }
  });

  test("a reader marks their own card, keeps it, and downloads it", async ({
    browser,
    request,
  }) => {
    const owner = await createAccount("bingocard");
    accounts.push(owner);
    const reader = await createAccount("bingoread");
    accounts.push(reader);
    // The middle row is 10, 11, the free 12, 13 and 14.
    const card = await seedCard(request, owner, "Bingo do leitor", [
      [1, 10],
      [2, 11],
      [4, 13],
      [5, 14],
      [3, 0],
    ]);
    // Two played, one being played: "played" is what the list's played
    // count says it is.
    await giveLibrary(reader, [
      { game: 1, status: "COMPLETED" },
      { game: 2, status: "COMPLETED" },
      { game: 3, status: "PLAYING" },
    ]);

    const context = await browser.newContext();
    try {
      await signIn(context, reader);
      const page = await context.newPage();
      await page.goto(`/pt-BR/lists/${card.public_id}`);
      await dismissCookies(page);
      const marking = page.locator("[data-bingo-marking]");
      const count = marking.locator("[data-bingo-count]");
      const game = (number: number) =>
        marking.getByRole("button", {
          name: new RegExp(`^E2E Game ${String(number).padStart(2, "0")} `),
        });
      await expect(count).toContainText("0/24 marcados");
      await expect(game(1)).toHaveAttribute("aria-pressed", "false");

      await marking
        .getByRole("button", { name: "Marcar os que joguei" })
        .click();
      await expect(game(1)).toHaveAttribute("aria-pressed", "true");
      await expect(game(2)).toHaveAttribute("aria-pressed", "true");
      await expect(game(3)).toHaveAttribute("aria-pressed", "false");
      await expect(count).toContainText("2/24 marcados");
      await expect(
        marking.getByRole("button", { name: "Marcar os que joguei" }),
      ).toBeDisabled();

      // The rest of the middle row by hand: a line, with the free centre.
      await game(4).click();
      await expect(marking.locator("[data-bingo-win]")).toHaveCount(0);
      await game(5).click();
      await expect(marking.locator("[data-bingo-win]")).toHaveText("BINGO!");
      await expect(count).toContainText("4/24 marcados");
      await expect(marking.locator('[data-line="true"]')).toHaveCount(5);

      // Kept on the account, and drawn marked after a reload.
      const marks = async () =>
        (
          (await (
            await page.request.get(`/api/v1/lists/${card.public_id}`)
          ).json()) as { viewer_marks: string[] }
        ).viewer_marks.length;
      await expect.poll(marks).toBe(4);
      await page.reload();
      await expect(game(5)).toHaveAttribute("aria-pressed", "true");
      await expect(marking.locator("[data-bingo-win]")).toHaveText("BINGO!");

      // Nobody else's card: the owner's read has no marks.
      const ownerRead = await request.get(`/api/v1/lists/${card.public_id}`, {
        headers: card.headers,
      });
      expect((await ownerRead.json()).viewer_marks).toEqual([]);

      // A mark taken off undoes the line.
      await game(5).click();
      await expect(marking.locator("[data-bingo-win]")).toHaveCount(0);
      await expect.poll(marks).toBe(3);

      // The picture of the card, with this reader's marks.
      await page.locator("[data-board-download]").click();
      const dialog = page.getByRole("dialog", { name: "Bingo do leitor" });
      await expect(
        dialog.getByRole("img", { name: "Bingo do leitor" }),
      ).toBeVisible({
        timeout: 20_000,
      });
      const download = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Baixar imagem" }).click();
      expect((await download).suggestedFilename()).toBe("bingo-do-leitor.png");
      await page.screenshot({
        path: "test-results/bingo-download.png",
      });
    } finally {
      await context.close();
    }
  });

  test("a visitor's marks stay in their browser", async ({
    browser,
    request,
  }) => {
    const owner = await createAccount("bingovis");
    accounts.push(owner);
    const card = await seedCard(request, owner, "Bingo para visitantes", [
      [1, 0],
      [2, 1],
    ]);
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(`/pt-BR/lists/${card.public_id}`);
      await dismissCookies(page);
      const marking = page.locator("[data-bingo-marking]");
      await expect(
        marking.getByText("Suas marcações ficam só neste navegador."),
      ).toBeVisible();
      await expect(
        marking.getByRole("button", { name: "Marcar os que joguei" }),
      ).toHaveCount(0);
      const first = marking.getByRole("button", { name: /^E2E Game 01 / });
      await first.click();
      await expect(first).toHaveAttribute("aria-pressed", "true");
      await expect(marking.locator("[data-bingo-count]")).toContainText(
        "1/24 marcados",
      );
      // In this browser's storage, for this card.
      const stored = await page.evaluate(
        (id) => window.localStorage.getItem(`uloggd:bingo-marks:${id}`),
        card.id,
      );
      expect(JSON.parse(stored ?? "[]")).toHaveLength(1);
      await page.reload();
      await expect(first).toHaveAttribute("aria-pressed", "true");
    } finally {
      await context.close();
    }

    // Another browser has its own card.
    const other = await browser.newContext();
    try {
      const page = await other.newPage();
      await page.goto(`/pt-BR/lists/${card.public_id}`);
      await expect(
        page
          .locator("[data-bingo-marking]")
          .getByRole("button", { name: /^E2E Game 01 / }),
      ).toHaveAttribute("aria-pressed", "false");
    } finally {
      await other.close();
    }
  });
});
