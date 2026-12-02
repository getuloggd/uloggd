import { expect, test, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * Folders: headings over somebody's own lists, in a file browser.
 *
 * Thirty lists is a grid you scroll. A hundred is a filing problem, and the
 * filters beside them cannot solve it: they ask what a list is, never what it
 * is for. A folder is the owner's own answer to the second question, and
 * nothing else: it carries no visibility, and deleting one does not delete
 * the lists that were in it.
 *
 * Since 2026-12-01 the shelf is a file manager (the owner's reference is
 * Square Cloud's): the path ("Todas as listas > Séries"), the toolbar with
 * "Nova pasta", the folders as cards, then what the open place holds. The
 * root holds the folders and the lists in none of them.
 */

/** The folder cards, by the name the grid is given. */
const folderGrid = (page: Page) => page.getByRole("list", { name: "Pastas" });
const folderCard = (page: Page, name: string) =>
  folderGrid(page).locator("[data-browser-folder]", { hasText: name });
/** Where the browser is: the path's last crumb. */
const here = (page: Page) =>
  page
    .getByRole("navigation", { name: "Caminho" })
    .locator('[aria-current="page"]');
const cardsOf = (page: Page) =>
  page.locator(".lists-row .list-preview:visible");

/** "Nova pasta", named in its dialog. */
async function newFolder(page: Page, name: string) {
  await page.getByRole("button", { name: "Nova pasta", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Nova pasta" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Nome").fill(name);
  await dialog.getByRole("button", { name: "Criar" }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
}

test.describe("list folders", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(120_000);
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("making a folder, filing a list in it, opening, renaming and deleting it", async ({
    page,
    context,
  }) => {
    const owner = await createAccount("folders");
    accounts.push(owner);
    await signIn(context, owner);

    const make = async (name: string) => {
      const made = await context.request.post("/api/v1/lists", {
        data: { name },
      });
      expect(made.status(), await made.text()).toBe(201);
      return (await made.json()).data as { id: string; public_id: string };
    };
    const zelda = await make("Zelda por ordem");
    await make("Para comprar");

    await page.goto(`/pt-BR/u/${owner.username}/lists`);
    await page.waitForLoadState("networkidle");
    await expect(here(page)).toHaveText("Todas as listas", {
      timeout: 30_000,
    });
    // Nothing is filed yet: both lists are at the root, and no folder card.
    await expect(cardsOf(page)).toHaveCount(2);
    await expect(folderGrid(page)).toHaveCount(0);

    await newFolder(page, "Séries");
    await expect(folderCard(page, "Séries")).toContainText("Pasta · vazia", {
      timeout: 20_000,
    });

    // Asking the API for the same name again is that folder, not a second
    // one beside it.
    const listed = await context.request.get("/api/v1/lists/folders");
    const shelf = ((await listed.json()).data as { id: string }[])[0];
    const again = await context.request.post("/api/v1/lists/folders", {
      data: { name: "Séries" },
    });
    expect((await again.json()).data.id).toBe(shelf.id);

    // "Mover para pasta" on the card files it, and the root then holds only
    // the list in no folder.
    await page
      .locator(".lists-row > div", { hasText: "Zelda por ordem" })
      .getByRole("button", { name: "Mover para pasta" })
      .click();
    await page.getByRole("menuitemcheckbox", { name: "Séries" }).click();
    await page.keyboard.press("Escape");
    await expect(folderCard(page, "Séries")).toContainText("Pasta · 1 lista", {
      timeout: 20_000,
    });
    await expect(cardsOf(page)).toHaveCount(1, { timeout: 20_000 });
    await expect(cardsOf(page).first()).toContainText("Para comprar");

    // Opening the folder: the path names it, and the address carries its
    // short id rather than the uuid the row is keyed on.
    await folderCard(page, "Séries").getByRole("link").click();
    await expect(here(page)).toHaveText("Séries", { timeout: 20_000 });
    await expect(cardsOf(page)).toHaveCount(1, { timeout: 20_000 });
    await expect(cardsOf(page).first()).toContainText("Zelda por ordem");
    await expect(page).toHaveURL(/folder=[0-9A-Za-z]{8,24}(&|$)/);
    await expect(page).not.toHaveURL(/folder=[0-9a-f]{8}-/);
    // One card for the one filed list, and nothing offers to load the rest
    // of a list that is already whole.
    await expect(page.locator(".load-more-row")).toHaveCount(0);
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(here(page)).toHaveText("Séries", { timeout: 30_000 });
    await expect(cardsOf(page)).toHaveCount(1, { timeout: 20_000 });

    // The list's own page says where it was filed, with a way to the rest
    // of that folder.
    await page.goto(`/pt-BR/lists/${zelda.public_id}`);
    await page.waitForLoadState("networkidle");
    const inFolder = page.locator(".list-detail-folder");
    await expect(inFolder).toContainText("Séries", { timeout: 30_000 });
    await inFolder.click();
    await expect(page).toHaveURL(/folder=/);
    await expect(cardsOf(page)).toHaveCount(1, { timeout: 30_000 });

    // Back to the root by the path.
    await page
      .getByRole("navigation", { name: "Caminho" })
      .getByRole("link", { name: "Todas as listas" })
      .click();
    await expect(here(page)).toHaveText("Todas as listas", {
      timeout: 20_000,
    });
    await expect(cardsOf(page)).toHaveCount(1, { timeout: 20_000 });

    // Renaming, from the folder's own menu.
    await page.getByRole("button", { name: "Ações da pasta Séries" }).click();
    await page.getByRole("menuitem", { name: "Renomear" }).click();
    const rename = page.getByRole("dialog", { name: "Renomear pasta" });
    await expect(rename.getByLabel("Nome")).toHaveValue("Séries");
    await rename.getByLabel("Nome").fill("Favoritas");
    await rename.getByRole("button", { name: "Salvar" }).click();
    await expect(rename).toBeHidden({ timeout: 20_000 });
    await expect(folderCard(page, "Favoritas")).toContainText(
      "Pasta · 1 lista",
      { timeout: 20_000 },
    );
    await expect
      .poll(
        async () =>
          (
            (await (
              await context.request.get("/api/v1/lists/folders")
            ).json()) as { data: { name: string }[] }
          ).data.map((row) => row.name),
        { timeout: 20_000 },
      )
      .toEqual(["Favoritas"]);

    // Deleting it says what happens to what is inside, and leaves both lists
    // standing, back at the root.
    await page
      .getByRole("button", { name: "Ações da pasta Favoritas" })
      .click();
    await page.getByRole("menuitem", { name: "Excluir" }).click();
    const confirm = page.getByRole("dialog", {
      name: 'Excluir a pasta "Favoritas"?',
    });
    await expect(confirm).toContainText("continuam existindo");
    await confirm.getByRole("button", { name: "Excluir" }).click();
    await expect(confirm).toBeHidden({ timeout: 20_000 });
    await expect(folderGrid(page)).toHaveCount(0, { timeout: 20_000 });
    await expect(cardsOf(page)).toHaveCount(2, { timeout: 30_000 });
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(cardsOf(page)).toHaveCount(2, { timeout: 30_000 });
  });

  test("one list, two shelves it belongs on", async ({ page, context }) => {
    const owner = await createAccount("foldermany");
    accounts.push(owner);
    await signIn(context, owner);
    const made = await context.request.post("/api/v1/lists", {
      data: { name: "Maratona Zelda 2026" },
    });
    const list = (await made.json()).data as { id: string; public_id: string };
    const folder = async (name: string) => {
      const answer = await context.request.post("/api/v1/lists/folders", {
        data: { name },
      });
      return (await answer.json()).data as { id: string; public_id: string };
    };
    const series = await folder("Séries");
    const year = await folder("2026");

    // Both are true of it, and filing it under one used to mean the other
    // shelf was missing something that belonged on it.
    const filed = await context.request.patch(`/api/v1/lists/${list.id}`, {
      data: { folder_ids: [series.id, year.id] },
    });
    expect(filed.status(), await filed.text()).toBe(200);
    expect((await filed.json()).data.folders).toHaveLength(2);

    await page.goto(`/pt-BR/lists/${list.public_id}`);
    const chips = page.locator(".list-detail-folder");
    await expect(chips).toHaveCount(2, { timeout: 30_000 });
    await expect(chips.nth(0)).toContainText("Séries");
    await expect(chips.nth(1)).toContainText("2026");

    // At the root it is in neither place's way: both folders count it, and
    // it is not loose beside them.
    await page.goto(`/pt-BR/lists/${owner.username}`);
    await expect(folderCard(page, "Séries")).toContainText("Pasta · 1 lista", {
      timeout: 30_000,
    });
    await expect(folderCard(page, "2026")).toContainText("Pasta · 1 lista");
    await expect(cardsOf(page)).toHaveCount(0);

    // And the menu ticks both.
    await page
      .getByRole("group", { name: "Exibição" })
      .getByRole("button", { name: "Lista" })
      .click();
    await folderCard(page, "2026").getByRole("link").click();
    const row = page.locator(".lists-row-list > li", {
      hasText: "Maratona Zelda 2026",
    });
    await expect(row).toHaveCount(1, { timeout: 30_000 });
    await row.getByRole("button", { name: "Mover para pasta" }).click();
    await expect(
      page.getByRole("menuitemcheckbox", { name: "Séries" }),
    ).toBeChecked();
    await expect(
      page.getByRole("menuitemcheckbox", { name: "2026" }),
    ).toBeChecked();
    await page.keyboard.press("Escape");

    // It is found under either of them.
    for (const shelf of [series, year]) {
      await page.goto(
        `/pt-BR/lists/${owner.username}?folder=${shelf.public_id}`,
      );
      await expect(page.locator(".lists-row-list > li")).toHaveCount(1, {
        timeout: 30_000,
      });
    }

    // Taking it out of one leaves it in the other.
    const moved = await context.request.patch(`/api/v1/lists/${list.id}`, {
      data: { folder_ids: [year.id] },
    });
    expect(moved.status()).toBe(200);
    await page.goto(
      `/pt-BR/lists/${owner.username}?folder=${series.public_id}`,
    );
    // The shared empty folder: its heading, and how to fill it.
    await expect(
      page.getByRole("heading", { name: "Nada nesta pasta" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole("status").filter({ hasText: "Nada nesta pasta" }),
    ).toContainText("Mover para pasta");
    await expect(page.locator(".lists-row-list > li")).toHaveCount(0);
    await page.goto(`/pt-BR/lists/${owner.username}?folder=${year.public_id}`);
    await expect(page.locator(".lists-row-list > li")).toHaveCount(1, {
      timeout: 30_000,
    });

    // And an empty set takes it out of all of them: the settings dialog
    // sends one for a list in no folder, and a refusal failed its save.
    const unfiled = await context.request.patch(`/api/v1/lists/${list.id}`, {
      data: { folder_ids: [] },
    });
    expect(unfiled.status(), await unfiled.text()).toBe(200);
    expect((await unfiled.json()).data.folders).toHaveLength(0);
  });

  test("a shelf with nothing on it can still be labelled", async ({
    page,
    context,
  }) => {
    const owner = await createAccount("folderzero");
    accounts.push(owner);
    await signIn(context, owner);

    await page.goto(`/pt-BR/u/${owner.username}/lists`);
    // No lists at all, and "Nova pasta" is still here: somebody with none is
    // exactly the person who might want to set their shelves up first.
    await expect(
      page.getByRole("button", { name: "Nova pasta", exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page
        .locator(".lists-collection")
        .getByRole("heading", { name: "Nenhuma lista ainda" }),
    ).toBeVisible();
    await expect(folderGrid(page)).toHaveCount(0);

    await newFolder(page, "Zelda");
    // The empty folder is a card of its own, and says it is empty.
    await expect(folderCard(page, "Zelda")).toContainText("Pasta · vazia", {
      timeout: 20_000,
    });
    await folderCard(page, "Zelda").getByRole("link").click();
    await expect(here(page)).toHaveText("Zelda", { timeout: 20_000 });
  });

  test("folders keep the owner's order, and grid or list is remembered", async ({
    page,
    context,
  }) => {
    const owner = await createAccount("folderfew");
    accounts.push(owner);
    await signIn(context, owner);
    for (const name of ["Para jogar", "Favoritos"]) {
      const made = await context.request.post("/api/v1/lists", {
        data: { name },
      });
      expect(made.status(), await made.text()).toBe(201);
    }
    for (const [name, position] of [
      ["Séries", 0],
      ["Retrô", 1],
    ] as const) {
      const made = await context.request.post("/api/v1/lists/folders", {
        data: { name, position },
      });
      expect(made.status(), await made.text()).toBe(201);
    }

    await page.goto(`/pt-BR/u/${owner.username}/lists`);
    const cards = folderGrid(page).locator("[data-browser-folder]");
    await expect(cards).toHaveCount(2, { timeout: 30_000 });
    await expect(cards.nth(0)).toContainText("Séries");
    await expect(cards.nth(1)).toContainText("Retrô");
    // The first has nowhere earlier to go.
    await page.getByRole("button", { name: "Ações da pasta Séries" }).click();
    await expect(
      page.getByRole("menuitem", { name: "Mover para antes" }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Ações da pasta Retrô" }).click();
    await page.getByRole("menuitem", { name: "Mover para antes" }).click();
    await expect(cards.nth(0)).toContainText("Retrô", { timeout: 20_000 });
    await expect
      .poll(
        async () =>
          (
            (await (
              await context.request.get(
                `/api/v1/profiles/${owner.username}/lists/folders`,
              )
            ).json()) as { data: { name: string }[] }
          ).data.map((row) => row.name),
        { timeout: 20_000 },
      )
      .toEqual(["Retrô", "Séries"]);

    // Both lists are still at the root, under the folders.
    await expect(cardsOf(page)).toHaveCount(2);

    // Rows instead of cards, and the browser remembers it.
    const view = page.getByRole("group", { name: "Exibição" });
    await view.getByRole("button", { name: "Lista" }).click();
    await expect(view.getByRole("button", { name: "Lista" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator(".lists-row-list > li")).toHaveCount(2);
    await expect(page.locator('[data-browser-folders="list"]')).toBeVisible();
    await page.reload();
    await expect(page.locator(".lists-row-list > li")).toHaveCount(2, {
      timeout: 30_000,
    });
    await view.getByRole("button", { name: "Grade" }).click();
    await expect(cardsOf(page)).toHaveCount(2);
  });

  test("visitors and followers browse permitted folders without private counts or editing controls", async ({
    page,
    browser,
    context,
  }) => {
    const owner = await createAccount("folderhost");
    const visitor = await createAccount("foldervisit");
    accounts.push(owner, visitor);

    const theirs = await browser.newContext();
    await signIn(theirs, owner);
    const make = async (name: string, visibility = "PUBLIC") => {
      const made = await theirs.request.post("/api/v1/lists", {
        data: { name, visibility },
      });
      expect(made.status(), await made.text()).toBe(201);
      return (await made.json()).data as { id: string };
    };
    const publicList = await make("Pública organizada");
    const privateList = await make("Segredo", "PRIVATE");
    const followersList = await make("Só seguidores", "FOLLOWERS");
    await make("Pública sem pasta");
    const folder = async (name: string) => {
      const made = await theirs.request.post("/api/v1/lists/folders", {
        data: { name },
      });
      expect(made.status(), await made.text()).toBe(201);
      return (await made.json()).data as { id: string; public_id: string };
    };
    const year = await folder("2026");
    const series = await folder("Séries");
    const hidden = await folder("Pasta privada");
    const shared = await folder("Seguidores");
    await folder("Vazia");
    for (const [list, folders] of [
      [publicList, [year.id, series.id]],
      [privateList, [year.id, hidden.id]],
      [followersList, [year.id, shared.id]],
    ] as const) {
      const filed = await theirs.request.patch(`/api/v1/lists/${list.id}`, {
        data: { folder_ids: folders },
      });
      expect(filed.status(), await filed.text()).toBe(200);
    }
    await theirs.close();

    const visible = await context.request.get(
      `/api/v1/profiles/${owner.username}/lists/folders`,
    );
    expect(visible.status(), await visible.text()).toBe(200);
    const shelves = await visible.json();
    expect(shelves.unfiled).toBe(1);
    expect(
      shelves.data.map((row: { name: string; lists: number }) => [
        row.name,
        row.lists,
      ]),
    ).toEqual([
      ["2026", 1],
      ["Séries", 1],
    ]);

    // Signed out: the same browser, read only. The root holds the one public
    // list in no folder, and only the folders with something to show.
    await page.goto(`/pt-BR/u/${owner.username}/lists`);
    const cards = cardsOf(page);
    await expect(cards).toHaveCount(1, { timeout: 30_000 });
    await expect(cards).toContainText("Pública sem pasta");
    await expect(folderCard(page, "2026")).toContainText("Pasta · 1 lista");
    await expect(folderCard(page, "Séries")).toContainText("Pasta · 1 lista");
    await expect(folderGrid(page)).not.toContainText("Pasta privada");
    await expect(folderGrid(page)).not.toContainText("Vazia");
    await expect(folderGrid(page)).not.toContainText("Seguidores");
    await expect(
      page.getByRole("button", { name: "Nova pasta", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /^Ações da pasta/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Mover para pasta" }),
    ).toHaveCount(0);

    await folderCard(page, "2026").getByRole("link").click();
    await expect(here(page)).toHaveText("2026", { timeout: 20_000 });
    await expect(cards).toHaveCount(1, { timeout: 20_000 });
    await expect(cards).toContainText("Pública organizada");
    await page.reload();
    await expect(here(page)).toHaveText("2026", { timeout: 30_000 });
    await expect(cards).toHaveCount(1);
    await page
      .getByRole("navigation", { name: "Caminho" })
      .getByRole("link", { name: "Todas as listas" })
      .click();
    await expect(cards).toHaveCount(1, { timeout: 20_000 });
    await expect(cards).toContainText("Pública sem pasta");

    await signIn(context, visitor);
    await page.goto(
      `/pt-BR/lists/${owner.username}?folder=${series.public_id}`,
    );
    await expect(cards).toHaveCount(1, { timeout: 30_000 });
    await expect(cards).not.toContainText("Segredo");
    await expect(
      page.getByRole("button", { name: "Nova pasta", exact: true }),
    ).toHaveCount(0);
    const changed = await context.request.patch(
      `/api/v1/lists/folders/${year.public_id}`,
      {
        data: { name: "Alterada por visitante" },
      },
    );
    expect(changed.status()).toBe(404);
    const followed = await context.request.put(
      `/api/v1/social/following/${owner.username}`,
    );
    expect(followed.status(), await followed.text()).toBe(200);
    expect((await followed.json()).data.following).toBe(true);

    // A follower sees the followers' list where it is filed, and only there:
    // the root still holds the one list in no folder.
    await page.goto(`/pt-BR/lists/${owner.username}`);
    await expect(folderCard(page, "2026")).toContainText("Pasta · 2 listas", {
      timeout: 30_000,
    });
    await expect(folderCard(page, "Seguidores")).toContainText(
      "Pasta · 1 lista",
    );
    await expect(folderGrid(page)).not.toContainText("Pasta privada");
    await expect(cards).toHaveCount(1);
    await folderCard(page, "Seguidores").getByRole("link").click();
    await expect(cards).toHaveCount(1, { timeout: 20_000 });
    await expect(cards).toContainText("Só seguidores");
    await page.reload();
    await expect(cards).toHaveCount(1, { timeout: 30_000 });
    await expect(cards).not.toContainText("Segredo");
    const unfollowed = await context.request.delete(
      `/api/v1/social/following/${owner.username}`,
    );
    expect(unfollowed.status()).toBe(200);
    await page.reload();
    await expect(cards).toHaveCount(0, { timeout: 30_000 });
    await page.goto(`/pt-BR/lists/${owner.username}`);
    await expect(folderCard(page, "2026")).toContainText("Pasta · 1 lista", {
      timeout: 30_000,
    });
    await expect(folderGrid(page)).not.toContainText("Seguidores");
  });

  test("a folder is nobody else's to write in", async ({ browser }) => {
    const owner = await createAccount("folderown");
    const stranger = await createAccount("folderaway");
    accounts.push(owner, stranger);

    const mine = await browser.newContext();
    await signIn(mine, owner);
    const folder = await mine.request.post("/api/v1/lists/folders", {
      data: { name: "Minhas" },
    });
    expect(folder.status(), await folder.text()).toBe(201);
    const shelf = (await folder.json()).data as { id: string };
    await mine.close();

    const theirs = await browser.newContext();
    await signIn(theirs, stranger);
    // Renaming somebody else's folder is not refused with a lecture: through
    // row-level security it is simply not there.
    const renamed = await theirs.request.patch(
      `/api/v1/lists/folders/${shelf.id}`,
      { data: { name: "Roubada" } },
    );
    expect(renamed.status()).toBe(404);
    const deleted = await theirs.request.delete(
      `/api/v1/lists/folders/${shelf.id}`,
    );
    expect(deleted.status()).toBe(404);
    // And their own folders are their own: the listing is the caller's.
    const listed = await theirs.request.get("/api/v1/lists/folders");
    expect((await listed.json()).data).toEqual([]);
    await theirs.close();
  });
});
