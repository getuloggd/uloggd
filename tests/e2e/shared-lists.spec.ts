import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveLibrary,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * A shared list: the owner invites someone, who accepts (0155: nobody
 * collaborates without saying yes) and then edits the games with them and is
 * credited for each pick; the list itself stays the owner's.
 */
test.describe("shared lists", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
  });

  test("an invited friend adds a game, credited to them", async ({
    browser,
  }) => {
    const owner = await createAccount("listowner");
    const friend = await createAccount("listfriend");
    accounts.push(owner, friend);
    await giveLibrary(friend, [{ game: 2, status: "COMPLETED" }]);
    const [list] = await fixtureQuery<{ public_id: string }>(
      owner,
      "insert into public.game_lists (profile_id, name, visibility) values ($1, 'Congresso Games', 'PUBLIC') returning public_id",
      [owner.id],
    );

    // The owner invites the friend from the list's own controls.
    const ownerContext = await browser.newContext();
    await signIn(ownerContext, owner);
    const page = await ownerContext.newPage();
    await page.goto(`/pt-BR/lists/${list.public_id}?edit=1`);
    await page
      .getByRole("button", { name: "Continuar com necessários" })
      .click()
      .catch(() => {});
    await page.getByRole("button", { name: /Colaboradores/ }).click();
    const dialog = page.getByRole("dialog", { name: "Colaboradores" });
    await expect(dialog).toBeVisible();
    await dialog
      .getByRole("textbox", { name: "Convidar alguém" })
      .fill(friend.username);
    await dialog
      .getByRole("button", { name: new RegExp(friend.username) })
      .click();
    // An invitation, waiting on the friend's answer.
    await expect(dialog.getByText("Convites pendentes")).toBeVisible();
    await expect(dialog.locator(".list-collab-people")).toContainText(
      `@${friend.username}`,
    );
    await dialog.screenshot({ path: "test-results/shared-list-dialog.png" });
    await ownerContext.close();

    // The friend edits the games but not the list.
    const friendContext = await browser.newContext();
    await signIn(friendContext, friend);
    const friendPage = await friendContext.newPage();
    // Told about it, with a way to answer.
    const inbox = await friendPage.request.get("/api/v1/notifications");
    const invite = (await inbox.json()).data.find(
      (item: { kind: string }) => item.kind === "list_invitation",
    );
    expect(invite?.target_title).toBe("Congresso Games");
    expect(invite?.actor?.username).toBe(owner.username);
    expect(invite?.path).toBe(`lists/${list.public_id}`);
    expect(invite?.invitation?.pending).toBe(true);
    // Not a collaborator, and not on their profile, until they accept.
    const before = await friendPage.request.post(
      `/api/v1/lists/${list.public_id}/items`,
      { data: { igdb_id: 900002, game_slug: "e2e-game-2" } },
    );
    expect(before.status()).toBe(403);
    await friendPage.goto(`/pt-BR/lists/${list.public_id}`);
    await friendPage
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});
    await friendPage.getByRole("button", { name: "Aceitar convite" }).click();
    await expect(friendPage).toHaveURL(/\?edit=1$/);
    await expect(
      friendPage.getByRole("button", { name: /Sair da lista/ }),
    ).toBeVisible();
    await expect(
      friendPage
        .locator(".list-owner-actions")
        .getByRole("button", { name: /Configurações|Excluir|Colaboradores/ }),
    ).toHaveCount(0);
    const added = await friendPage.request.post(
      `/api/v1/lists/${list.public_id}/items`,
      {
        data: { igdb_id: 900002, game_slug: "e2e-game-2" },
      },
    );
    expect(added.status()).toBe(201);
    await friendPage.goto(`/pt-BR/lists/${list.public_id}`);
    await expect(friendPage.locator(".list-collab-line:visible")).toContainText(
      `@${friend.username}`,
    );
    // Whose pick each game was: their face in the cover's corner, opening
    // their profile.
    const credit = friendPage.locator(".list-item-credit:visible");
    await expect(credit).toHaveCount(1);
    await expect(credit).toHaveAttribute("href", `/pt-BR/u/${friend.username}`);
    await expect(credit).toHaveAttribute(
      "aria-label",
      `Adicionado por @${friend.username}. Abrir perfil`,
    );
    await friendPage.screenshot({
      path: "test-results/shared-list-page.png",
      fullPage: true,
    });
    await friendContext.close();
  });
});
